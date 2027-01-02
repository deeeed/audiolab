# `@siteed/tinyasr.rn`

[![Version](https://img.shields.io/npm/v/@siteed/tinyasr.rn.svg)](https://www.npmjs.com/package/@siteed/tinyasr.rn)
[![License](https://img.shields.io/npm/l/@siteed/tinyasr.rn.svg)](https://www.npmjs.com/package/@siteed/tinyasr.rn)

On-device speech recognition for React Native with [TinyASR](https://github.com/dkaraush/tinyasr), on iOS, Android and web.

- Live transcription with partial and final text, word timestamps and end-of-turn detection
- Punctuated transcripts of files and samples, with paragraphs, progress and cancellation
- Spoken language identification
- One API on all platforms, one C++ core on iOS and Android, WebAssembly in a worker on web
- No ONNX Runtime, so it can't conflict with another copy of it in your app

## Install

```bash
yarn add @siteed/tinyasr.rn
```

| Platform | Needs | Native code |
| --- | --- | --- |
| iOS | iOS 16.4, the New Architecture, a device or an Apple Silicon simulator | `pod install` downloads a checksum-pinned xcframework |
| Android | API 24, the New Architecture; `arm64-v8a`, `armeabi-v7a` or `x86_64` | Gradle downloads a checksum-pinned AAR |
| Web | WebAssembly SIMD and workers | Loads `tinyasr.wasm` (about 1 MB) from jsDelivr, or [from your server](#web) |

Expo apps need a development or release build. Expo Go does not include the native code. The package needs no config plugin.

## Get the models

The package contains no models. `selectTinyAsrModelPack` gives the recommended recognizer for a language or locale, and the language code to use with it. Each recognizer also needs Silero VAD.

```ts
import {
  selectTinyAsrModelPack,
  TINYASR_LANGUAGE_DETECTOR_FILE, // optional: language identification
  TINYASR_PARAGRAPH_FILE, // optional: paragraphs
  TINYASR_VAD_FILE,
} from '@siteed/tinyasr.rn';

const selection = selectTinyAsrModelPack('en-GB');
if (!selection) throw new Error('TinyASR does not know this language');
const { pack, language } = selection;
console.log(language, pack.url, pack.packedBytes, pack.sha256);
```

| You ask for | Pack | `language` |
| --- | --- | --- |
| `en` | `en` | `en-US` |
| `en-GB` | `en` | `en-GB` |
| `en-NZ`, a variant it doesn't know | `en` | `en-US`, the default variant |
| `ru` | `en-ru-uk` | `ru` |
| `zh-Hant-TW` | `zh` | `zh-Hant` |

`TINYASR_MODEL_PACKS` lists all official recognizers, and `findTinyAsrModelPacks('en')` the ones for a language, with the recommended one first.

On iOS and Android, download the files, for example with `expo-file-system`, and pass their paths. The engine writes the unpacked model beside a `.gz` file the first time and uses it from then on. On web, pass the URL, or the bytes if you cache them yourself.

### Over-the-air updates

Each pack has a `minEngineVersion`. If your app gets JavaScript updates, for example with `expo-updates`, the JavaScript can be newer than the native library in the installed app. Select with the version of that library, so you never download a model it can't load:

```ts
const { engineVersion } = await TinyAsr.getEngineInfo();
const selection = selectTinyAsrModelPack('en', { engineVersion });
```

## Transcribe a file

```ts
import TinyAsr from '@siteed/tinyasr.rn';

const model = await TinyAsr.loadModel({
  model: `${directory}/${pack.fileName}`,
  vad: `${directory}/${TINYASR_VAD_FILE.fileName}`,
  paragraphModel: `${directory}/${TINYASR_PARAGRAPH_FILE.fileName}`,
});

const controller = new AbortController();
const result = await model.transcribeFile(wavPath, {
  language, // from selectTinyAsrModelPack
  onProgress: ({ progress }) => console.log(progress),
  signal: controller.signal,
});
console.log(result.text, result.words, result.realTimeFactor);

await model.unload();
```

iOS and Android read 16 kHz WAV files. Web decodes any format the browser knows. `transcribeSamples` takes audio you already have in memory. For more than about a minute of audio on a phone, use a file: samples are copied through JavaScript, which blocks it for about 0.2 seconds per minute.

You choose the language; TinyASR doesn't guess it. `model.languages` has the codes, and a plain code such as `en` means the first variant. `context` makes names and rare words more likely:

```ts
await model.transcribeFile(wavPath, {
  language,
  context: { title: 'Call with Siteed about AudioLab' },
});
```

## Transcribe live audio

Feed mono 16 kHz audio as `Float32Array`, `Int16Array` or base64 PCM:

```ts
const session = await model.createSession(language);

session.addListener((event) => {
  switch (event.type) {
    case 'partial': // can still change; replaces the previous partial
    case 'commit': // final words
      render(session.getTranscript().text);
      break;
    case 'pause':
      if (event.isEndOfTurn) answer();
      break;
  }
});

await session.feedPcm({ base64, format: 'pcm_s16le' });

const transcript = await session.finish();
```

`finish()` makes the last words final and frees the session. `release()` frees it without a result. Several sessions can share one model.

`isEndOfTurn` means an `endOfTurnProbability` above 0.5. The `en` pack gives lower values than the others, so for a voice assistant also answer after a longer silence, or [use another pack](#speed).

With a paragraph model, `finish()` also sends a `replace` event with the whole transcript in paragraphs.

## Identify the language

```ts
const detector = await TinyAsr.loadLanguageDetector({
  model: `${directory}/${TINYASR_LANGUAGE_DETECTOR_FILE.fileName}`,
  vad: `${directory}/${TINYASR_VAD_FILE.fileName}`,
});
const { language, probability } = await detector.detectFile(wavPath, ['en-GB', 'ru']);
```

Pass the languages the user is likely to speak, with one code for each. Fewer candidates give fewer mistakes. Then load the pack that `selectTinyAsrModelPack(language)` gives. `language` is `null` when there is no speech.

## Speed

| Option | Effect |
| --- | --- |
| `threads` in `loadModel` | Defaults to the number of fast cores, at most 4. Native only. |
| `beam` | Beam width of the accurate passes. 4 by default; 1 is the fastest. |
| `lowCpu` in `createSession` | Fewer re-decodes of the live text, for slow devices. |

The `en` pack makes fewer errors but is slower. Measured on a Mac with version 0.2.0:

| | `en` | `en-ru-uk` |
| --- | --- | --- |
| Word errors, 200 LibriSpeech test-clean clips, file | 4.15% | 4.96% |
| CPU time per second of live audio, native, 2 threads | 0.54 s | 0.28 s |
| Live, WebAssembly, one thread, busy machine | 0.9x real time, 1.4x with `lowCpu` | 2.1x, 3.2x with `lowCpu` |
| End of turn found after 36 separate sentences | 20 | 34 |

For live text on web or on slow phones, or to answer at the end of a turn, try `en-ru-uk` too: `findTinyAsrModelPacks('en').find((pack) => pack.id === 'en-ru-uk')`, with the language `en`.

A live session decodes the open sentence again and again, so it needs much more CPU than a file, and up to about 450 MB of memory on the desktop. Use `transcribeFile` when you don't need live text.

Measured with version 0.1.0 and the `en-ru-uk` pack:

| 66 s of English speech, release build | File | Live, fed as fast as possible |
| --- | --- | --- |
| iPhone 12 | 77x real time | 3.3x |
| Pixel 6a | 53x | 2.4x |
| Chrome, Apple M5 Pro, one thread | 40x | 2.5x |

[The benchmark](https://github.com/deeeed/audiolab/tree/main/benchmarks/audio-bench) has runners for TinyASR, Whisper and Moonshine.

## Web

The engine runs in a worker, so it never blocks the page. It uses relaxed SIMD where the browser has it, and one thread. To serve the WASM files yourself, copy `prebuilt/web/*.wasm` from this package and call this before loading a model:

```ts
import { configureTinyAsrWeb } from '@siteed/tinyasr.rn';

configureTinyAsrWeb({ wasmBasePath: '/tinyasr/' });
```

A Content Security Policy must allow `worker-src blob:` and `script-src 'wasm-unsafe-eval'`.

## Errors

Every call rejects with a `TinyAsrError`. Its `code` is one of `TinyAsrErrorCode`, such as `CANCELLED`, `MODEL_NOT_FOUND` or `UNSUPPORTED_AUDIO`.

## Mirrors and offline builds

| Variable | Use |
| --- | --- |
| `SITEED_TINYASR_IOS_XCFRAMEWORK_URL`, `SITEED_TINYASR_ANDROID_AAR_URL` | Download from somewhere else |
| `SITEED_TINYASR_IOS_XCFRAMEWORK_SHA256`, `SITEED_TINYASR_ANDROID_AAR_SHA256` | Expect another checksum, for your own build |
| `SITEED_TINYASR_IOS_CACHE_DIR`, `SITEED_TINYASR_ANDROID_CACHE_DIR` | Keep the downloads elsewhere |

## Build the engine

You need Rust 1.85 or later, and Xcode or Android NDK 27.

```bash
./setup.sh                                     # check out the pinned TinyASR sources
./build-tinyasr-ios.sh
./build-tinyasr-android.sh
./build-tinyasr-web.sh
./scripts/test-native-core.sh <model directory> # run the C++ core on real speech
```

Local builds stay in place until `tinyasrBuild` in `package.json` changes. For a release, copy the printed SHA-256 values to `tinyasrArtifacts`, attach the two archives to the GitHub release `@siteed/tinyasr.rn@<version>`, and run `yarn validate:native-release --require-artifacts`.

## License

MIT for this package. TinyASR and its models are Apache-2.0. See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
