# iOS Audio Format Tests

This directory contains test scripts for validating audio format support on iOS/macOS.

## Opt-in decoder test

`AudioStreamDecoderTests.testDecoderEmitsChunksForTinyWav` decodes a real file through AVFoundation. On a cold simulator the first AudioToolbox use takes about 8 s, so the default suite skips it. Run it with:

```bash
TEST_RUNNER_AUDIOSTUDIO_DECODER_INTEGRATION=1 npm run test:ios   # simulator
AUDIOSTUDIO_DECODER_INTEGRATION=1 swift test                    # macOS
```

## Standalone scripts

`standalone/*.swift` check AVFoundation recording, processing and streaming on macOS. They do not import the library, so they are not a test of it: library behaviour is covered by the SwiftPM package (`npm run test:ios`, in CI) and by on-device runs. Run one directly:

```bash
cd standalone && swift audio_streaming_test.swift
```

`audio_recording_test.swift` records from the Mac microphone for a wall-clock second and checks the file size, so that one check can fail on a busy machine.

## Opus Support Test

The `opus_support_test_macos.swift` script verifies that while `kAudioFormatOpus` is defined in the iOS SDK, AVAudioRecorder cannot actually encode Opus audio.

### Running the Test

```bash
# On macOS (for quick validation)
swift opus_support_test_macos.swift

# On iOS device/simulator (requires Xcode)
# Copy the test to an iOS project and run it
```

### Test Results

- ✅ `kAudioFormatOpus` constant exists (value: 1869641075)
- ✅ AVAudioRecorder accepts Opus settings without errors
- ❌ Recording produces 0-byte files (no actual encoding)
- ✅ AAC format works correctly as fallback

### Why This Matters

This test proves that expo-audio-studio's automatic fallback from Opus to AAC on iOS is necessary and correct. Despite the SDK defining the Opus format constant, the actual encoding functionality is not implemented in AVAudioRecorder.

## Format Verification

To verify actual file formats:

```bash
# Check file type
file recording.m4a  # Should show: ISO Media, MP4 Base Media
file recording.aac  # Should show: ADTS, AAC

# Get detailed info (requires mediainfo)
mediainfo recording.m4a
```