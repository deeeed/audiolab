#!/bin/bash
set -euo pipefail
cd "${1:?repo path required}"
LOCAL="$PWD/packages/sherpa-onnx.rn/wasm"
DEST="$PWD/apps/sherpa-voice/public/wasm"
ARTIFACTS=(sherpa-onnx-wasm-combined.js sherpa-onnx-wasm-combined.wasm)

# A build from build-sherpa-wasm.sh --combined wins over the published package. The directory
# is gitignored and survives branch switches, so its copied glue must still match wasm-src.
SOURCE="$LOCAL"
for name in "${ARTIFACTS[@]}"; do
  if [ ! -s "$LOCAL/$name" ]; then SOURCE=""; fi
done
if [ -n "$SOURCE" ]; then
  for glue in packages/sherpa-onnx.rn/wasm-src/*.js; do
    if ! cmp -s "$glue" "$LOCAL/${glue##*/}"; then
      echo "Warning: ignoring stale local WASM build; ${glue##*/} differs from wasm-src" >&2
      SOURCE=""
      break
    fi
  done
fi

if [ -z "$SOURCE" ]; then
  # JavaScript bindings and WASM must come from the same package release.
  VERSION="$(node -e '
    const { version } = require(process.cwd() + "/packages/sherpa-onnx.rn/package.json");
    if (typeof version !== "string" || !/^[0-9]+\.[0-9]+\.[0-9]+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/.test(version)) {
      throw new Error("sherpa-onnx.rn must declare an exact package version");
    }
    process.stdout.write(version);
  ')"
  SOURCE="$PWD/.agent/cache/sherpa-wasm-$VERSION"
  mkdir -p "$SOURCE"
  for name in "${ARTIFACTS[@]}"; do
    if [ -s "$SOURCE/$name" ]; then continue; fi
    if ! curl --fail --location --proto '=https' --proto-redir '=https' --retry 2 --silent --show-error \
      "https://cdn.jsdelivr.net/npm/@siteed/sherpa-onnx.rn@$VERSION/wasm/$name" -o "$SOURCE/$name.download"; then
      # deps.sh prepares every slot, and native slots do not need the web build.
      case "${PLATFORM:-}" in
        ios|android|mobile)
          for stale in "${ARTIFACTS[@]}"; do rm -f "$DEST/$stale"; done
          echo "Warning: skipping web WASM prep on $PLATFORM slot; no local build and $name is unavailable for $VERSION" >&2
          exit 0 ;;
      esac
      exit 1
    fi
    mv "$SOURCE/$name.download" "$SOURCE/$name"
  done
fi

mkdir -p "$DEST"
for name in "${ARTIFACTS[@]}"; do cp "$SOURCE/$name" "$DEST/$name"; done
cp packages/sherpa-onnx.rn/wasm-src/*.js "$DEST/"
