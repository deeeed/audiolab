#!/bin/bash
# Native test runner for @siteed/audio-studio.
# Usage: ./scripts/run_tests.sh [platform] [type]
#   platform: all, android, ios (default: all)
#   type:     all, unit, instrumented (default: all; iOS has unit only)
#
# The Android instrumented suite does not run in CI; run it on a device before a
# release. With several devices attached, set ANDROID_SERIAL to pick one.
# iOS runs the SwiftPM AudioStudio-Package tests on IOS_SIMULATOR (default audiolab-1).
# The scripts in ios/tests/standalone check AVFoundation on macOS and do not load the
# library; run them directly with `swift <file>` (see ios/tests/README.md).

set -euo pipefail

PLATFORM=${1:-all}
TYPE=${2:-all}
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
ANDROID_DIR="$PROJECT_ROOT/../../apps/playground/android"

usage() {
    echo "Usage: $0 [all|android|ios] [all|unit|instrumented]" >&2
    exit 1
}

# Reject a selector that would run nothing, so a typo cannot pass as success.
case "$PLATFORM:$TYPE" in
    all:all | all:unit | all:instrumented | android:all | android:unit | android:instrumented | ios:all | ios:unit) ;;
    *) usage ;;
esac

run_android_tests() {
    echo "Android tests ($TYPE)"
    if [ "$TYPE" = "all" ] || [ "$TYPE" = "unit" ]; then
        (cd "$ANDROID_DIR" && APP_VARIANT=development ./gradlew :siteed-audio-studio:testDebugUnitTest)
    fi
    if [ "$TYPE" = "all" ] || [ "$TYPE" = "instrumented" ]; then
        (cd "$ANDROID_DIR" && APP_VARIANT=development ./gradlew :siteed-audio-studio:connectedDebugAndroidTest)
    fi
}

run_ios_tests() {
    [ "$TYPE" = "instrumented" ] && return
    echo "iOS tests"
    (cd "$PROJECT_ROOT" && npm run test:ios)
}

case $PLATFORM in
    android) run_android_tests ;;
    ios) run_ios_tests ;;
    all)
        run_android_tests
        run_ios_tests
        ;;
esac
