#!/usr/bin/env bash
# Runs the shared C++ core on real speech: test-native-core.sh <model directory>
# The directory holds en.tzf.gz, en-ru-uk.tzf.gz, silero_vad.onnx.gz, tinypar.tpar.gz and tinylid.bin.gz.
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

HELPERS=("$MODELS/silero_vad.onnx.gz" "$MODELS/tinypar.tpar.gz")
ENGINE="$(node -p "/TINYASR_ENGINE_VERSION = (\d+)/.exec(fs.readFileSync('$PACKAGE_DIR/src/version.ts', 'utf8'))[1]")"
EN=("$MODELS/en.tzf.gz" "${HELPERS[@]}")
expect "engine version" "\"engineVersion\":$ENGINE}" "$HOST" transcribe "${EN[@]}" en-US 0 4 "$SPEECH"
# The pack writes its punctuation with a second model inside the file.
expect "file" '"text":"country[,.?]"' "$HOST" transcribe "${EN[@]}" en-US 0 4 "$SPEECH"
expect "stream" '"type":"commit"' "$HOST" stream "${EN[@]}" en-US 0 4 "$SPEECH"
expect "plain language code" '"language":"en-US"' "$HOST" transcribe "${EN[@]}" en 0 4 "$SPEECH"
expect "older pack" '"country' "$HOST" transcribe "$MODELS/en-ru-uk.tzf.gz" "${HELPERS[@]}" en 0 4 "$SPEECH"
expect "language" '"language":"en"' "$HOST" detect "$MODELS/tinylid.bin.gz" "$MODELS/silero_vad.onnx.gz" - 0 "$SPEECH"
