#!/usr/bin/env bash
# Builds prebuilt/ios/TinyAsr.xcframework (device arm64, simulator arm64) and its release archive.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/scripts/build-common.sh"

OUTPUT_DIR="$PACKAGE_DIR/prebuilt/ios"
XCFRAMEWORK="$OUTPUT_DIR/TinyAsr.xcframework"
OUTPUT_ZIP="$OUTPUT_DIR/TinyAsr.xcframework.zip"
export IPHONEOS_DEPLOYMENT_TARGET="${SITEED_TINYASR_IOS_DEPLOYMENT_TARGET:-16.4}"

command -v xcodebuild >/dev/null 2>&1 || {
  echo "Error: xcodebuild is required to build TinyASR for iOS." >&2
  exit 1
}
require_targets aarch64-apple-ios aarch64-apple-ios-sim

TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT
mkdir -p "$TMP_DIR/headers" "$TMP_DIR/stage" "$OUTPUT_DIR"
cp "$UPSTREAM_DIR/include/tinyasr.h" "$UPSTREAM_DIR/include/tinylid.h" "$TMP_DIR/headers/"
cat > "$TMP_DIR/headers/module.modulemap" <<'EOF'
module CTinyAsr {
  header "tinyasr.h"
  header "tinylid.h"
  export *
}
EOF
printf '_tinyasr_*\n_tinylid_*\n' > "$TMP_DIR/exported-symbols.txt"

build_slice() {
  local target="$1" platform="$2" sdk="$3"
  local work_dir="$TMP_DIR/$target"
  mkdir -p "$work_dir"
  RUSTFLAGS="$REMAP_FLAGS" cargo build --release --features c-api --lib \
    --manifest-path "$UPSTREAM_DIR/Cargo.toml" --target "$target"
  # One relocatable object that exports only the C API. The archive contains Rust's
  # standard library, which would clash with any other Rust library in the app.
  xcrun --sdk "$sdk" ld -r -arch arm64 \
    -platform_version "$platform" "$IPHONEOS_DEPLOYMENT_TARGET" "$(xcrun --sdk "$sdk" --show-sdk-version)" \
    -force_load "$CARGO_TARGET_DIR/$target/release/libtinyasr.a" \
    -exported_symbols_list "$TMP_DIR/exported-symbols.txt" \
    -o "$work_dir/tinyasr.o"
  xcrun strip -S -x "$work_dir/tinyasr.o"
  ZERO_AR_DATE=1 xcrun libtool -static -o "$work_dir/libtinyasr.a" "$work_dir/tinyasr.o"

  local globals
  globals="$(xcrun nm -gU "$work_dir/libtinyasr.a" | awk 'NF == 3 { print $3 }')"
  if grep -qvE '^_tiny(asr|lid)_' <<< "$globals"; then
    echo "The $target library exports symbols outside the TinyASR C API." >&2
    exit 1
  fi
  if ! grep -qx '_tinyasr_load_file' <<< "$globals" || ! grep -qx '_tinylid_detect' <<< "$globals"; then
    echo "The $target library is missing the TinyASR C API." >&2
    exit 1
  fi
}

build_slice aarch64-apple-ios ios iphoneos
build_slice aarch64-apple-ios-sim ios-simulator iphonesimulator

xcodebuild -create-xcframework \
  -library "$TMP_DIR/aarch64-apple-ios/libtinyasr.a" -headers "$TMP_DIR/headers" \
  -library "$TMP_DIR/aarch64-apple-ios-sim/libtinyasr.a" -headers "$TMP_DIR/headers" \
  -output "$TMP_DIR/stage/TinyAsr.xcframework"
cp "$UPSTREAM_DIR/LICENSE" "$TMP_DIR/stage/TinyAsr.xcframework/LICENSE"

rm -rf "$XCFRAMEWORK"
cp -R "$TMP_DIR/stage/TinyAsr.xcframework" "$XCFRAMEWORK"
reproducible_zip "$TMP_DIR/stage" "$OUTPUT_ZIP"
printf 'local-%s' "$TINYASR_BUILD" > "$XCFRAMEWORK/.installed-artifact"

write_metadata "$OUTPUT_DIR/build-metadata.json" \
  "{\"rustc\":\"$(rustc --version)\",\"minimumIos\":\"$IPHONEOS_DEPLOYMENT_TARGET\",\"slices\":[\"ios-arm64\",\"ios-arm64-simulator\"],\"xcframeworkSha256\":\"$(hash_file "$OUTPUT_ZIP")\"}"

echo "Built $XCFRAMEWORK"
echo "Release archive: $OUTPUT_ZIP"
echo "SHA-256: $(hash_file "$OUTPUT_ZIP")"
