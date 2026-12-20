#!/usr/bin/env bash
set -euo pipefail

# Moonshine's iOS static library embeds its own ONNX Runtime with global symbols. In an app
# that also links Sherpa, the linker resolves every Ort* symbol from whichever archive it
# searches first, so one engine runs on the other's runtime. This rebuilds each slice as a
# single relocatable object that exports only the Moonshine C API, which keeps Moonshine's
# runtime private, like the private SONAME on Android.

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PACKAGE_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
# Built by build-moonshine-ios.sh from the pinned, patched Moonshine sources.
SOURCE_XCFRAMEWORK="${SITEED_MOONSHINE_IOS_SOURCE_XCFRAMEWORK:-$PACKAGE_DIR/third_party/moonshine/core/build/Moonshine.xcframework}"
MOONSHINE_BUILD="$(node -p "require('$PACKAGE_DIR/package.json').moonshineBuild")"
OUTPUT_ZIP="${SITEED_MOONSHINE_IOS_ISOLATED_OUTPUT:-$PACKAGE_DIR/prebuilt/ios/Moonshine.xcframework.zip}"
INSTALL_XCFRAMEWORK="$PACKAGE_DIR/prebuilt/ios/Moonshine.xcframework"
EXPORTED_PREFIX="_moonshine_"

if ! command -v xcrun >/dev/null 2>&1; then
  echo "xcrun (Xcode command line tools) is required to build the isolated Moonshine iOS xcframework." >&2
  exit 1
fi

if [[ ! -d "$SOURCE_XCFRAMEWORK" ]]; then
  echo "Missing $SOURCE_XCFRAMEWORK. Run build-moonshine-ios.sh first." >&2
  exit 1
fi

# An earlier build can still be there after an upgrade, so check that this one is the pinned build.
BUILT="$(cat "$(dirname "$SOURCE_XCFRAMEWORK")/moonshine-build.txt" 2>/dev/null || true)"
if [[ -z "${SITEED_MOONSHINE_IOS_SOURCE_XCFRAMEWORK:-}" && "$BUILT" != "$MOONSHINE_BUILD" ]]; then
  echo "$SOURCE_XCFRAMEWORK isn't the pinned Moonshine build. Run build-moonshine-ios.sh first." >&2
  exit 1
fi

hash_file() {
  shasum -a 256 "$1" | awk '{print $1}'
}

TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT
STAGE_DIR="$TMP_DIR/stage"
mkdir -p "$STAGE_DIR"
cp -R "$SOURCE_XCFRAMEWORK" "$STAGE_DIR/"
XCFRAMEWORK="$STAGE_DIR/Moonshine.xcframework"
echo "${EXPORTED_PREFIX}*" > "$TMP_DIR/exported-symbols.txt"

ISOLATED_SLICES=0
for LIB in "$XCFRAMEWORK"/*/libmoonshine.a; do
  SLICE="$(basename "$(dirname "$LIB")")"
  case "$SLICE" in
    ios-*-simulator) PLATFORM=ios-simulator ;;
    ios-*) PLATFORM=ios ;;
    *)
      echo "Unsupported Moonshine xcframework slice: $SLICE" >&2
      exit 1
      ;;
  esac

  THIN_LIBS=()
  for ARCH in $(xcrun lipo -archs "$LIB"); do
    WORK_DIR="$TMP_DIR/$SLICE-$ARCH"
    mkdir -p "$WORK_DIR"
    if [[ "$(xcrun lipo -archs "$LIB")" == "$ARCH" ]]; then
      cp "$LIB" "$WORK_DIR/input.a"
    else
      xcrun lipo "$LIB" -thin "$ARCH" -output "$WORK_DIR/input.a"
    fi
    # ld -r needs the platform; reuse the deployment target and SDK the archive was built with.
    read -r MIN_OS SDK_VERSION < <(
      xcrun otool -l "$WORK_DIR/input.a" |
        awk '/LC_BUILD_VERSION/ { found = 1 } found && $1 == "minos" { minos = $2 } found && $1 == "sdk" { print minos, $2; exit }'
    )
    xcrun ld -r -arch "$ARCH" -platform_version "$PLATFORM" "$MIN_OS" "$SDK_VERSION" \
      -force_load "$WORK_DIR/input.a" \
      -exported_symbols_list "$TMP_DIR/exported-symbols.txt" \
      -o "$WORK_DIR/moonshine.o"
    ZERO_AR_DATE=1 xcrun libtool -static -o "$WORK_DIR/libmoonshine.a" "$WORK_DIR/moonshine.o"
    THIN_LIBS+=("$WORK_DIR/libmoonshine.a")
  done

  rm -f "$LIB"
  if [[ "${#THIN_LIBS[@]}" -eq 1 ]]; then
    cp "${THIN_LIBS[0]}" "$LIB"
  else
    xcrun lipo -create "${THIN_LIBS[@]}" -output "$LIB"
  fi

  GLOBALS="$(xcrun nm -gU -arch all "$LIB" | awk 'NF == 3 { print $3 }' | sort -u)"
  if printf '%s\n' "$GLOBALS" | grep -qv "^${EXPORTED_PREFIX}"; then
    echo "Isolated $SLICE still exports non-Moonshine symbols:" >&2
    printf '%s\n' "$GLOBALS" | grep -v "^${EXPORTED_PREFIX}" | head -n 20 >&2
    exit 1
  fi
  if ! printf '%s\n' "$GLOBALS" | grep -q "^${EXPORTED_PREFIX}"; then
    echo "Isolated $SLICE exports no Moonshine C API symbols." >&2
    exit 1
  fi
  ISOLATED_SLICES=$((ISOLATED_SLICES + 1))
done

if [[ "$ISOLATED_SLICES" -eq 0 ]]; then
  echo "Moonshine source xcframework contains no libmoonshine.a slices." >&2
  exit 1
fi

# Keep the release asset byte-for-byte reproducible across rebuilds.
find "$STAGE_DIR" -exec touch -t 198001010000 {} +
mkdir -p "$(dirname "$OUTPUT_ZIP")"
rm -f "$OUTPUT_ZIP"
(
  cd "$STAGE_DIR"
  find . -type f -print | LC_ALL=C sort | zip -X -q "$OUTPUT_ZIP" -@
)

rm -rf "$INSTALL_XCFRAMEWORK"
cp -R "$XCFRAMEWORK" "$INSTALL_XCFRAMEWORK"
printf 'local-%s-%s' "$MOONSHINE_BUILD" "$(hash_file "$OUTPUT_ZIP")" > "$INSTALL_XCFRAMEWORK/.installed-artifact"

echo "Built isolated Moonshine iOS xcframework for $ISOLATED_SLICES slice(s)."
echo "Installed: $INSTALL_XCFRAMEWORK"
echo "Output: $OUTPUT_ZIP"
echo "SHA-256: $(hash_file "$OUTPUT_ZIP")"
