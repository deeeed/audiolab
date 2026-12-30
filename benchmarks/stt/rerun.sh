#!/usr/bin/env bash
# Runs the benchmark on demand. Nothing schedules it.
#
#   rerun.sh host                     every engine on this Mac
#   rerun.sh web                      the web engines in headless Chrome, release build
#   rerun.sh android SERIAL           starts the run in the installed release app, over USB
#   rerun.sh ios LAN_ADDRESS          prints the link to open on the iPhone
#
# Afterwards: stt.py score RUN/*.raw.json, then stt.py publish RUN/*.scored.json.
# STT_BENCH_HOME (default ~/.cache/audiolab-stt-bench) keeps audio, models and the Python environment.
# Phone apps must be built with EXPO_PUBLIC_GIT_COMMIT and EXPO_PUBLIC_GIT_DIRTY=0 set, or the gate fails.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="$(cd "$HERE/../.." && pwd)"
HOME_DIR="${STT_BENCH_HOME:-$HOME/.cache/audiolab-stt-bench}"
PYTHON="$HOME_DIR/venv/bin/python"
COOLDOWN="${STT_BENCH_COOLDOWN:-60}"
TARGET="${1:-}"
RUN="$HERE/runs/$(date +%Y%m%d-%H%M%S)-$TARGET"
SCHEME="${STT_BENCH_SCHEME:-audioplayground}"

setup() {
  if [[ ! -x "$PYTHON" ]]; then
    python3.12 -m venv "$HOME_DIR/venv"
    "$PYTHON" -m pip install -q -r "$HERE/requirements.txt"
  fi
  "$PYTHON" "$HERE/download_clips.py" --root "$HOME_DIR/data"
}

git_state() {
  EXPO_PUBLIC_GIT_COMMIT="$(git -C "$REPO" rev-parse HEAD)"
  EXPO_PUBLIC_GIT_DIRTY=0
  if [[ -n "$(git -C "$REPO" status --porcelain -- apps/playground packages benchmarks/stt ':!benchmarks/stt/results' ':!packages/*/third_party')" ]]; then
    EXPO_PUBLIC_GIT_DIRTY=1
  fi
  export EXPO_PUBLIC_GIT_COMMIT EXPO_PUBLIC_GIT_DIRTY
}

link() { # address of `stt.py serve` as the phone sees it
  local engines
  engines="$("$PYTHON" -c "import json; print(','.join(e['id'] for e in json.load(open('$HERE/engines.json'))['engines'] if '$TARGET' in e['platforms']))")"
  echo "$SCHEME://stt-benchmark?autorun=1&clips=200&live=1&cooldown=$COOLDOWN&engines=$engines&clipsUrl=$1/clips&collect=$1"
}

case "$TARGET" in
  host)
    setup
    "$PYTHON" "$HERE/download_models.py" --root "$HOME_DIR/models"
    TOOL="${TINYASR_HOST_TOOL:-$REPO/packages/tinyasr.rn/build/host/tinyasr-host}"
    [[ -x "$TOOL" ]] || { echo "Build TinyASR first: packages/tinyasr.rn/setup.sh, then scripts/build-host-tool.sh" >&2; exit 1; }
    "$PYTHON" "$HERE/run_host.py" --root "$HOME_DIR" --out "$RUN" --cooldown "$COOLDOWN" --tinyasr-tool "$TOOL" "${@:2}"
    ;;
  web)
    setup
    git_state
    (cd "$REPO/apps/playground" && APP_VARIANT=production EXPO_WEB=true yarn expo export -p web --clear --output-dir "$RUN/dist")
    node "$HERE/run_web.mjs" --dist "$RUN/dist" --root "$HOME_DIR/data" --out "$RUN" --python "$PYTHON" --cooldown "$COOLDOWN" "${@:2}"
    ;;
  android)
    SERIAL="${2:?Usage: rerun.sh android SERIAL}"
    setup
    adb -s "$SERIAL" reverse tcp:8634 tcp:8634
    # Release builds allow plain HTTP to localhost, not to 127.0.0.1.
    # The quotes are for the shell on the phone, which would otherwise split the link at &.
    adb -s "$SERIAL" shell am start -a android.intent.action.VIEW -d "'$(link http://localhost:8634)'"
    "$PYTHON" "$HERE/stt.py" serve --root "$HOME_DIR/data" --out "$RUN"
    ;;
  ios)
    ADDRESS="${2:?Usage: rerun.sh ios LAN_ADDRESS}"
    setup
    echo "Open on the iPhone, for example with: xcrun devicectl device process launch --payload-url"
    link "http://$ADDRESS:8634"
    "$PYTHON" "$HERE/stt.py" serve --root "$HOME_DIR/data" --out "$RUN" --host "$ADDRESS"
    ;;
  *)
    sed -n '2,13p' "$0" >&2
    exit 2
    ;;
esac
