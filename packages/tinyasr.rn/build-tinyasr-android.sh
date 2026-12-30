#!/usr/bin/env bash
# Builds prebuilt/android/TinyAsr-Android.aar: libtinyasr-jni.so (engine, C++ core and JNI) per ABI.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/scripts/build-common.sh"

OUTPUT_AAR="$PACKAGE_DIR/prebuilt/android/TinyAsr-Android.aar"
ABI_LIST="${SITEED_TINYASR_ANDROID_ABIS:-arm64-v8a,armeabi-v7a,x86_64}"
MIN_SDK=24
SDK_ROOT="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-$HOME/Library/Android/sdk}}"
NDK_VERSION="${SITEED_TINYASR_NDK_VERSION:-27.1.12297006}"
NDK_DIR="${ANDROID_NDK_HOME:-$SDK_ROOT/ndk/$NDK_VERSION}"

if [[ ! -f "$NDK_DIR/build/cmake/android.toolchain.cmake" ]]; then
  echo "Error: Android NDK not found at $NDK_DIR. Set ANDROID_NDK_HOME." >&2
  exit 1
fi

CMAKE_BINARY="$(command -v cmake || true)"
NINJA_BINARY="$(command -v ninja || true)"
for sdk_cmake in "$SDK_ROOT"/cmake/*/bin; do
  [[ -n "$CMAKE_BINARY" || ! -x "$sdk_cmake/cmake" ]] || CMAKE_BINARY="$sdk_cmake/cmake"
  [[ -n "$NINJA_BINARY" || ! -x "$sdk_cmake/ninja" ]] || NINJA_BINARY="$sdk_cmake/ninja"
done
if [[ -z "$CMAKE_BINARY" || -z "$NINJA_BINARY" ]]; then
  echo "Error: cmake and ninja are required, on PATH or from the Android SDK." >&2
  exit 1
fi

rust_target() {
  case "$1" in
    arm64-v8a) echo aarch64-linux-android ;;
    armeabi-v7a) echo armv7-linux-androideabi ;;
    x86_64) echo x86_64-linux-android ;;
    *)
      echo "Error: unsupported ABI for TinyASR: $1" >&2
      return 1
      ;;
  esac
}

STAGE_DIR="$(mktemp -d)"
trap 'rm -rf "$STAGE_DIR"' EXIT
NDK_BIN="$(echo "$NDK_DIR"/toolchains/llvm/prebuilt/*/bin)"

for ABI in ${ABI_LIST//,/ }; do
  TARGET="$(rust_target "$ABI")"
  require_targets "$TARGET"
  TARGET_FLAGS="$REMAP_FLAGS"
  # TinyASR's 32-bit kernels are NEON assembly, which Rust leaves off for this target. Every
  # armeabi-v7a device with Android 7 or later has NEON in practice, and the NDK assumes it too.
  [[ "$ABI" != armeabi-v7a ]] || TARGET_FLAGS+=" -C target-feature=+neon"
  RUSTFLAGS="$TARGET_FLAGS" cargo build --release --features c-api --lib \
    --manifest-path "$UPSTREAM_DIR/Cargo.toml" --target "$TARGET"

  BUILD_DIR="$PACKAGE_DIR/build/android/$ABI"
  rm -rf "$BUILD_DIR"
  "$CMAKE_BINARY" -S "$PACKAGE_DIR/android/src/main/cpp" -B "$BUILD_DIR" -G Ninja \
    -DCMAKE_MAKE_PROGRAM="$NINJA_BINARY" \
    -DCMAKE_TOOLCHAIN_FILE="$NDK_DIR/build/cmake/android.toolchain.cmake" \
    -DCMAKE_BUILD_TYPE=Release \
    -DANDROID_ABI="$ABI" \
    -DANDROID_PLATFORM="android-$MIN_SDK" \
    -DANDROID_STL=c++_static \
    -DTINYASR_STATIC_LIBRARY="$CARGO_TARGET_DIR/$TARGET/release/libtinyasr.a"
  "$CMAKE_BINARY" --build "$BUILD_DIR"

  mkdir -p "$STAGE_DIR/jni/$ABI"
  LIBRARY="$STAGE_DIR/jni/$ABI/libtinyasr-jni.so"
  cp "$BUILD_DIR/libtinyasr-jni.so" "$LIBRARY"
  "$NDK_BIN/llvm-strip" --strip-unneeded "$LIBRARY"

  if "$NDK_BIN/llvm-readelf" -d "$LIBRARY" | grep NEEDED | grep -q onnxruntime; then
    echo "$ABI: libtinyasr-jni.so must not depend on ONNX Runtime." >&2
    exit 1
  fi
  if "$NDK_BIN/llvm-readelf" -lW "$LIBRARY" | awk '$1 == "LOAD" { print $NF }' | grep -qvE '^0x[4-9a-f]000$|^0x[0-9a-f]{5,}$'; then
    echo "$ABI: libtinyasr-jni.so is not aligned for 16 KB pages." >&2
    exit 1
  fi
done

cat > "$STAGE_DIR/AndroidManifest.xml" <<EOF
<manifest xmlns:android="http://schemas.android.com/apk/res/android" package="net.siteed.tinyasr.engine">
  <uses-sdk android:minSdkVersion="$MIN_SDK" />
</manifest>
EOF
printf '%s' "$TINYASR_BUILD" > "$STAGE_DIR/tinyasr-build.txt"
cp "$UPSTREAM_DIR/LICENSE" "$STAGE_DIR/LICENSE"

mkdir -p "$(dirname "$OUTPUT_AAR")"
reproducible_zip "$STAGE_DIR" "$OUTPUT_AAR"
printf 'local-%s' "$TINYASR_BUILD" > "$OUTPUT_AAR.installed"

write_metadata "$(dirname "$OUTPUT_AAR")/build-metadata.json" \
  "{\"rustc\":\"$(rustc --version)\",\"ndk\":\"$(basename "$NDK_DIR")\",\"minSdk\":$MIN_SDK,\"abis\":[\"${ABI_LIST//,/\",\"}\"],\"aarSha256\":\"$(hash_file "$OUTPUT_AAR")\"}"

echo "Built $OUTPUT_AAR for $ABI_LIST"
echo "SHA-256: $(hash_file "$OUTPUT_AAR")"
