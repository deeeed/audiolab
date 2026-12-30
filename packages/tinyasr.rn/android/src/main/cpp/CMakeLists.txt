cmake_minimum_required(VERSION 3.22.1)
project(tinyasr_jni CXX)

# Run by build-tinyasr-android.sh, which builds the Rust library first.
if(NOT EXISTS "${TINYASR_STATIC_LIBRARY}")
  message(FATAL_ERROR "Set TINYASR_STATIC_LIBRARY to the built libtinyasr.a")
endif()

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CORE_DIR "${CMAKE_CURRENT_SOURCE_DIR}/../../../../cpp")

add_library(tinyasr-jni SHARED
  tinyasr_jni.cpp
  "${CORE_DIR}/tinyasr_core.cpp"
  "${CORE_DIR}/wav_reader.cpp")
target_include_directories(tinyasr-jni PRIVATE "${CORE_DIR}" "${CORE_DIR}/include")
target_compile_options(tinyasr-jni PRIVATE -Wall -Wextra -Werror -fvisibility=hidden
  "-ffile-prefix-map=${CORE_DIR}=/cpp" "-ffile-prefix-map=${CMAKE_CURRENT_SOURCE_DIR}=/jni")
# Export only the JNI functions, and support devices with 16 KB pages.
target_link_options(tinyasr-jni PRIVATE
  "-Wl,--version-script=${CMAKE_CURRENT_SOURCE_DIR}/exports.map"
  -Wl,--gc-sections -Wl,-z,max-page-size=16384 -Wl,--build-id=none)
target_link_libraries(tinyasr-jni PRIVATE "${TINYASR_STATIC_LIBRARY}" z log)
