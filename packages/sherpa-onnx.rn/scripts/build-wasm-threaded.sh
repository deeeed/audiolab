#!/bin/bash

# Build wasm/sherpa-onnx-wasm-threaded.{js,wasm}, the combined web build with threads.
# sherpa-worker.js loads it for diarization on cross-origin isolated pages. Without it, or anywhere
# else, the worker uses sherpa-onnx-wasm-combined.
#
# The ONNX Runtime library that sherpa-onnx downloads has no threads, so this builds it
# from source first. That is slow and takes about 4 GB, but only happens once.
#
# Usage: scripts/build-wasm-threaded.sh   (JOBS=6 limits the parallel compile jobs)

set -euo pipefail

PACKAGE_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ORT_VERSION="1.28.2"
JOBS="${JOBS:-6}"
WORK_DIR="${WASM_THREADED_DIR:-$PACKAGE_DIR/third_party/wasm-threaded}"
ORT_SRC="$WORK_DIR/onnxruntime-src"
ORT_OUT="$WORK_DIR/onnxruntime-build"
ORT_LIB="$ORT_OUT/Release/libonnxruntime_webassembly.a"
EMSDK="$ORT_SRC/cmake/external/emsdk"
SHERPA_SRC="$WORK_DIR/sherpa-onnx"
SHERPA_PINNED="$PACKAGE_DIR/third_party/sherpa-onnx"

# Fails when the text to replace is gone, so a version bump cannot skip an edit.
replace_in() {
  FROM="$2" TO="$3" perl -0pi -e '
    next if index($_, $ENV{TO}) >= 0;
    s/\Q$ENV{FROM}\E/$ENV{TO}/ or $missing = 1;
    END { $? = 1 if $missing }
  ' "$1" || { echo "Error: cannot patch $1" >&2; exit 1; }
}

mkdir -p "$WORK_DIR"

if [ ! -f "$ORT_LIB" ]; then
  if [ ! -d "$ORT_SRC" ]; then
    git clone --depth 1 --branch "v$ORT_VERSION" --recurse-submodules --shallow-submodules \
      https://github.com/microsoft/onnxruntime "$ORT_SRC"
  fi
  # Threaded web builds default to a global thread pool, which sherpa-onnx never creates.
  replace_in "$ORT_SRC/onnxruntime/core/framework/session_options.h" \
    "defined(__EMSCRIPTEN_PTHREADS__)
  static constexpr bool DEFAULT_USE_PER_SESSION_THREADS = false;" \
    "defined(__EMSCRIPTEN_PTHREADS__)
  static constexpr bool DEFAULT_USE_PER_SESSION_THREADS = true;"
  python3 "$ORT_SRC/tools/ci_build/build.py" --build_dir "$ORT_OUT" --config Release \
    --build_wasm_static_lib --enable_wasm_simd --enable_wasm_threads \
    --disable_wasm_exception_catching --disable_rtti --skip_tests \
    --compile_no_warning_as_error --parallel "$JOBS"
fi

"$PACKAGE_DIR/apply-upstream-patches.sh"
if [ ! -d "$SHERPA_SRC" ]; then
  mkdir -p "$SHERPA_SRC"
  (cd "$SHERPA_PINNED" && tar cf - --exclude .git --exclude 'build*/' .) | tar xf - -C "$SHERPA_SRC"
fi
# sherpa-onnx cuts every web build down to one thread.
replace_in "$SHERPA_SRC/sherpa-onnx/c-api/c-api.cc" \
  "static int32_t GetNumThreads(int32_t num_threads) {
  int32_t n = SHERPA_ONNX_OR(num_threads, 1);
#if SHERPA_ONNX_ENABLE_WASM
" \
  "static int32_t GetNumThreads(int32_t num_threads) {
  int32_t n = SHERPA_ONNX_OR(num_threads, 1);
#if SHERPA_ONNX_ENABLE_WASM && !defined(__EMSCRIPTEN_PTHREADS__)
"

# The same Emscripten as ONNX Runtime.
# shellcheck disable=SC1091
source "$EMSDK/emsdk_env.sh"
ORT_PREBUILT="$WORK_DIR/onnxruntime"
mkdir -p "$ORT_PREBUILT/lib" "$ORT_PREBUILT/include"
cp "$ORT_SRC"/include/onnxruntime/core/session/*.h "$ORT_PREBUILT/include/"
cp "$ORT_LIB" "$ORT_PREBUILT/lib/libonnxruntime.a"

# The pool holds three more threads for each of two models (see MAX_THREADS in
# sherpa-worker.js). A thread that is not in the pool starts only after the worker is idle.
export SHERPA_ONNX_IS_USING_BUILD_WASM_SH=ON
cmake -S "$SHERPA_SRC" -B "$WORK_DIR/sherpa-build" -DCMAKE_BUILD_TYPE=Release \
  -DCMAKE_TOOLCHAIN_FILE="$EMSDK/upstream/emscripten/cmake/Modules/Platform/Emscripten.cmake" \
  -DCMAKE_C_FLAGS=-pthread -DCMAKE_CXX_FLAGS=-pthread \
  "-DCMAKE_EXE_LINKER_FLAGS=-pthread -sPTHREAD_POOL_SIZE=6" \
  -DFETCHCONTENT_SOURCE_DIR_ONNXRUNTIME="$ORT_PREBUILT" \
  -DBUILD_SHARED_LIBS=OFF -DSHERPA_ONNX_ENABLE_PORTAUDIO=OFF \
  -DSHERPA_ONNX_ENABLE_C_API=ON -DSHERPA_ONNX_ENABLE_TTS=ON \
  -DSHERPA_ONNX_ENABLE_WEBSOCKET=OFF -DSHERPA_ONNX_ENABLE_BINARY=OFF \
  -DSHERPA_ONNX_ENABLE_WASM=ON -DSHERPA_ONNX_ENABLE_WASM_COMBINED=ON \
  -DSHERPA_ONNX_LINK_LIBSTDCPP_STATICALLY=OFF
cmake --build "$WORK_DIR/sherpa-build" -j "$JOBS" --target sherpa-onnx-wasm-combined

for dir in "$PACKAGE_DIR/wasm" "$PACKAGE_DIR/../../apps/sherpa-voice/public/wasm"; do
  mkdir -p "$dir"
  for ext in js wasm; do
    cp "$WORK_DIR/sherpa-build/bin/sherpa-onnx-wasm-combined.$ext" "$dir/sherpa-onnx-wasm-threaded.$ext"
  done
  echo "Copied sherpa-onnx-wasm-threaded.{js,wasm} to $dir"
done
