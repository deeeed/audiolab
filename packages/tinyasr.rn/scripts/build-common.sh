# Shared by build-tinyasr-{ios,android,web}.sh. Source it, do not run it.

PACKAGE_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
UPSTREAM_DIR="$PACKAGE_DIR/third_party/tinyasr"
TINYASR_COMMIT="$(node -p "require('$PACKAGE_DIR/package.json').tinyasrCommit")"
TINYASR_BUILD="$(node -p "require('$PACKAGE_DIR/package.json').tinyasrBuild")"
CARGO_TARGET_DIR="${CARGO_TARGET_DIR:-$PACKAGE_DIR/build/cargo}"
export CARGO_TARGET_DIR
# rustup's default location is not on PATH in a non-login shell.
export PATH="$PATH:${CARGO_HOME:-$HOME/.cargo}/bin"

if ! command -v cargo >/dev/null 2>&1; then
  echo "Error: cargo (Rust 1.85 or later) is required. See https://rustup.rs." >&2
  exit 1
fi

if [[ "$(git -C "$UPSTREAM_DIR" rev-parse HEAD 2>/dev/null || true)" != "$TINYASR_COMMIT" ||
  ! -f "$UPSTREAM_DIR/Cargo.toml" ]]; then
  echo "TinyASR sources are not at $TINYASR_COMMIT. Run setup.sh first." >&2
  exit 1
fi

# cpp/include holds copies so the bridges compile without the submodule.
for header in tinyasr.h tinylid.h; do
  if ! cmp -s "$UPSTREAM_DIR/include/$header" "$PACKAGE_DIR/cpp/include/$header"; then
    echo "cpp/include/$header differs from the pinned TinyASR sources. Copy it again." >&2
    exit 1
  fi
done

# Keep local paths out of the binaries, so builds on different machines can match.
REMAP_FLAGS="--remap-path-prefix=$UPSTREAM_DIR=/tinyasr --remap-path-prefix=${CARGO_HOME:-$HOME/.cargo}=/cargo --remap-path-prefix=$(rustc --print sysroot)=/rust"

require_targets() {
  local target
  for target in "$@"; do
    if [[ ! -d "$(rustc --print target-libdir --target "$target" 2>/dev/null)" ]]; then
      echo "Error: Rust target $target is missing. Run: rustup target add $target" >&2
      exit 1
    fi
  done
}

hash_file() {
  if command -v shasum >/dev/null 2>&1; then
    shasum -a 256 "$1" | awk '{print $1}'
  else
    sha256sum "$1" | awk '{print $1}'
  fi
}

# Records what a build came from: write_metadata <file> <JSON object with more fields>
write_metadata() {
  local output="$1"
  node -e '
    const [output, tinyasrVersion, tinyasrBuild, tinyasrCommit, extra] = process.argv.slice(1)
    const metadata = { tinyasrVersion, tinyasrBuild, tinyasrCommit, ...JSON.parse(extra) }
    require("fs").writeFileSync(output, JSON.stringify(metadata, null, 2) + "\n")
  ' "$output" "$(node -p "require('$PACKAGE_DIR/package.json').tinyasrVersion")" "$TINYASR_BUILD" "$TINYASR_COMMIT" "$2"
}

# Zips the files of a directory so that the same input gives the same archive.
reproducible_zip() {
  local source_dir="$1"
  local output="$2"
  # The archive records permissions, which depend on the umask.
  chmod -R u=rwX,go=rX "$source_dir"
  find "$source_dir" -exec touch -t 198001010000 {} +
  rm -f "$output"
  (cd "$source_dir" && find . -type f -print | LC_ALL=C sort | zip -X -q "$output" -@)
}
