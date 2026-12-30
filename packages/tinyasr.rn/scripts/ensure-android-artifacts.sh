#!/usr/bin/env bash
# Puts the TinyASR Android AAR of this package version in prebuilt/android, from the cache or the
# GitHub release. A local build from build-tinyasr-android.sh is kept.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PACKAGE_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
OUTPUT_AAR="$PACKAGE_DIR/prebuilt/android/TinyAsr-Android.aar"
# Names the installed AAR: its SHA-256, or "local-<tinyasrBuild>" for a source build.
INSTALLED_MARKER="$OUTPUT_AAR.installed"
NODE_BINARY="${NODE_BINARY:-node}"

package_value() {
  (cd "$PACKAGE_DIR" && "$NODE_BINARY" -e "process.stdout.write(String(require('./package.json')$1 || ''))")
}

PACKAGE_VERSION="$(package_value .version)"
RELEASE_TAG="$("$NODE_BINARY" -e "process.stdout.write(encodeURIComponent('@siteed/tinyasr.rn@${PACKAGE_VERSION}'))")"
DEFAULT_URL="https://github.com/deeeed/audiolab/releases/download/${RELEASE_TAG}/TinyAsr-Android.aar"
ARTIFACT_URL="${SITEED_TINYASR_ANDROID_AAR_URL:-$DEFAULT_URL}"
ARTIFACT_SHA256="${SITEED_TINYASR_ANDROID_AAR_SHA256:-$(package_value .tinyasrArtifacts?.android?.aarSha256)}"
LOCAL_ID="local-$(package_value .tinyasrBuild)"

if [[ -n "${SITEED_TINYASR_ANDROID_CACHE_DIR:-}" ]]; then
  CACHE_ROOT="$SITEED_TINYASR_ANDROID_CACHE_DIR"
elif [[ -n "${XDG_CACHE_HOME:-}" ]]; then
  CACHE_ROOT="$XDG_CACHE_HOME/@siteed/tinyasr.rn/android"
elif [[ -n "${HOME:-}" ]]; then
  CACHE_ROOT="$HOME/.cache/@siteed/tinyasr.rn/android"
else
  echo "Set SITEED_TINYASR_ANDROID_CACHE_DIR, XDG_CACHE_HOME, or HOME." >&2
  exit 1
fi

if [[ ! "$ARTIFACT_SHA256" =~ ^[a-fA-F0-9]{64}$ ]]; then
  echo "TinyASR Android artifact checksum is missing or invalid." >&2
  exit 1
fi

hash_file() {
  if command -v shasum >/dev/null 2>&1; then
    shasum -a 256 "$1" | awk '{print $1}'
  else
    sha256sum "$1" | awk '{print $1}'
  fi
}

verify_artifact() {
  [[ "$(hash_file "$1")" == "$ARTIFACT_SHA256" ]] || return 1
  local entries
  entries="$(unzip -Z1 "$1")"
  grep -qx 'jni/arm64-v8a/libtinyasr-jni\.so' <<< "$entries"
}

if [[ -f "$OUTPUT_AAR" ]]; then
  if [[ -z "${SITEED_TINYASR_ANDROID_AAR_SHA256:-}" &&
    "$(cat "$INSTALLED_MARKER" 2>/dev/null || true)" == "$LOCAL_ID" ]] || verify_artifact "$OUTPUT_AAR"; then
    exit 0
  fi
fi

CACHE_DIR="$CACHE_ROOT/$PACKAGE_VERSION-$ARTIFACT_SHA256"
CACHE_AAR="$CACHE_DIR/TinyAsr-Android.aar"
TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT
DOWNLOADED_AAR="$TMP_DIR/TinyAsr-Android.aar"

if [[ -f "$CACHE_AAR" ]] && verify_artifact "$CACHE_AAR"; then
  cp "$CACHE_AAR" "$DOWNLOADED_AAR"
else
  echo "Downloading the TinyASR Android AAR from $ARTIFACT_URL"
  if ! curl -fL --retry 3 --retry-delay 2 --progress-bar "$ARTIFACT_URL" -o "$DOWNLOADED_AAR"; then
    echo "Failed to download the TinyASR Android AAR." >&2
    echo "Offline builds can seed $CACHE_AAR, or set SITEED_TINYASR_ANDROID_AAR_URL to a mirror." >&2
    exit 1
  fi
  if ! verify_artifact "$DOWNLOADED_AAR"; then
    echo "The TinyASR Android AAR failed checksum or content validation." >&2
    exit 1
  fi
  mkdir -p "$CACHE_DIR"
  cp "$DOWNLOADED_AAR" "$CACHE_AAR"
fi

mkdir -p "$(dirname "$OUTPUT_AAR")"
cp "$DOWNLOADED_AAR" "$OUTPUT_AAR"
printf '%s' "$ARTIFACT_SHA256" > "$INSTALLED_MARKER"
echo "TinyASR Android artifact ready at $OUTPUT_AAR"
