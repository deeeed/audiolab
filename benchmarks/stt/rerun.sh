#!/usr/bin/env bash
# Runs the benchmark on demand. Nothing schedules it.
#
#   rerun.sh host                     every engine on this Mac
#   rerun.sh web                      the web engines in headless Chrome, release build
#   rerun.sh android SERIAL           every engine in the installed release app, over USB
#   rerun.sh ios UDID                 the same on an iPhone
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
  android | ios)
    DEVICE="${2:?Usage: rerun.sh $TARGET DEVICE}"
    setup
    "$PYTHON" "$HERE/run_phone.py" "$TARGET" "$DEVICE" --root "$HOME_DIR/data" --out "$RUN" \
      --app "${STT_BENCH_APP:-net.siteed.audioplayground}" --scheme "${STT_BENCH_SCHEME:-audioplayground}" --cooldown "${STT_BENCH_COOLDOWN:-300}" "${@:3}"
    ;;
  *)
    sed -n '2,13p' "$0" >&2
    exit 2
    ;;
esac
