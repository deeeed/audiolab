#!/usr/bin/env bash
# Builds prebuilt/web/tinyasr.wasm (SIMD128) and tinyasr-relaxed.wasm (relaxed SIMD).
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/scripts/build-common.sh"

OUTPUT_DIR="$PACKAGE_DIR/prebuilt/web"
require_targets wasm32-unknown-unknown
mkdir -p "$OUTPUT_DIR"

# Upstream's web crate has no lock file, and its only dependency is the pinned crate itself.
build_wasm() {
  local features="$1" output="$2"
  RUSTFLAGS="$REMAP_FLAGS -C target-feature=$features -C strip=symbols" cargo build --release \
    --manifest-path "$UPSTREAM_DIR/web/wasm/Cargo.toml" --target wasm32-unknown-unknown \
    --target-dir "$CARGO_TARGET_DIR/$output"
  cp "$CARGO_TARGET_DIR/$output/wasm32-unknown-unknown/release/tinyasr_web.wasm" "$OUTPUT_DIR/$output.wasm"
  echo "Built $OUTPUT_DIR/$output.wasm"
  echo "SHA-256: $(hash_file "$OUTPUT_DIR/$output.wasm")"
}

build_wasm "+simd128" tinyasr
build_wasm "+simd128,+relaxed-simd" tinyasr-relaxed

write_metadata "$OUTPUT_DIR/build-metadata.json" \
  "{\"rustc\":\"$(rustc --version)\",\"wasmSha256\":\"$(hash_file "$OUTPUT_DIR/tinyasr.wasm")\",\"relaxedWasmSha256\":\"$(hash_file "$OUTPUT_DIR/tinyasr-relaxed.wasm")\"}"
