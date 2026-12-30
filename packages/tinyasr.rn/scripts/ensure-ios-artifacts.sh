#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PACKAGE_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
PREBUILT_IOS_DIR="$PACKAGE_DIR/prebuilt/ios"
XCFRAMEWORK_DIR="$PREBUILT_IOS_DIR/TinyAsr.xcframework"
DEVICE_SLICE="$XCFRAMEWORK_DIR/ios-arm64"
SIMULATOR_SLICE="$XCFRAMEWORK_DIR/ios-arm64-simulator"
# Names the installed archive. Source builds and custom archives start with "local-<tinyasrBuild>".
# It lives inside the xcframework so that anything replacing the xcframework also drops it.
INSTALLED_MARKER="$XCFRAMEWORK_DIR/.installed-artifact"
NODE_BINARY="${NODE_BINARY:-node}"

PACKAGE_VERSION="$(
  cd "$PACKAGE_DIR"
  "$NODE_BINARY" -e "process.stdout.write(require('./package.json').version)"
)"
RELEASE_TAG="$(
  "$NODE_BINARY" -e "process.stdout.write(encodeURIComponent('@siteed/tinyasr.rn@${PACKAGE_VERSION}'))"
)"
DEFAULT_URL="https://github.com/deeeed/audiolab/releases/download/${RELEASE_TAG}/TinyAsr.xcframework.zip"
ARTIFACT_URL="${SITEED_TINYASR_IOS_XCFRAMEWORK_URL:-$DEFAULT_URL}"
DEFAULT_ARTIFACT_SHA256="$(
  cd "$PACKAGE_DIR"
  "$NODE_BINARY" -e "process.stdout.write(require('./package.json').tinyasrArtifacts?.ios?.xcframeworkSha256 || '')"
)"
ARTIFACT_SHA256="${SITEED_TINYASR_IOS_XCFRAMEWORK_SHA256:-$DEFAULT_ARTIFACT_SHA256}"

if [[ -n "${SITEED_TINYASR_IOS_CACHE_DIR:-}" ]]; then
  CACHE_ROOT="$SITEED_TINYASR_IOS_CACHE_DIR"
elif [[ -n "${HOME:-}" ]] && [[ "$(uname -s)" == "Darwin" ]]; then
  CACHE_ROOT="$HOME/Library/Caches/@siteed/tinyasr.rn/ios"
elif [[ -n "${XDG_CACHE_HOME:-}" ]]; then
  CACHE_ROOT="$XDG_CACHE_HOME/@siteed/tinyasr.rn/ios"
elif [[ -n "${HOME:-}" ]]; then
  CACHE_ROOT="$HOME/.cache/@siteed/tinyasr.rn/ios"
else
  echo "Unable to determine TinyASR iOS artifact cache directory." >&2
  echo "Set SITEED_TINYASR_IOS_CACHE_DIR, XDG_CACHE_HOME, or HOME." >&2
  exit 1
fi

if [[ -n "${SITEED_TINYASR_IOS_XCFRAMEWORK_SHA256:-}" ]] &&
  [[ -n "$DEFAULT_ARTIFACT_SHA256" ]] &&
  [[ "$SITEED_TINYASR_IOS_XCFRAMEWORK_SHA256" != "$DEFAULT_ARTIFACT_SHA256" ]]; then
  echo "Warning: SITEED_TINYASR_IOS_XCFRAMEWORK_SHA256 overrides the package-pinned checksum." >&2
  echo "Use this only for trusted mirrors or local development artifacts." >&2
fi

hash_string_sha256() {
  if command -v shasum >/dev/null 2>&1; then
    printf '%s' "$1" | shasum -a 256 | awk '{print $1}'
  elif command -v sha256sum >/dev/null 2>&1; then
    printf '%s' "$1" | sha256sum | awk '{print $1}'
  else
    echo "Unable to find shasum or sha256sum for TinyASR iOS artifact hashing." >&2
    exit 1
  fi
}

hash_file_sha256() {
  if command -v shasum >/dev/null 2>&1; then
    shasum -a 256 "$1" | awk '{print $1}'
  elif command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$1" | awk '{print $1}'
  else
    echo "Unable to find shasum or sha256sum for TinyASR iOS artifact hashing." >&2
    exit 1
  fi
}

if [[ -n "$ARTIFACT_SHA256" ]]; then
  CACHE_KEY="$PACKAGE_VERSION-$ARTIFACT_SHA256"
else
  CACHE_KEY="$PACKAGE_VERSION-$(hash_string_sha256 "$ARTIFACT_URL")"
fi
LOCAL_ID="local-$(
  cd "$PACKAGE_DIR"
  "$NODE_BINARY" -e "process.stdout.write(require('./package.json').tinyasrBuild || '')"
)"
INSTALLED_ID="$(cat "$INSTALLED_MARKER" 2>/dev/null || true)"
KEEP_INSTALLED=0
if [[ -n "$ARTIFACT_SHA256" ]] && [[ "$ARTIFACT_SHA256" == "$DEFAULT_ARTIFACT_SHA256" ]]; then
  ARTIFACT_ID="$ARTIFACT_SHA256"
  case "$INSTALLED_ID" in
    "$ARTIFACT_ID"|"$LOCAL_ID"|"$LOCAL_ID"-*) KEEP_INSTALLED=1 ;;
  esac
else
  # A custom archive counts as a local build, so a build without the override keeps it.
  ARTIFACT_ID="$LOCAL_ID-${ARTIFACT_SHA256:-$CACHE_KEY}"
  [[ "$INSTALLED_ID" != "$ARTIFACT_ID" ]] || KEEP_INSTALLED=1
fi
if [[ "$KEEP_INSTALLED" == 1 ]] &&
  [[ -f "$DEVICE_SLICE/libtinyasr.a" ]] && [[ -f "$SIMULATOR_SLICE/libtinyasr.a" ]]; then
  exit 0
fi

CACHE_DIR="$CACHE_ROOT/$CACHE_KEY"
CACHE_ZIP_PATH="$CACHE_DIR/TinyAsr.xcframework.zip"

mkdir -p "$PREBUILT_IOS_DIR"
TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT

ZIP_PATH="$TMP_DIR/TinyAsr.xcframework.zip"
echo "TinyASR iOS xcframework is missing or from another version."
echo "TinyASR iOS artifact cache:"
echo "  $CACHE_DIR"

verify_zip_checksum() {
  local zip_path="$1"
  if [[ -n "$ARTIFACT_SHA256" ]]; then
    echo "Verifying TinyASR iOS xcframework checksum..."
    local actual_sha256
    actual_sha256="$(hash_file_sha256 "$zip_path")"
    if [[ "$actual_sha256" != "$ARTIFACT_SHA256" ]]; then
      echo "TinyASR iOS xcframework checksum mismatch." >&2
      echo "Expected: $ARTIFACT_SHA256" >&2
      echo "Actual:   $actual_sha256" >&2
      return 1
    fi
  else
    echo "Warning: TinyASR iOS xcframework checksum is not pinned." >&2
  fi
}

if [[ -f "$CACHE_ZIP_PATH" ]]; then
  echo "Using cached TinyASR iOS xcframework archive."
  if ! verify_zip_checksum "$CACHE_ZIP_PATH"; then
    echo "Discarding invalid cached TinyASR iOS xcframework archive." >&2
    rm -f "$CACHE_ZIP_PATH"
    echo "Cache entry was invalid; continuing to download path." >&2
  else
    cp "$CACHE_ZIP_PATH" "$ZIP_PATH"
  fi
fi

if [[ ! -f "$ZIP_PATH" ]]; then
  echo "Downloading TinyASR iOS xcframework:"
  echo "  $ARTIFACT_URL"
  if ! curl -fL --retry 3 --retry-delay 2 --progress-bar "$ARTIFACT_URL" -o "$ZIP_PATH"; then
    echo "Failed to download TinyASR iOS xcframework." >&2
    echo "If this is an offline or sandboxed build, seed the cache at:" >&2
    echo "  $CACHE_ZIP_PATH" >&2
    echo "or set SITEED_TINYASR_IOS_XCFRAMEWORK_URL to an accessible mirror." >&2
    exit 1
  fi
  if ! verify_zip_checksum "$ZIP_PATH"; then
    echo "Downloaded TinyASR iOS xcframework failed checksum verification." >&2
    exit 1
  fi
  mkdir -p "$CACHE_DIR"
  cp "$ZIP_PATH" "$CACHE_ZIP_PATH"
fi

echo "Extracting TinyASR iOS xcframework..."
unzip -q "$ZIP_PATH" -d "$TMP_DIR/unzipped"
DOWNLOADED_XCFRAMEWORK="$(find "$TMP_DIR/unzipped" -type d -name 'TinyAsr.xcframework' | head -n 1)"

if [[ -z "$DOWNLOADED_XCFRAMEWORK" ]]; then
  echo "Downloaded archive does not contain TinyAsr.xcframework" >&2
  exit 1
fi

rm -rf "$XCFRAMEWORK_DIR"
cp -R "$DOWNLOADED_XCFRAMEWORK" "$XCFRAMEWORK_DIR"

if [[ ! -f "$DEVICE_SLICE/libtinyasr.a" ]] || [[ ! -f "$SIMULATOR_SLICE/libtinyasr.a" ]]; then
  echo "Downloaded TinyAsr.xcframework is missing required device or simulator libtinyasr.a slices" >&2
  exit 1
fi

printf '%s' "$ARTIFACT_ID" > "$INSTALLED_MARKER"
echo "TinyASR iOS xcframework ready at $XCFRAMEWORK_DIR"
