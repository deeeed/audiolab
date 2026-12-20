#!/bin/bash
# Import the same managed credentials as the existing Audiolab project.
# Keep values off stdout and never load credential files.
AUDIOLAB_ENV_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
source "$AUDIOLAB_ENV_DIR/configured-paths.sh"
audiolab_check_paths || return 1
export PATH="$AUDIOLAB_NODE_BIN:$PATH"
for key in AUDIOLAB_NPM_TOKEN EAS_PROJECT_ID APPLE_TEAM_ID; do
  if [ -z "${!key:-}" ]; then
    value="$(launchctl getenv "$key" 2>/dev/null || true)"
    if [ -z "$value" ]; then
      value="$(tmux show-environment -g "$key" 2>/dev/null | sed "s/^$key=//" || true)"
    fi
    if [ -z "$value" ]; then
      value="$(security find-generic-password -a deeeed -s "$key" -w 2>/dev/null || true)"
    fi
    if [ -n "$value" ]; then export "$key=$value"; fi
  fi
done
# Public npm installs use the same empty-token default as CI.
export AUDIOLAB_NPM_TOKEN="${AUDIOLAB_NPM_TOKEN-}"
unset value key

audiolab_app_root() {
  node "$AUDIOLAB_ENV_DIR/select-target-app.mjs" "$1"
}
