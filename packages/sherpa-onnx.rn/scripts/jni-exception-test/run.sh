#!/usr/bin/env bash
# Build and run the ONNX inference JNI error-path test on the host. Needs only a C++17 compiler.
set -euo pipefail
DIR="$(cd "$(dirname "$0")" && pwd)"
BUILD="$(mktemp -d "${TMPDIR:-/tmp}/jni_exception_test.XXXXXX")"
trap 'rm -rf "$BUILD"' EXIT
"${CXX:-clang++}" -std=c++17 -Wall -Wextra -Werror ${CXXFLAGS:-} -I"$DIR/stubs" \
  "$DIR/jni_exception_test.cpp" -o "$BUILD/jni_exception_test"
"$BUILD/jni_exception_test"
