#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PACKAGE_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
# Built by build-moonshine-android.sh from the pinned, patched Moonshine sources.
SOURCE_AAR="${SITEED_MOONSHINE_ANDROID_SOURCE_AAR:-$PACKAGE_DIR/prebuilt/android/moonshine-voice-source-release.aar}"
OUTPUT_AAR="${SITEED_MOONSHINE_ANDROID_ISOLATED_OUTPUT:-$PACKAGE_DIR/prebuilt/android/moonshine-voice-isolated.aar}"
PRIVATE_ORT="libmoonshine_onnxruntime.so"

if ! command -v patchelf >/dev/null 2>&1; then
  echo "patchelf is required to build the isolated Moonshine Android AAR." >&2
  exit 1
fi

hash_file() {
  local file_path="$1"
  if command -v shasum >/dev/null 2>&1; then
    shasum -a 256 "$file_path" | awk '{print $1}'
  else
    sha256sum "$file_path" | awk '{print $1}'
  fi
}

TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT
if [[ ! -f "$SOURCE_AAR" ]]; then
  echo "Missing $SOURCE_AAR. Run build-moonshine-android.sh first." >&2
  exit 1
fi

# The repo tracks an older source AAR at this path, so check that this one is the pinned version.
BUILT_SHA256="$(node -p "const m = require('$PACKAGE_DIR/prebuilt/android/build-metadata.json'); m.moonshineVersion === require('$PACKAGE_DIR/package.json').moonshineVersion ? m.aarSha256 : ''")"
if [[ -z "${SITEED_MOONSHINE_ANDROID_SOURCE_AAR:-}" && "$(hash_file "$SOURCE_AAR")" != "$BUILT_SHA256" ]]; then
  echo "$SOURCE_AAR isn't built from the pinned Moonshine version. Run build-moonshine-android.sh first." >&2
  exit 1
fi

STAGE_DIR="$TMP_DIR/stage"
mkdir -p "$STAGE_DIR"
unzip -q "$SOURCE_AAR" -d "$STAGE_DIR"

PATCHED_ABIS=0
for ABI_DIR in "$STAGE_DIR"/jni/*; do
  [[ -d "$ABI_DIR" ]] || continue
  ORT_PATH="$ABI_DIR/libonnxruntime.so"
  [[ -f "$ORT_PATH" ]] || {
    echo "Moonshine source AAR is missing ${ABI_DIR#"$STAGE_DIR"/}/libonnxruntime.so" >&2
    exit 1
  }
  mv "$ORT_PATH" "$ABI_DIR/$PRIVATE_ORT"
  patchelf --set-soname "$PRIVATE_ORT" "$ABI_DIR/$PRIVATE_ORT"

  for CONSUMER_NAME in libmoonshine.so libmoonshine-jni.so; do
    CONSUMER="$ABI_DIR/$CONSUMER_NAME"
    [[ -f "$CONSUMER" ]] || {
      echo "Moonshine source AAR is missing ${CONSUMER#"$STAGE_DIR"/}" >&2
      exit 1
    }
    patchelf --replace-needed libonnxruntime.so "$PRIVATE_ORT" "$CONSUMER"
    if patchelf --print-needed "$CONSUMER" | grep -qx 'libonnxruntime.so'; then
      echo "Failed to isolate ONNX Runtime for ${CONSUMER#"$STAGE_DIR"/}" >&2
      exit 1
    fi
    patchelf --print-needed "$CONSUMER" | grep -qx "$PRIVATE_ORT"
  done

  [[ "$(patchelf --print-soname "$ABI_DIR/$PRIVATE_ORT")" == "$PRIVATE_ORT" ]]
  PATCHED_ABIS=$((PATCHED_ABIS + 1))
done

if [[ "$PATCHED_ABIS" -eq 0 ]]; then
  echo "Moonshine source AAR contains no Android JNI directories." >&2
  exit 1
fi

# Keep the release asset byte-for-byte reproducible across rebuilds.
find "$STAGE_DIR" -type f -exec touch -t 198001010000 {} +
mkdir -p "$(dirname "$OUTPUT_AAR")"
rm -f "$OUTPUT_AAR"
(
  cd "$STAGE_DIR"
  find . -type f -print | LC_ALL=C sort | zip -X -q "$OUTPUT_AAR" -@
)

echo "Built isolated Moonshine Android AAR for $PATCHED_ABIS ABI(s)."
echo "Output: $OUTPUT_AAR"
echo "SHA-256: $(hash_file "$OUTPUT_AAR")"
