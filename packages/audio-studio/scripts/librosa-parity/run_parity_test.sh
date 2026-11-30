#!/usr/bin/env bash
# Build and run the LibrosaFeatures parity test on the host (macOS/Linux).
set -euo pipefail
PKG="$(cd "$(dirname "$0")/../.." && pwd)"
# Private build dir per run, so concurrent checkouts never share binaries.
BUILD="$(mktemp -d "${TMPDIR:-/tmp}/librosa_parity.XXXXXX")"
trap 'rm -rf "$BUILD"' EXIT
cc -O2 -c "$PKG/cpp/kiss_fft/kiss_fft.c" -o "$BUILD/kiss_fft.o"
cc -O2 -c "$PKG/cpp/kiss_fft/kiss_fftr.c" -o "$BUILD/kiss_fftr.o"
c++ -std=c++17 -O2 -Wall -Wextra \
  -I"$PKG/cpp" \
  "$PKG/cpp/tests/librosa_parity_test.cpp" \
  "$PKG/cpp/LibrosaFeatures.cpp" \
  "$PKG/cpp/LibrosaFeaturesBridge.cpp" \
  "$BUILD/kiss_fft.o" "$BUILD/kiss_fftr.o" \
  -o "$BUILD/librosa_parity_test"
OUT="$BUILD/librosa_parity_test"
"$OUT" "$PKG/cpp/tests/librosa-fixtures" "$PKG/test-assets"
