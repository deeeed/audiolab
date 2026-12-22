# `@siteed/moonshine.rn`

[![Version](https://img.shields.io/npm/v/@siteed/moonshine.rn.svg)](https://www.npmjs.com/package/@siteed/moonshine.rn)
[![Downloads](https://img.shields.io/npm/dt/@siteed/moonshine.rn.svg)](https://www.npmjs.com/package/@siteed/moonshine.rn)
[![License](https://img.shields.io/npm/l/@siteed/moonshine.rn.svg)](https://www.npmjs.com/package/@siteed/moonshine.rn)
[![GitHub stars](https://img.shields.io/github/stars/deeeed/audiolab.svg?style=social&label=Star)](https://github.com/deeeed/audiolab)

**Give it a GitHub star, if you found this repo useful.**

React Native bindings for Moonshine on-device speech recognition, offline
transcription from decoded PCM, streaming transcription, and intent
recognition across iOS, Android, and web.

## Highlights

- Offline transcription from decoded PCM
- Streaming transcription with incremental transcript events
- Incremental transcript events during streaming and offline processing
- Word timestamps when the required model assets are present
- Intent recognizer support
- Web backend built on `onnxruntime-web`
- Typed transcriber API with explicit cancellation support

## Install

```bash
yarn add @siteed/moonshine.rn
```

For Expo / React Native apps using Yarn Berry, `node-modules` is still the most
predictable setup:

```yaml
nodeLinker: node-modules
```

## Platform requirements

- **Android:** `minSdkVersion 26`. Expo apps default to 24; see [Expo](#expo).
- **iOS:** iOS 16.4 or later. Rebuild the native app after installing or
  upgrading the package.
- **Web:** no setup. The package loads `onnxruntime-web` itself.
- **Expo:** a development or release build. Expo Go does not include the
  native code.

### Expo

Add `expo-build-properties` (`npx expo install expo-build-properties`) and set
the Android minimum SDK. The keep rule stops R8, which new Expo apps enable for
Android release builds, from renaming the Moonshine classes that the native
library looks up by name. Without it, release builds fail to create a
transcriber with `no "Ljava/lang/String;" field "name" in class
"Lai/moonshine/voice/TranscriberOption;"`.

```json
{
  "expo": {
    "plugins": [
      [
        "expo-build-properties",
        {
          "android": {
            "minSdkVersion": 26,
            "extraProguardRules": "-keep class ai.moonshine.voice.** { *; }"
          }
        }
      ]
    ]
  }
}
```

Then build the native app with `npx expo run:ios` / `npx expo run:android`, or
`npx expo prebuild` and your usual native build. For an Android release APK,
build the app module: `npx expo run:android --variant release` or
`./gradlew :app:assembleRelease`. A bare `./gradlew assembleRelease` also tries
to package this library as an AAR and fails with `Direct local .aar file
dependencies are not supported when building an AAR`.

## Consumer setup at a glance

| Platform | What consumers do | What the package does | Customization hooks |
| --- | --- | --- | --- |
| iOS | Install the package, then run `pod install` / rebuild the native app. | Downloads the checksum-pinned `Moonshine.xcframework.zip` for the installed package version and caches it outside `node_modules`. | `SITEED_MOONSHINE_IOS_XCFRAMEWORK_URL`, `SITEED_MOONSHINE_IOS_XCFRAMEWORK_SHA256`, `SITEED_MOONSHINE_IOS_CACHE_DIR`. |
| Android | Install the package and rebuild the app. | Downloads a checksum-pinned isolated AAR from the matching GitHub release; the heavy AAR is not shipped in npm. | `SITEED_MOONSHINE_ANDROID_ISOLATED_AAR_URL`, `SITEED_MOONSHINE_ANDROID_AAR`, `SITEED_MOONSHINE_ANDROID_USE_MAVEN`. |
| Web | Create a transcriber; configure asset URLs only to self-host. | Loads `onnxruntime-web` and fetches model assets from the configured CDN/base path. | `configureMoonshineWeb()`, `webEncoderUrl`, `webDecoderUrl`, `webProgressModelBasePath`. |

Most apps do not need native customization. Use the override hooks only for
mirrors, offline CI cache seeding, source-built native artifacts, or self-hosted
web model assets.

## Quick start

### Get a model (Android and iOS)

The package does not bundle speech models. Download one model directory to the
device, for example with `expo-file-system`, and pass its path as `modelPath`.
For `modelArch: 'small-streaming'`, download these files from
`https://download.moonshine.ai/model/small-streaming-en/quantized_26_11_02/`
(about 220 MB together):

```text
adapter.ort  cross_kv.ort  decoder_kv.ort  decoder_kv_with_attention.ort
encoder.ort  frontend.model.ort  frontend.weights.ort
streaming_config.json  tokenizer.bin
```

`tiny-streaming` uses the same file names under
`https://download.moonshine.ai/model/tiny-streaming-en/quantized_26_11_02/`.
`modelPath` takes an absolute path or a `file://` URI. Web needs no download;
see [Web](#web).

### Create a transcriber from files

```ts
import Moonshine from '@siteed/moonshine.rn';

const transcriber = await Moonshine.createTranscriberFromFiles({
  modelArch: 'small-streaming',
  modelPath: '/absolute/path/to/model-dir',
  options: {
    wordTimestamps: true,
  },
});

const result = await transcriber.transcribe({
  input: samples,
  sampleRate: 16000,
});
console.log(result.text);
```

### Cancel an in-flight offline transcription

```ts
const controller = new AbortController();

const transcriptionPromise = transcriber.transcribe({
  input: samples,
  sampleRate: 16000,
  signal: controller.signal,
});

controller.abort();

try {
  await transcriptionPromise;
} catch (error) {
  if (
    error &&
    typeof error === 'object' &&
    'code' in error &&
    error.code === 'MOONSHINE_TRANSCRIPTION_CANCELLED'
  ) {
    console.log('Transcription cancelled');
  }
}
```

### Transcribe live microphone audio

The package does not capture audio. Feed mono float samples from your own
recorder, for example `@siteed/audio-studio` with `streamFormat: 'float32'`. Web
accepts only 16 kHz; record at 16 kHz on every platform to keep one code path.

With `@siteed/audio-studio`:

- In an Expo app, add its config plugin, which sets the microphone permissions;
  see [its installation guide](https://deeeed.github.io/audiolab/docs/installation/).
  Call `AudioStudioModule.requestPermissionsAsync()` before you start recording.
- Use `encoding: 'pcm_16bit'` on Android and `'pcm_32bit'` on iOS and web. On a
  Pixel 6a, `pcm_32bit` logs an error and falls back to 16-bit. Chunks arrive as
  `Float32Array` either way.
- If you set `enableBackgroundAudio: false` in its config plugin, also pass
  `keepAwake: false` when you start recording. Otherwise the Android recorder
  tries to take a wake lock without the `WAKE_LOCK` permission and logs an error.

```ts
// Subscribe before starting, so no line is missed.
const removeListener = transcriber.addListener((event) => {
  switch (event.type) {
    case 'lineStarted':
    case 'lineUpdated':
    case 'lineTextChanged':
    case 'lineCompleted':
      console.log(event.line);
      break;
    case 'transcriptionCancelled':
      console.warn('Transcription cancelled');
      break;
    case 'error':
      console.error(event.error);
      break;
  }
});

await transcriber.start();

// For each recorded chunk (Float32Array or number[]), in order:
await transcriber.addAudio(chunk, 16000);

// After the recorder stops and the last addAudio() resolves:
await transcriber.stop(); // emits the remaining lines
removeListener();
await transcriber.release(); // or keep the transcriber for the next session
```

## Main API surface

### Transcriber lifecycle

- `createTranscriberFromFiles()`
- `createTranscriberFromAssets()`
- `createTranscriberFromMemory()`
- `releaseTranscriber()`

### Singleton compatibility helpers

- `loadFromFiles()`
- `loadFromAssets()`
- `loadFromMemory()`
- `initialize()`
- `release()`

### Transcription

- `start()` / `stop()`
- `cancel()`
- `createStream()` / `removeStream()`
- `startStream()` / `stopStream()`
- `addAudio()` / `addAudioToStream()`
- `transcribe({ input, sampleRate, signal? })`

`transcribe(...)` accepts decoded mono PCM samples (`number[]` or
`Float32Array`) and a required `sampleRate`.

This package intentionally stays at the transcription-wrapper layer. Decode
files, URIs, and other container formats upstream before calling `transcribe`.
In this monorepo, that responsibility belongs in audio-processing utilities
such as `audio-studio`, not inside `moonshine.rn`.

Offline transcription cancellation rejects the in-flight promise with
`MOONSHINE_TRANSCRIPTION_CANCELLED`, surfaces as an `AbortError`-style
rejection, and emits a terminal `transcriptionCancelled` event instead of
returning a partial success result.

### Intent recognition

- `createIntentRecognizer()`
- `releaseIntentRecognizer()`
- `registerIntent()` / `unregisterIntent()`
- `processUtterance()`
- `clearIntents()`
- `setIntentThreshold()` / `getIntentThreshold()`
- `getIntentCount()`

On Android and iOS, `modelPath` is a directory with `tokenizer.bin` and
`model_q4.ort` (the default) or, with `modelVariant: 'q8'`,
`model_quantized.ort`. Both come from
`https://download.moonshine.ai/model/embeddinggemma-300m/`. Moonshine 0.1 no
longer loads the `.onnx` and `.onnx_data` files, or the `fp32`, `fp16` and
`q4f16` variants.

On web, `modelPath` is the URL of a folder with the `.onnx` files, used as is:
pass `https://download.moonshine.ai/model/embeddinggemma-300m` or your mirror.
Unlike transcriber model paths, a relative path is not resolved against
`modelAssetBasePath`.

```ts
const recognizer = await Moonshine.createIntentRecognizer({
  modelPath, // directory (Android/iOS) or URL (web)
  modelArch: 'gemma-300m',
  modelVariant: 'q4',
});
try {
  await recognizer.registerIntent('turn on the lights');
  const { matched, match } = await recognizer.processUtterance(
    'please switch the lights on'
  );
  console.log(matched, match?.triggerPhrase);
} finally {
  await recognizer.release(); // or keep it while you still need intents
}
```

## Model options

Typed transcriber options include:

- `identifySpeakers`
- `diarizationModelDir` (Android and iOS, required with `identifySpeakers`)
- `speakerIdClusterThreshold` (web only)
- `vadThreshold`
- `vadHopSize`
- `vadWindowDurationMs`
- `vadMaxSegmentDurationMs`
- `vadLookBehindSampleCount`
- `maxTokensPerSecond`
- `logApiCalls`
- `logOrtRuns`
- `logOutputText`
- `saveInputWavPath`
- `wordTimestamps`

`transcriberOptions` is also available as a low-level escape hatch for
upstream native options that are not yet modeled in the typed surface.

## Customization reference

### Common transcriber options

Pass typed options when creating a transcriber:

```ts
const transcriber = await Moonshine.createTranscriberFromFiles({
  modelArch: 'small-streaming',
  modelPath: '/absolute/path/to/model-dir',
  options: {
    wordTimestamps: true,
    vadThreshold: 0.5,
    identifySpeakers: false,
  },
});
```

| Need | Prefer | Notes |
| --- | --- | --- |
| Enable word timings | `options.wordTimestamps` | Requires compatible model assets; see [Word timestamps](#word-timestamps). |
| Tune voice activity detection | `vadThreshold`, `vadHopSize`, `vadWindowDurationMs`, `vadMaxSegmentDurationMs`, `vadLookBehindSampleCount` | Useful when input has long silence, noise, or unusual speech pacing. |
| Debug model calls | `logApiCalls`, `logOrtRuns`, `logOutputText`, `saveInputWavPath` | Development-only; avoid verbose logging in production builds. |
| Experimental speaker hints | `identifySpeakers`, `diarizationModelDir` | Not trusted diarization; see [Speaker metadata](#speaker-metadata). |
| Upstream option not typed yet | `transcriberOptions` | Low-level escape hatch; prefer typed options when available. |

### Native install overrides

| Platform | Variable / setting | Use when |
| --- | --- | --- |
| iOS | `SITEED_MOONSHINE_IOS_XCFRAMEWORK_URL` | Mirror or locally host `Moonshine.xcframework.zip`. |
| iOS | `SITEED_MOONSHINE_IOS_XCFRAMEWORK_SHA256` | Override the package-pinned checksum for a trusted mirror or local artifact. |
| iOS | `SITEED_MOONSHINE_IOS_CACHE_DIR` | Seed or persist the artifact cache in CI. |
| Android | `SITEED_MOONSHINE_ANDROID_MAVEN_COORD` / `siteedMoonshineAndroidMavenCoord` | Use a different Maven coordinate. |
| Android | `SITEED_MOONSHINE_ANDROID_MAVEN_REPO` / `siteedMoonshineAndroidMavenRepo` | Use an internal Maven repository. |
| Android | `SITEED_MOONSHINE_ANDROID_AAR` / `siteedMoonshineAndroidAar` | Use a custom source-built AAR. |
| Android | `SITEED_MOONSHINE_ANDROID_USE_MAVEN` / `siteedMoonshineAndroidUseMaven` | Use the upstream Maven AAR instead of the isolated release artifact. Intended for standalone Moonshine apps. |
| Android | `SITEED_MOONSHINE_ANDROID_ISOLATED_AAR_URL` / `SITEED_MOONSHINE_ANDROID_ISOLATED_AAR_SHA256` | Download the isolated AAR from a mirror, and override its pinned checksum. |

## Platform notes

### Android

The public npm package does not ship the Android AAR so installs stay small.
Gradle downloads a checksum-pinned isolated AAR from the matching GitHub
release. It is built from Moonshine 0.1.6 with a fix for streaming word times
(see [`patches/README`](patches/README)) and gives its bundled ONNX Runtime the
private `libmoonshine_onnxruntime.so` SONAME.

Inside the monorepo, set `SITEED_MOONSHINE_ANDROID_USE_SOURCE=1` to use the repo-local
`prebuilt/android/moonshine-voice-source-release.aar`. You can also set
`SITEED_MOONSHINE_ANDROID_AAR` /
`siteedMoonshineAndroidAar` to point at a custom AAR.

Standalone Moonshine apps can opt into the unmodified upstream Maven AAR with
`SITEED_MOONSHINE_ANDROID_USE_MAVEN=1` or
`siteedMoonshineAndroidUseMaven=true`. That AAR does not have the word-time fix.
If you need `wordTimestamps` with it, add
`{ name: 'use_speculative_decoding', value: false }` to `transcriberOptions`.
Live updates are then much slower.

#### Using Moonshine with Sherpa or another ONNX Runtime package

The default isolated artifact can coexist with Sherpa without `pickFirst`.
Moonshine loads `libmoonshine_onnxruntime.so`; Sherpa keeps
`libonnxruntime.so`. The upstream Maven escape hatch keeps the shared runtime
name and is incompatible with the current Sherpa runtime. See
[Android ONNX Runtime coexistence](https://github.com/deeeed/audiolab/blob/main/docs/ANDROID_ORT_ALIGNMENT.md).

### iOS

The public npm package does not ship the Moonshine xcframework. During
`pod install`, the podspec runs `scripts/ensure-ios-artifacts.sh` to prepare the
xcframework dynamically.

By default, the script downloads
`Moonshine.xcframework.zip` from the package release artifact URL for the
current npm version, using the `@siteed/moonshine.rn@<version>` GitHub release
tag. The archive is about `31 MiB` and expands to about `88 MiB`. The prepared
`prebuilt/ios` directory is about `147 MiB` after the simulator slice is
copied into `prebuilt/ios/current`, so CI and developer machines need network
access the first time each version is prepared.

The published package pins the expected SHA-256 checksum in `package.json` and
the install script verifies it by default. To use an internal mirror or a
locally staged artifact URL, set `SITEED_MOONSHINE_IOS_XCFRAMEWORK_URL`. Mirrors
used for publishing must respond to `HEAD` or to a ranged `GET` request
(`Range: bytes=0-0`) so `validate:ios-release-artifact` can confirm the asset
before npm publish. To override the expected checksum, set
`SITEED_MOONSHINE_IOS_XCFRAMEWORK_SHA256`; this intentionally replaces the
package-pinned checksum and should only be used for trusted mirrors or local
development artifacts.

The iOS installer keeps a custom archive or source build until a release changes
its Moonshine build (`moonshineBuild` in `package.json`). To go back to the release archive, delete
`prebuilt/ios/Moonshine.xcframework` in this package and run `pod install`.

Downloaded archives are cached outside `node_modules` so reinstalling packages
does not force another network fetch. On macOS the default cache is
`~/Library/Caches/@siteed/moonshine.rn/ios/<version>-<sha>/`; override it with
`SITEED_MOONSHINE_IOS_CACHE_DIR`. When no checksum is pinned, the cache key uses
the artifact URL hash instead, so changing a mirror URL creates a separate cache
entry. Offline or sandboxed CI must either seed that cache or point
`SITEED_MOONSHINE_IOS_XCFRAMEWORK_URL` at an accessible mirror. On non-macOS
machines the fallback cache root is `$XDG_CACHE_HOME` or `$HOME/.cache`; if
neither is available, set `SITEED_MOONSHINE_IOS_CACHE_DIR`.

Normal CocoaPods output may only show `Installing Moonshine <version>` while
`prepare_command` runs; use verbose CocoaPods output or run
`bash node_modules/@siteed/moonshine.rn/scripts/ensure-ios-artifacts.sh`
directly if you need to see curl progress.

Before publishing a new npm version, upload the matching GitHub release asset
first. `npm publish` is gated by `validate:ios-release-artifact` so a missing
asset fails fast instead of shipping a package whose first `pod install` would
404. This publish-time check intentionally requires network access.

The released xcframework exports only the Moonshine C API, so its embedded
ONNX Runtime cannot shadow Sherpa's in the same app. It has the same word-time
fix as Android. Build it with `build-moonshine-ios.sh`, then
`scripts/build-isolated-ios-xcframework.sh`; see
[iOS ONNX Runtime coexistence](https://github.com/deeeed/audiolab/blob/main/docs/IOS_ORT_ALIGNMENT.md).

After upgrading the package, rebuild the native iOS app so the JS layer and
native bridge stay in sync.

### Web

The web backend is package-owned and does not depend on the published
`@moonshine-ai/moonshine-js` runtime bundle. It needs no setup: the first
transcriber loads `onnxruntime-web` from jsDelivr and the model from
`https://download.moonshine.ai/model/`. The browser keeps the model files, so a
second visit does not download them again.

```ts
import Moonshine from '@siteed/moonshine.rn';

const transcriber = await Moonshine.createTranscriberFromFiles({
  modelArch: 'tiny',
  modelPath: 'model/tiny',
});
const { text } = await transcriber.transcribe({
  input: samples, // mono Float32Array at 16 kHz
  sampleRate: 16000,
});
await transcriber.release();
```

Models run in a Web Worker, so the page stays responsive. If the worker cannot
start, for example because a Content Security Policy blocks `blob:` workers,
they run on the main thread and a console warning gives the reason. To allow
the worker, add `worker-src blob:` to the policy.

`transcribe()` takes a `signal` to cancel and `progress: { intervalMs }` to
send `transcriptionProgress` events to the transcriber's listeners.

Configure Moonshine if you want to self-host model or wasm assets:

```ts
import Moonshine, { configureMoonshineWeb } from '@siteed/moonshine.rn';

configureMoonshineWeb({
  // Defaults to https://download.moonshine.ai/model/
  modelAssetBasePath: 'https://cdn.example.com/moonshine/',
  // A copy of the onnxruntime-web `dist` folder. Defaults to jsDelivr.
  onnxRuntimeWasmBasePath: 'https://cdn.example.com/onnxruntime-web/',
});

const transcriber = await Moonshine.createTranscriberFromFiles({
  // Web currently normalizes streaming/native names to tiny/base web tiers.
  modelArch: 'base',
  // Relative to modelAssetBasePath; an absolute URL also works.
  modelPath: 'model/base',
  options: {
    wordTimestamps: true,
  },
});
```

For per-transcriber web assets, pass typed load-config overrides instead of
changing global config:

```ts
const transcriber = await Moonshine.createTranscriberFromFiles({
  modelArch: 'base',
  modelPath: 'model/base',
  webEncoderUrl: 'https://cdn.example.com/moonshine/model/base/quantized/encoder_model_quantized.onnx',
  webDecoderUrl: 'https://cdn.example.com/moonshine/model/base/quantized/decoder_model_merged_quantized.onnx',
  webProgressModelBasePath: 'https://cdn.example.com/moonshine/model/tiny',
});
```

The public npm package does not include web model binaries. By default, web
models are fetched from `https://download.moonshine.ai/model/`; production apps
can self-host or mirror those assets and point `configureMoonshineWeb()` at the
mirror. Web currently supports the `tiny` and `base` model tiers; streaming
model names are mapped to those tiers for web execution.

## Word timestamps

Word timestamps depend on model assets, not just API flags.

- Native streaming/offline word timestamps require the attention-capable decoder
  assets to be present alongside the model bundle.
- On web, word timestamps require an attention-capable decoder path.

## Speaker metadata

Speaker-turn / speaker-clustering hints are available, but they should be
considered **experimental**. They are useful for tentative turn segmentation,
not trusted diarization or speaker identity.

On Android and iOS, `identifySpeakers` needs two models that are not bundled
with the library. Download `segmentation.ort` and `embedding.ort` (about 8 MB
together) from `https://download.moonshine.ai/model/diarization-community1/`
and pass their directory as `diarizationModelDir`. Without them, creating the
transcriber fails. Pass a plain absolute path: on Android, a `file://` URI
fails with `identifySpeakers needs segmentation.ort in diarizationModelDir`.

Each line reports the speaker who talks longest in it. Moonshine can revise
that speaker after the line is complete. When it does, the line has
`haveSpeakersChanged: true` and arrives in another `lineUpdated` event.

Moonshine 0.1 removed the clustering threshold, so `speakerIdClusterThreshold`
only works on web. Android and iOS reject it with an error.

## Advanced / repo-local workflows

These are mainly for development inside this monorepo:

```bash
bash packages/moonshine.rn/setup.sh
bash packages/moonshine.rn/build-moonshine-android.sh
bash packages/moonshine.rn/build-moonshine-ios.sh
bash packages/moonshine.rn/build-moonshine-web.sh
```

Useful package-local checks:

```bash
yarn release:beta:preflight
yarn validate:ios-release-artifact
yarn validate:offline:contract <model-id> [device-filter]
```

`release:beta:preflight` validates local type/tests/tarball/native contracts.
`validate:ios-release-artifact` is intentionally separate because it is a
networked publish gate: it checks reachability and downloads the full iOS
release archive, about `31 MiB` for the current native artifact line, to verify the pinned
SHA-256 before npm publish.

## Known limitations

- `MicTranscriber` is not wrapped directly; apps are expected to own microphone
  capture and audio routing.
- Android apps that combine Moonshine with Sherpa or another ONNX Runtime
  provider must verify ONNX Runtime symbol compatibility; see
  [Android ONNX Runtime coexistence](https://github.com/deeeed/audiolab/blob/main/docs/ANDROID_ORT_ALIGNMENT.md). On
  iOS, the monorepo's `yarn ios:ort:check` verifies the same; see
  [iOS ONNX Runtime coexistence](https://github.com/deeeed/audiolab/blob/main/docs/IOS_ORT_ALIGNMENT.md).
