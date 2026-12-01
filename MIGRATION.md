# Migration Guide

## `@siteed/audio-studio` 3.x → 4.0

The full list is in the [CHANGELOG](packages/audio-studio/CHANGELOG.md). What you may need to change:

- **Expo SDK 58 and React Native 0.88 are required.** Stay on 3.x for older SDKs.
- **`ExpoAudioStreamModule` is gone.** Import `AudioStudioModule` instead.
- **Start errors have codes.** iOS `startRecording` and `prepareRecording` no longer reject with `"ERROR"`. Switch on `startRecordingErrorCode(error)`; both platforms use the same codes. `RECORDING_STOPPING` is new: Android rejects a start with it while the previous stop is still finishing, so retry once the stop resolves.
- **Filenames must be a single file name.** `filename` and `outputFileName` reject paths, `''`, `.` and `..`:
  - `startRecording`: `INVALID_CONFIG` on Android, `INVALID_SETTINGS` on iOS
  - `trimAudio`: `INVALID_OUTPUT_FILENAME`
- **iOS applies the numeric options you pass.** `channels`, `bitDepth`, `interval`, `intervalAnalysis`, `segmentDurationMs` and the compressed `bitrate` used to fall back to their defaults on iOS. If your app passed values it never got, check the output format and how often `onAudioStream` fires.
- **iOS `trimAudio` is stricter.** An AAC bitrate or sample rate the encoder cannot produce is an error, and the output keeps the input's bit depth unless you set one.
- **iOS range checks.** `extractAudioAnalysis` and `extractAudioData` reject a negative or inverted range with `INVALID_RANGE`.
- **iOS raw AAC.** With `output.compressed.preferRawStream: true` the file is raw ADTS `.aac`, not `.m4a`.
- **Interruption reasons.** An exhaustive switch on the interruption `reason` needs cases for `'deviceChanged'`, `'userResumed'` and `'resumeFailed'`.
- **Android notification.** With the default config, the recording notification and foreground service now end when the recording stops.

New in 4.0: `extractLibrosaFeatures`, `addRecordingErrorListener`, and `android.audioSource` with `androidAudioSource` on the start result.

`@siteed/expo-audio-studio` and `@siteed/expo-audio-stream` stay on 3.x. Install `@siteed/audio-studio` to get 4.0.

---

## Repo Rename: `expo-audio-stream` → `audiolab`

This monorepo has been renamed from `expo-audio-stream` to `audiolab` to better reflect its scope.
GitHub automatically redirects all old URLs, so existing links and git remotes will continue to work.

---

## Package Renames

### `@siteed/expo-audio-studio` → `@siteed/audio-studio`

The main audio processing package has been renamed. The old package is still published as a **compatibility shim** — it re-exports everything from `@siteed/audio-studio` so existing projects keep working. However, you should migrate at your earliest convenience as the shim will stop receiving updates eventually.

**Migrate:**

```bash
# Remove old package
yarn remove @siteed/expo-audio-studio

# Install new package
yarn add @siteed/audio-studio
```

Then update your imports:

```ts
// Before
import { AudioRecorder, useAudioRecorder } from '@siteed/expo-audio-studio'

// After
import { AudioRecorder, useAudioRecorder } from '@siteed/audio-studio'
```

No other changes required — the API is identical.

---

### `@siteed/expo-audio-stream`

The original streaming package. If you're still on `@siteed/expo-audio-stream`, migrate directly to `@siteed/audio-studio`:

```bash
yarn remove @siteed/expo-audio-stream
yarn add @siteed/audio-studio
```

---

## The renames change no API

All package renames are cosmetic — the APIs, types, and native module behavior are unchanged.
If you encounter any issues after migrating, please [open an issue](https://github.com/deeeed/audiolab/issues).

---

## Why the Rename?

What started as a simple audio streaming library for Expo has grown into a full audio processing SDK:

- **`@siteed/audio-studio`** — full audio processing: recording, analysis, waveform, trimming, transcription
- **`@siteed/audio-ui`** — UI components: waveform visualizer, spectrogram, audio player
- **`@siteed/react-native-essentia`** — audio feature extraction (MFCC, mel-spectrogram, etc.); deprecated: no longer maintained, kept for reference
- **`@siteed/sherpa-onnx.rn`** — on-device speech recognition & TTS via Sherpa-ONNX

The name `audiolab` captures this better. The "expo" prefix is also being phased out as the packages work with bare React Native projects.
