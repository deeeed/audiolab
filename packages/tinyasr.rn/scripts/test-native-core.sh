#!/usr/bin/env bash
# Runs the shared C++ core on real speech: test-native-core.sh <model directory>
# The directory holds en-ru-uk.tzf.gz, silero_vad.onnx.gz, tinypar.tpar.gz and tinylid.bin.gz.
set -euo pipefail

PACKAGE_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
MODELS="$(cd "${1:?Pass the directory with the TinyASR model files}" && pwd)"
SPEECH="$PACKAGE_DIR/../../apps/playground/public/audio_samples/jfk.wav"
HOST="$PACKAGE_DIR/build/host/tinyasr-host"

bash "$PACKAGE_DIR/scripts/build-host-tool.sh"

expect() {
  local name="$1" pattern="$2"
  shift 2
  local output
  output="$("$@")"
  if ! grep -q "$pattern" <<< "$output"; then
    echo "FAIL: $name: no $pattern in:" >&2
    echo "$output" >&2
    exit 1
  fi
  echo "OK: $name"
}

MODEL=("$MODELS/en-ru-uk.tzf.gz" "$MODELS/silero_vad.onnx.gz" "$MODELS/tinypar.tpar.gz")
expect "file" '"country' "$HOST" transcribe "${MODEL[@]}" en 0 4 "$SPEECH"
expect "stream" '"type":"commit"' "$HOST" stream "${MODEL[@]}" en 0 4 "$SPEECH"
expect "language" '"language":"en"' "$HOST" detect "$MODELS/tinylid.bin.gz" "$MODELS/silero_vad.onnx.gz" - 0 "$SPEECH"
