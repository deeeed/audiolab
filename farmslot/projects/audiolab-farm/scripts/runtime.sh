#!/bin/bash
set -euo pipefail
export IOS_DEVICE_UDID="${9:-}"
source "$(dirname "$0")/env.sh"
MODE="${1:?mode required}"
REPO_PATH="${2:?repo required}"
if [ "$MODE" = launch ] && [ "${FARMSLOT_RECIPE_MANIFEST_GUARD:-}" != 1 ]; then
  exec node "$(dirname "$0")/preserve-recipe-manifest.mjs" "$REPO_PATH" bash "$0" "$@"
fi
export METRO_PORT="${3:?Metro port required}" WATCHER_PORT="${3}"
export CDP_PORT="${4:-}" PLATFORM="${5:-}" IOS_SIMULATOR="${6:-}" ADB_SERIAL="${7:-}"
export IOS_CDP_DEVICE_ID="${10:-}"
if [[ -n "$IOS_DEVICE_UDID" ]]; then export DEVICE_MODE=device; fi
export APP_VARIANT="${APP_VARIANT:-development}" NODE_ENV="${NODE_ENV:-development}"
export EXPO_PUBLIC_FARMSLOT_RECIPE_BRIDGE=1 HEADLESS=1 COREPACK_ENABLE_DOWNLOAD_PROMPT=0
if [ -n "${8:-}" ]; then export WEB_BROWSER_PID_FILE="$REPO_PATH/$8"; fi
APP_ROOT="$(audiolab_app_root "$REPO_PATH")"
mkdir -p "$REPO_PATH/.agent/cache/tmp"
METRO_APP_MARKER="$REPO_PATH/.agent/metro-app-root-${METRO_PORT}"
ln -sfn "$APP_ROOT/.agent/metro.log" "$REPO_PATH/.agent/audiolab-metro.log"
export TMPDIR="$REPO_PATH/.agent/cache/tmp" YARN_CACHE_FOLDER="$REPO_PATH/.agent/cache/yarn"
cd "$APP_ROOT"
stop_mismatched_metro() {
  local current_owner=""
  if [ -f "$METRO_APP_MARKER" ]; then
    current_owner="$(cat "$METRO_APP_MARKER" 2>/dev/null || true)"
  fi
  local pids=""
  pids="$(lsof -tiTCP:"$METRO_PORT" -sTCP:LISTEN 2>/dev/null || true)"
  if [ -z "$pids" ]; then
    rm -f "$METRO_APP_MARKER"
    return 0
  fi
  if [ -z "$current_owner" ]; then
    local pid cmd app_dir
    for pid in $pids; do
      cmd="$(ps -p "$pid" -o command= 2>/dev/null || true)"
      for app_dir in "$REPO_PATH/apps/"*; do
        [ -d "$app_dir" ] || continue
        if [ "$app_dir" != "$APP_ROOT" ] && [[ "$cmd" == *"$app_dir"* ]]; then
          current_owner="$app_dir"
          break 2
        fi
      done
    done
  fi
  if [ -n "$current_owner" ] && [ "$current_owner" != "$APP_ROOT" ]; then
    if [ -x "$current_owner/scripts/agentic/stop-metro.sh" ] || [ -f "$current_owner/scripts/agentic/stop-metro.sh" ]; then
      (cd "$current_owner" && bash scripts/agentic/stop-metro.sh) || true
    fi
    pids="$(lsof -tiTCP:"$METRO_PORT" -sTCP:LISTEN 2>/dev/null || true)"
    if [ -n "$pids" ]; then
      kill $pids 2>/dev/null || true
      local tries=0
      while [ "$tries" -lt 20 ] && lsof -nP -iTCP:"$METRO_PORT" -sTCP:LISTEN >/dev/null 2>&1; do
        sleep 0.1
        tries=$((tries + 1))
      done
    fi
    rm -f "$METRO_APP_MARKER"
  fi
}
launch_browser() {
  WEB_HEADLESS=true WEB_BROWSER_CHANNEL=chrome exec node scripts/agentic/web-browser.mjs launch "$@"
}
case "$MODE" in
  metro)
    stop_mismatched_metro
    printf '%s\n' "$APP_ROOT" > "$METRO_APP_MARKER"
    exec bash scripts/agentic/start-metro.sh
    ;;
  metro-stop)
    rm -f "$METRO_APP_MARKER"
    exec bash scripts/agentic/stop-metro.sh
    ;;
  launch)
    stop_mismatched_metro
    printf '%s\n' "$APP_ROOT" > "$METRO_APP_MARKER"
    if [ "$PLATFORM" = web ]; then
      bash scripts/agentic/start-metro.sh
      launch_browser
    fi
    exec bash scripts/agentic/preflight.sh
    ;;
  browser) launch_browser --wait-browser ;;
  browser-health) exec node scripts/agentic/web-browser.mjs wait-ready ;;
  browser-stop) exec node scripts/agentic/web-browser.mjs close ;;
  *) echo "Unknown runtime mode: $MODE" >&2; exit 1 ;;
esac
