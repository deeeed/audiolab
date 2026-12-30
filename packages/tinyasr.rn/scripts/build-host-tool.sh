#!/usr/bin/env bash
# Builds build/host/tinyasr-host: the shared C++ core with the pinned engine, for this machine.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/build-common.sh"

cargo build --release --features c-api --lib --manifest-path "$UPSTREAM_DIR/Cargo.toml"
OUTPUT="$PACKAGE_DIR/build/host/tinyasr-host"
mkdir -p "$(dirname "$OUTPUT")"
"${CXX:-c++}" -std=c++17 -O2 -Wall -Wextra -Werror \
  -I"$PACKAGE_DIR/cpp" -I"$PACKAGE_DIR/cpp/include" \
  "$PACKAGE_DIR/scripts/native-core/tinyasr_host.cpp" \
  "$PACKAGE_DIR/cpp/tinyasr_core.cpp" "$PACKAGE_DIR/cpp/wav_reader.cpp" \
  "$CARGO_TARGET_DIR/release/libtinyasr.a" -lz -o "$OUTPUT"
echo "Built $OUTPUT"
