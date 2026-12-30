#!/usr/bin/env bash
# Checks out the TinyASR sources that package.json and the submodule gitlink pin.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
UPSTREAM_DIR="$SCRIPT_DIR/third_party/tinyasr"
UPSTREAM_URL="https://github.com/dkaraush/tinyasr.git"
TINYASR_COMMIT="$(node -p "require('$SCRIPT_DIR/package.json').tinyasrCommit")"

command -v git >/dev/null 2>&1 || {
  echo "Error: git is required." >&2
  exit 1
}

if [[ ! -e "$UPSTREAM_DIR/.git" ]]; then
  mkdir -p "$UPSTREAM_DIR"
  git -C "$UPSTREAM_DIR" init -q
  git -C "$UPSTREAM_DIR" remote add origin "$UPSTREAM_URL"
fi

# The repository also holds about 1.3 GB of model packs and prebuilt WASM. The builds need neither.
git -C "$UPSTREAM_DIR" config remote.origin.promisor true
git -C "$UPSTREAM_DIR" config remote.origin.partialclonefilter blob:none
git -C "$UPSTREAM_DIR" sparse-checkout set --no-cone '/*' '!/models/' '!/web/*.wasm'
git -C "$UPSTREAM_DIR" fetch -q --depth 1 --filter=blob:none origin "$TINYASR_COMMIT"
git -C "$UPSTREAM_DIR" checkout -q --force --detach "$TINYASR_COMMIT"

ACTUAL_HEAD="$(git -C "$UPSTREAM_DIR" rev-parse HEAD)"
if [[ "$ACTUAL_HEAD" != "$TINYASR_COMMIT" ]]; then
  echo "Error: TinyASR checkout is at $ACTUAL_HEAD, expected $TINYASR_COMMIT." >&2
  exit 1
fi

echo "TinyASR sources ready at $TINYASR_COMMIT."
