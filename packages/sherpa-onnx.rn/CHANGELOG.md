# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Fixed

- ONNX inference on Android: a C++ exception of any type rejects the promise. Before, one that is not a `std::exception` ended the app. A failed JNI call raises its Java exception; before, it crashed in native code.
- ONNX inference on Android: `createSession()` returns an error for a model with an input or output that is not a tensor, such as a sequence or map. Before, the app crashed.
- ONNX inference on Android: a failed `createSession()` or `run()` no longer leaks ONNX Runtime names, type and shape info.

## [3.1.3] - 2026-12-31

From [#590](https://github.com/deeeed/audiolab/pull/590).

### Fixed

- ASR on iOS and Android: `modelType: 'nemo_transducer'` loads the encoder, decoder and joiner of a NeMo transducer such as Parakeet TDT, as on web. Before, it looked for a single CTC model file, so these models only worked as `'zipformer2'`. For a CTC model, use `'nemo_ctc'`.
- ASR on iOS: a model file that is missing or damaged returns an error. Before, the app crashed.
- ASR: `decodingMethod: 'beam_search'` works with transducer models and returns an error with others. Before, the engine ended the app.
- ASR: a Whisper language that does not exist returns an error, and `'en-US'` counts as `'en'`. Before, the engine ended the app. `cohere_transcribe` returns an error without a language it supports; before, it returned no text.
- ASR on iOS: `canary`, `telespeech_ctc`, `dolphin`, `wenet_ctc`, `zipformer2_ctc` and `tdnn` models load. On Android: `dolphin`, `wenet_ctc` and `zipformer2_ctc`. On web: `telespeech_ctc`, `wenet_ctc` and `zipformer2_ctc`, which used the wrong settings.
- ASR on iOS and web: Whisper transcribes audio longer than 30 seconds in windows of 29 seconds, as on Android. Before, the rest was dropped.
- ASR on iOS: Whisper without a `language` detects it, as on Android and web. Before, it assumed English.
- ASR on web: a `transducer`, `zipformer` or `zipformer2` model without `streaming` is loaded for offline recognition, as documented and as on iOS and Android. Set `streaming: true` for a streaming model.
- ASR on Android: a new model replaces an earlier streaming model. Before, the old one stayed active. Transcribing a file no longer ends a live stream, and results have `durationMs`.
- ASR: a change of sample rate in a live stream that the engine cannot follow returns an error. Before, the engine ended the app.
- File URIs: `file:/x`, `file://localhost/x` and percent-encoded characters such as `%20` work for models, audio and archives.
- Audio tagging on Android: `processAndCompute()` with samples returns the events. Before, it returned none, and a second call crashed the app.
- Audio tagging: a file that cannot be read and empty audio return an error, `release()` on Android reports `released`, Android results have `durationMs`, and `topK` works for a single call. It cannot exceed the `topK` from `initialize()`.
- Archives on iOS: `extractTarBz2()` returns an error for an archive that is cut off or damaged, or a file that cannot be written. Before, it could hang or report success. On Android, this fixes an archive that ends inside a file header.
- VAD, keyword spotting and audio tagging on Android: a model file that is empty or cut off returns an error that names it. Before, the app crashed.
- Keyword spotting: a keyword with a token that is not in the tokens file returns an error that names the line and the token, and so does a score or threshold that is not a number or does not fit in 32 bits. Before, the engine ended the app.
- Keyword spotting and speaker ID: a change of sample rate that the engine cannot follow returns an error. Before, the engine ended the app.
- VAD: audio that is not 16000 Hz returns an error. Before, it was read as 16000 Hz, so speech was missed and times were wrong. Resample first if your app passes another rate.
- VAD: a `windowSize` other than 512, 1024 or 1536 returns an error. Silero v5 only works with 512.
- Diarization on iOS: a WAV file at another rate than the model's is resampled. Before, its times and speakers were wrong.
- Speaker ID: an embedding with the wrong number of values returns an error. Before, `identifySpeaker()` and `verifySpeaker()` crashed the app on Android, and the engine read past its end on iOS and web.
- Speaker ID on iOS: `sampleRate` now reaches the engine.
- TTS: `noiseScale`, `noiseScaleW` and `lengthScale` in `initialize()` now work on Android and web, so an app that already sets them will sound different.
- TTS on iOS and web: `noiseScale: 0` and `noiseScaleW: 0` turn the noise off, as on Android. Before, the engine used its defaults.
- TTS: `lengthScale` in `generateSpeech()` now changes the speed. `noiseScale` and `noiseScaleW` only work in `initialize()`.
- TTS: Kokoro uses `lang` on iOS, and a voices file that is empty or ends inside a number returns an error for Kokoro and Kitten.
- TTS and denoising: a file that cannot be saved returns an error. Before, the result had a path to a missing file.
- Speaker ID, audio tagging and diarization on Android: a second init frees the old engine first.
- Web: a second init loads the new keywords and frees the old engine. Before, the first keywords stayed active.
- Web: a model file that did not load is named in the error for audio tagging, language ID, punctuation and diarization.
- Web: WAV files with extra data after the audio no longer end in noise, a failed download names its URL and status, and playback frees its audio context and can always be stopped.
- Web: VAD segments have `start` and `duration`, speaker ID counts the samples of each call and keeps short audio, TTS without audio returns an error, and punctuation uses the file names in its config.

## [3.1.2] - 2026-12-30

### Fixed

- TTS: a rule file in `ruleFstsFile` or `ruleFarsFile` that is cut off or damaged returns an error that names it. Before, the engine ended the app.
- TTS: `maxNumSentences` and `silenceScale` now reach the engine on iOS, Android and web. Before, they were ignored, so an app that already sets them will sound different. A value the engine cannot use returns an error.
- TTS on web: `ruleFstsFile` and `ruleFarsFile` now work, with the same check for damaged files. Before, they were ignored.

## [3.1.1] - 2026-12-30

### Fixed

- Kitten TTS: text or `phonemeCodepoints` over the model's limit of 512 tokens (about 450 characters) no longer crashes the app on iOS and Android. It is spoken in parts and returned as one WAV file. A single word over the limit returns an error.
- Keyword spotting: a keyword is no longer lost when one `acceptWaveform()` call holds more audio after it. ([#577](https://github.com/deeeed/audiolab/issues/577))
- TTS: `ruleFstsFile` and `ruleFarsFile` now reach the engine on iOS and Android, so Kokoro can read Chinese numbers and dates. A named file that is missing or is not a rule file returns an error. ([#576](https://github.com/deeeed/audiolab/issues/576))

### Changed

- Android: Kitten with `playAudio: true` generates the speech once instead of twice.
- Kitten writes each part to the WAV file as it is generated, so long narration does not stay in memory.
- iOS, with Kitten: `fileNamePrefix` can name a folder, as on Android. A WAV file that cannot be written returns an error; before, the call returned `success: true`.
- iOS: `stopSpeech()` and `release()` cancel running and queued Kitten speech, as on Android. The generation returns an error; before, it ran to the end first.

## [3.1.0] - 2026-12-28

### Added

- Kitten TTS on iOS and Android, through `KittenTtsModelConfig`. It needs `lexicon-en-us.txt` next to the model; see the README.
- Pocket TTS on iOS and Android, through `PocketTtsModelConfig`. It copies the voice in `referenceAudioFile`, a WAV path passed to `generateSpeech()`. `numSteps` and `extra` tune the generation. A missing or unreadable recording returns an error, and so does a `numSteps` that is not a whole number of at least 1.
- `generateSpeech()` returns `error` when it fails. Before, it returned only `success: false`.

### Changed

- `TTS.initialize()` accepts `AnyTtsModelConfig`. `TtsModelConfig` and `TtsModelType` are unchanged.
- A missing TTS file is named in the error on iOS and Android. A missing lexicon on Android stays a warning for VITS, Matcha and Kokoro.
- iOS finds the model in any immediate subdirectory of `modelDir`, as Android does. Before, it looked only when there was exactly one.

## [3.0.0] - 2026-12-24

### Breaking

- Web: an app that serves the WASM files itself must call `configureSherpaOnnx({ wasmBasePath: '/wasm/' })`. The package no longer looks for a `/wasm/` folder on its own; without this call it loads from jsDelivr.
- Web: self-hosted apps must replace every file in that folder with the ones from this version, including `sherpa-worker.js` and the new `sherpa-onnx-wasm-threaded.{js,wasm}`. Files from 2.0.2 do not work with this version.
- Diarization without `threshold` or `numClusters` can return a different number of speakers. See "Speaker counts change" below.

### Changed

- Update vendored sherpa-onnx to v2.0.4 (ONNX Runtime stays 1.28.2). Speaker diarization now clusters only embeddings with enough clean speech and skips a speaker with too few samples instead of exiting, so results can differ from 2.0.2. The Kotlin, Swift and web configs carry the new w2v-BERT CTC and Vosk (`kaldi`) model fields that the v2.0.4 native code reads. iOS links one new static library, `libsherpa-onnx-fstngram.a`.
- **Speaker counts change:** diarization with neither `threshold` nor `numClusters` now picks the clustering threshold from the audio length, from 0.70 up to 5 minutes to 0.98 above 15 minutes. It was always 0.5, which found far too many speakers in long recordings. This applies to the English VoxCeleb CAM++ speaker model on web, iOS and Android; other models keep 0.5. Pass `threshold: 0.5` for the old threshold; the clustering change in sherpa-onnx 2.0.4 can still move the result a little. Calls that give a speaker count are unaffected.
- Web: live speech recognition now runs in the Web Worker too, not only files.

### Added

- Web: `Diarization.processFile`, `Diarization.processFileWindow` and `ASR.recognizeFromFile` accept `{ signal, onProgress }` to cancel and follow a run. Speech recognition reports how far it is only with streaming models.
- Web: `embeddingModelFile` can be an `http(s)` URL.
- Web: diarization uses up to 4 threads on cross-origin isolated pages, which makes it about 2.5 times as fast with the same result. Other pages use one thread as before. Self-hosted apps need `sherpa-onnx-wasm-threaded.{js,wasm}` next to the other WASM files.

### Fixed

- Web: diarization, speech recognition and denoising no longer freeze the page when `wasmBasePath` is relative, such as `/wasm/`. The worker could not resolve that path, and the work silently moved to the main thread.
- Web: the WASM files come from jsDelivr unless `wasmBasePath` is set, as the README says. An exported Expo app used to look for its own `/wasm/` folder instead, and failed without one. Apps that serve that folder themselves must call `configureSherpaOnnx({ wasmBasePath })`.
- Web: a run no longer fails after 120 seconds.
- Web: diarization resamples audio that is not 16 kHz. It used to read a 48 kHz file as slow 16 kHz audio and cut windows in the wrong place.
- A speaker count given at `init` is used by every call that does not pass its own. A call with `numClusters: -1` now always detects the count; it used to do so only together with a `threshold` other than 0.5.
- Web: releasing a feature while it loads stops the load instead of leaving its worker running.
- Web: if the worker cannot start, a console warning now says why.
- Web: releasing a feature removes its model files from memory.
- A `threshold` passed to `Diarization` is always used as given. On web, 0.5 was treated as "not set".
- Web: speech recognition works again when the WASM runtime starts slowly. `sherpa-onnx-combined.js` loaded the feature scripts twice, and the second pass removed `SherpaOnnx.ASR`.
- `build-sherpa-wasm.sh` copies the web build into the demo app again and no longer fails on the stock macOS bash after a good build.
- Web: creating an offline or online recognizer with a config that Sherpa rejects now throws an error instead of returning a recognizer without a handle.

## [2.0.2] - 2026-11-27

### Changed

- Update vendored sherpa-onnx to v2.0.2 (ONNX Runtime stays 1.28.2). The Kotlin API picks up the new `qnnConfig` fields on the Whisper, Moonshine and NeMo CTC configs and `QnnConfig.htpPerfMode`, which the v2.0.2 JNI reads. iOS links the two new static libraries, `libkaldi-hmm-gmm-core.a` and `libkaldi-native-io-core.a`.

### Fixed

- Apply `kotlin-android` only when Gradle has no `kotlin` extension, and set JVM 17 on the Kotlin compile tasks (#533).
- Web `initTts` fails with `Failed to load TTS model files: <url>` when `model.onnx`, `tokens.txt` or a configured `lexiconFile` cannot be fetched, including when none of them loads, and removes the files that did load along with their directory. Before, a missing lexicon aborted engine creation with `RuntimeError: memory access out of bounds`, a missing model or tokens file gave `Missing required files for VITS model configuration` without naming it, and a total download failure gave a bare `Failed to load TTS model files`.
- Web `initTts` rejects non-VITS models with `Web TTS supports VITS models only, not <type>`. The WASM glue builds no engine config for matcha or kokoro, so those crashed during engine creation.
- Web `FileSystem.removePath` removes directories. `isDirectory` read an `isDir` flag that Emscripten `stat` results do not have, so every directory was treated as a file and could not be removed.
- The web loader no longer logs `Module loading timeout reached` 30 s after the modules loaded. It now clears its backup timer once loading settles, and a load that really times out warns once instead of twice.

## [2.0.1] - 2026-11-07

### Migration

- iOS apps that also link `@siteed/moonshine.rn` must use `@siteed/moonshine.rn >= 0.4.2`. Its isolated xcframework keeps Moonshine's ONNX Runtime symbols private so Sherpa can use ONNX Runtime 1.28.2. Moonshine 0.4.1 exports conflicting `Ort*` symbols and crashes Sherpa on model load. In an Audiolab checkout, run `yarn ios:ort:check` to check the native artifacts before building the app.

### Changed

- Document the stable Moonshine version required for iOS coexistence. The vendored sherpa-onnx version remains 2.0.1 with ONNX Runtime 1.28.2; this patch adds no Sherpa runtime changes.

## [2.0.0] - 2026-11-02

### Migration

This major release uses vendored sherpa-onnx v2.0.1 and ONNX Runtime 1.28.2 on iOS, Android, and web.

- TTS no longer includes espeak-ng or piper-phonemize, and `dataDir` is ignored. VITS/Piper, Kokoro, and Matcha models need `lexiconFile` or `phonemeCodepoints`.
- iOS apps that also link `@siteed/moonshine.rn` need its isolated xcframework, available in moonshine.rn 0.4.2-beta.0 or later.

### Changed

- Update Expo SDK 58 development compatibility.
- **Breaking:** vendored sherpa-onnx goes from v1.13.0 to v2.0.1, with ONNX Runtime 1.28.2 on iOS, Android, and web. Prebuilt binaries come from the `sherpa-onnx-prebuilt-v2.0.1` release asset; the iOS archives drop `libespeak-ng.a`, `libpiper_phonemize.a`, and `libucd.a` and add `libutf8proc.a`.
- **Breaking (TTS):** upstream removed espeak-ng and piper-phonemize. `dataDir` is ignored. VITS/Piper, Kokoro, and Matcha models need `lexiconFile` (for English, upstream `tts-models/lexicon-en-us.txt`) or `phonemeCodepoints`; without either, generation returns no audio and now fails with an error that says so. Words missing from the lexicon are skipped. Non-English Piper voices need external phonemization passed as `phonemeCodepoints`.
- The ONNX Runtime override patches and the wasm `std::filesystem` shim are gone: upstream v2.0.1 covers both. The wasm build uses emsdk 4.0.23.
- iOS apps that also link `@siteed/moonshine.rn` need its isolated xcframework, first in moonshine.rn 0.4.2-beta.0. The 0.4.1 asset exports ONNX Runtime 1.23 symbols that shadow this package's 1.28.2, and every model load crashes. Run `yarn ios:ort:check`.

### Added

- `phonemeCodepoints` on `generateTts` and `TtsOptions` (iOS, Android, web), one array of Unicode code points per sentence.
- Kokoro accepts a comma-separated `lexiconFile` list on iOS and Android, and Android now passes the Kokoro lexicon to native code.

### Fixed

- Fix missing iOS `utf8proc` link flags in reused checkouts. Pod installation refreshes every required `prebuilt/ios/current` link, rejects missing libraries, and declares link flags independently of existing files. Fixes deeeed/audiolab#513.
- iOS `initTts` dropped `ttsModelType`, `lexiconFile`, `voicesFile`, and `vocoderFile` because the TurboModule spec declared different key names. Kokoro and Matcha models initialized as VITS, and no lexicon reached native code.
- Web TTS now allocates and zeroes the Supertonic block of the model config the C API reads; it previously read past the end of the allocation.
- Web wasm glue matches the v2.0.1 C structs: 64-bit VAD segment start, offline CTC FST decoder config, pyannote `window_shift_ratio`, fast-clustering `compute_confidence`, diarization segment `confidence`, and the denoiser DPDFNet/VoxLock fields.
- Web VAD init threw `TypeError: Cannot read properties of undefined (reading 'fill')`: the glue zeroed its config through `Module.HEAP8`, which the wasm runtime does not export. It now uses `HEAPU8`. Published 1.3.1 had the same failure.
- Remove the obsolete Android ONNX Runtime `pickFirst` rule. Moonshine now isolates its runtime under a private SONAME, so selecting an arbitrary shared library is unnecessary and unsafe.
- Android TTS no longer aborts the process on `initTts`. The bundled Kotlin `OfflineTtsModelConfig` was missing the `zipvoice` and `supertonic` sub-configs that the prebuilt JNI library reads, so every model failed with `NoSuchFieldError: no field "zipvoice"`. Affected all TTS model types, not just those two.
- Android TTS playback no longer starts before the first generated samples are written. The `AudioTrack` is created stopped, prefilled with roughly 200 ms of PCM, then started, removing the audible jitter and underrun warnings at the start of an utterance.
- Android `AudioTrack` instances whose `build()` succeeded but whose initialization failed are now released instead of leaked, which previously leaked once per reinitialization retry.
- Android `stopTts` now interrupts generation in progress instead of becoming a no-op until the utterance finishes.
- Android `WaveReader` JNI declarations now match the prebuilt library's `WaveData` return type, avoiding a latent `ClassCastException` at the bridge boundary.

## [1.3.2-beta.2] - 2026-11-02

### Fixed

- Fix missing iOS `utf8proc` link flags in reused checkouts. Pod installation refreshes every required `prebuilt/ios/current` link, rejects missing libraries, and declares link flags independently of existing files. Fixes deeeed/audiolab#513.

## [1.3.2-beta.1] - 2026-11-01

### Changed

- Update Expo SDK 58 development compatibility.
- **Breaking:** vendored sherpa-onnx goes from v1.13.0 to v2.0.1, with ONNX Runtime 1.28.2 on iOS, Android, and web. The next release of this package must be a major version. Prebuilt binaries come from the `sherpa-onnx-prebuilt-v2.0.1` release asset; the iOS archives drop `libespeak-ng.a`, `libpiper_phonemize.a`, and `libucd.a` and add `libutf8proc.a`.
- **Breaking (TTS):** upstream removed espeak-ng and piper-phonemize. `dataDir` is ignored. VITS/Piper, Kokoro, and Matcha models need `lexiconFile` (for English, upstream `tts-models/lexicon-en-us.txt`) or `phonemeCodepoints`; without either, generation returns no audio and now fails with an error that says so. Words missing from the lexicon are skipped. Non-English Piper voices need external phonemization passed as `phonemeCodepoints`.
- The ONNX Runtime override patches and the wasm `std::filesystem` shim are gone: upstream v2.0.1 covers both. The wasm build uses emsdk 4.0.23.
- iOS apps that also link `@siteed/moonshine.rn` need its isolated xcframework, first in moonshine.rn 0.4.2-beta.0. The 0.4.1 asset exports ONNX Runtime 1.23 symbols that shadow this package's 1.28.2, and every model load crashes. Run `yarn ios:ort:check`.

### Added

- `phonemeCodepoints` on `generateTts` and `TtsOptions` (iOS, Android, web), one array of Unicode code points per sentence.
- Kokoro accepts a comma-separated `lexiconFile` list on iOS and Android, and Android now passes the Kokoro lexicon to native code.

### Fixed

- iOS `initTts` dropped `ttsModelType`, `lexiconFile`, `voicesFile`, and `vocoderFile` because the TurboModule spec declared different key names. Kokoro and Matcha models initialized as VITS, and no lexicon reached native code.
- Web TTS now allocates and zeroes the Supertonic block of the model config the C API reads; it previously read past the end of the allocation.
- Web wasm glue matches the v2.0.1 C structs: 64-bit VAD segment start, offline CTC FST decoder config, pyannote `window_shift_ratio`, fast-clustering `compute_confidence`, diarization segment `confidence`, and the denoiser DPDFNet/VoxLock fields.
- Web VAD init threw `TypeError: Cannot read properties of undefined (reading 'fill')`: the glue zeroed its config through `Module.HEAP8`, which the wasm runtime does not export. It now uses `HEAPU8`. Published 1.3.1 had the same failure.
- Remove the obsolete Android ONNX Runtime `pickFirst` rule. Moonshine now isolates its runtime under a private SONAME, so selecting an arbitrary shared library is unnecessary and unsafe.

## [1.3.2-beta.0] - 2026-08-24

### Fixed

- Android TTS no longer aborts the process on `initTts`. The bundled Kotlin `OfflineTtsModelConfig` was missing the `zipvoice` and `supertonic` sub-configs that the prebuilt JNI library reads, so every model failed with `NoSuchFieldError: no field "zipvoice"`. Affected all TTS model types, not just those two.
- Android TTS playback no longer starts before the first generated samples are written. The `AudioTrack` is created stopped, prefilled with roughly 200 ms of PCM, then started, removing the audible jitter and underrun warnings at the start of an utterance.
- Android `AudioTrack` instances whose `build()` succeeded but whose initialization failed are now released instead of leaked, which previously leaked once per reinitialization retry.
- Android `stopTts` now interrupts generation in progress instead of becoming a no-op until the utterance finishes.
- Android `WaveReader` JNI declarations now match the prebuilt library's `WaveData` return type, avoiding a latent `ClassCastException` at the bridge boundary.

## [1.3.1] - 2026-06-20

### Added

- Offline CT-Transformer punctuation support across the TypeScript API, Android, and iOS native paths while preserving the existing online CNN-BiLSTM behavior.

### Fixed

- Android offline speech denoiser JNI configuration now includes the `dpdfnet` native field expected by the upstream struct.
- Moonshine v2 web/native configuration now wires `decoder_model_merged.ort` through `mergedDecoder` for merged-decoder models.
- Web punctuation now warns clearly when callers request an offline punctuation model because the web runtime remains online-CNN-BiLSTM-only.

## [1.3.0] - 2026-05-18

### Added
- Live speaker-turn and live attributed transcription session helpers for app-level streaming transcription plus speaker attribution workflows.
- Segmented offline ASR session helper for memory-bounded long-file transcription with progress callbacks.
- Long diarization primitives: native/web file-window diarization and speaker-embedding window APIs for memory-bounded app-level long-file diarization.

### Changed
- Speaker diarization now defaults segmentation to full `model.onnx` for quality; `model.int8.onnx` remains available only when callers explicitly pass `segmentationModelFile`.

## [1.2.0] - 2026-05-06

### Added
- **Release validation**: `install.js` now validates the full native prebuilt contract and fails fast in CI/EAS when the matching GitHub release asset is missing or incomplete. Added `yarn release:preflight` to verify the release asset URL, extract it, check iOS device/simulator static libraries, Android shared libraries, headers/modulemap, and simulate the podspec `prepare_command` symlinks before publishing. The legacy `SKIP_SHERPA_DOWNLOAD=1` path now warns or fails when prebuilts are incomplete; use `SITEED_SHERPA_ONNX_ALLOW_MISSING_PREBUILTS=1` for the explicit local escape hatch.
- **ASR backends**: Qwen3-ASR + Cohere Transcribe (both new in upstream `v1.13.0`)
  - TS `AsrModelConfig.modelType` extends with `'qwen3'` and `'cohere_transcribe'`; new optional fields `hotwords`, `usePunct`, `qwen3.{maxTotalLen, maxNewTokens, temperature, topP, seed}`, `modelFiles.{convFrontend, tokenizer}`
  - iOS Swift handler + Android Kotlin handler grow matching `case "qwen3"` / `case "cohere_transcribe"` branches
  - JS bridge (`SherpaOnnxAPI.ts`) flattens nested `qwen3.*` and new `modelFiles.*` keys for TurboModule strict marshalling
  - Existing `whisper` / `sense_voice` cases now honor the JS-passed `language` / `task` / `useItn` instead of hardcoded defaults (regression fix uncovered while wiring Cohere)
- **iOS infrastructure**:
  - `OrtIOSOverrides.patch`: bumps upstream `build-ios.sh` ORT pin from `1.17.1` to `1.22.1` (latest available iOS xcframework on `csukuangfj/onnxruntime-libs`); env override via `SITEED_SHERPA_ONNX_IOS_ORT_VERSION`. Required because Cohere Transcribe (exported 2026-04-01) silent-fails on ORT 1.17.1 (init succeeds, inference returns empty transcript)
  - Bridge module `SherpaOnnxRnModule.mm` extended to read `language`, `task`, `useItn`, `srcLang`, `tgtLang`, `usePnc`, `usePunct`, `hotwords`, qwen3-flat fields, `modelFileConvFrontend`, `modelFileTokenizer` from the TurboModule spec into the handler dict (previously dropped silently)
  - Codegen artifacts regenerated via `yarn regenerate-codegen` (committed `ios/codegen/SherpaOnnxSpec/SherpaOnnxSpec.h` + `*-generated.mm` were stale from March 14)
- **Web (full backends)**: both `cohere_transcribe` and `qwen3` cases added in `src/web/features/asr.ts`. Cohere also fetches the `<encoder>.int8.onnx.data` sidecar (required) and probes for a `<decoder>.int8.onnx.data` sidecar (optional). Qwen3 enumerates the `tokenizer/` files (`vocab.json`, `merges.txt`, `tokenizer_config.json` by default — overridable via `config.qwen3.tokenizerFiles`) and mounts each into MEMFS. Wrapper-side `wasm-src/sherpa-onnx-asr.js` extended with `initSherpaOnnxOfflineQwen3AsrModelConfig` + `initSherpaOnnxOfflineCohereTranscribeModelConfig` (struct layouts ported verbatim from upstream v1.13.0) plus master-config defaults / init / CopyHeap / freeConfig wiring. Validated end-to-end on web via `__AGENTIC__.testASR('qwen3')` against the `deeeed/sherpa-voice-models` HF CDN (real Mandarin transcription returned).
- **App (`apps/sherpa-voice`)**:
  - `models.ts` + `useModelConfig.ts` registry entries for `qwen3-asr-0.6B-int8-2026-03-25` and `cohere-transcribe-14-lang-int8-2026-04-01`
  - `agentic-bridge.ts` `testASR(alias, wavPath?, language?)` extended with `'qwen3'` and `'cohere'` aliases (Cohere accepts a third arg for language hint, defaults to `'en'`)
  - New flows + recipes:
    - `flows/asr-qwen3-roundtrip.json` + `recipes/asr-qwen3-roundtrip.json`
    - `flows/asr-cohere-roundtrip.json` + `recipes/asr-cohere-roundtrip.json`
    - `flows/asr-download-and-test.json` + `recipes/asr-{qwen3,cohere}-download-and-test.json` (composite: in-app download via `__AGENTIC__.downloadModel`, then run the bridge roundtrip)
    - `flows/asr-ui-validate.json` + `recipes/asr-ui-validate-{cohere,qwen3}.json` — parametrized UI-flow recipe (model picker -> init -> audio picker -> recognize -> read transcript). Works for short model lists; longer lists require manual scrolling because the recipe runner only interpolates `{{params.X}}` into `expression`/`assert` and the bridge's `findFiberByTestId` doesn't reach off-screen virtualized items reliably. Tracked as a follow-up.
  - `app/(tabs)/features/asr.tsx`: added `testID="model-picker-list"` so a future `scroll` action can target the model list.

### Validation
- **Android (Pixel 6a, ORT 1.24.3)**: Cohere recipe PASS — JFK quote *"Ask not what your country can do for you, ask what you can do for your country."* (init 12.9s / infer 5.5s / release 350ms)
- **Android**: Qwen3 recipe PASS — Mandarin tongue-twister (raokouling.wav) transcribed correctly (init 4.9s / infer 14.5s / release 260ms)
- **iOS sim `sherpa-voice-1` (ORT 1.22.1)**: Cohere recipe PASS — same JFK quote (init 6.4s / infer 2.9s / release 152ms)
- **iOS sim**: Qwen3 recipe PASS — same Mandarin transcript (init 1.6s / infer 7.7s / release 102ms)
- All four platform×backend combinations validate the new wrapper code paths end-to-end (TS config -> bridge -> native handler -> upstream C-API -> tokens decoded)

### Known limitations
- **Web Cohere Transcribe e2e** is wired identically to Qwen3 (which is validated end-to-end on web — Mandarin transcript returned via `__AGENTIC__.testASR('qwen3')`) but the 2.7 GB `encoder.int8.onnx.data` sidecar download drops mid-fetch over the dev VPN's ~10 MB/s throughput. Code path verified clean (struct layout ported from upstream v1.13.0; decoder sidecar marked `optional` and skipped on 404; HF subpath `asr-cohere/` populated). On a non-throttled connection it should succeed without code changes.
- **UI-flow recipes** (`asr-ui-validate-{cohere,qwen3}`) depend on a scroll-to-testID-visible primitive in the recipe runner that doesn't exist yet — the bridge's `findFiberByTestId` + `press` can't reliably reach off-screen virtualized FlatList items, and Cohere/Qwen3 land at the bottom of the model picker. Recipes are checked in for tracking but will fail until that primitive lands. The bridge-level `asr-{cohere,qwen3}-roundtrip` recipes (which bypass the model picker) cover the same code path end-to-end.
- iOS sim runtime evidence above came from sideloaded models (Android-extracted, tar-piped to the sim's app sandbox) rather than the in-app download flow, because the in-app download tracking entered "downloading" / "extracting" states that the AsyncStorage registry didn't reset cleanly across reinstalls during validation. The wrapper code path is the same in both cases; UI-flow validation is doable manually following the recipe.

### Changed
- **Upstream**: Bump vendored sherpa-onnx baseline to `v1.13.0` (was `v1.12.34`)
- **Android**: ORT pin bumped `1.23.2` -> `1.24.3` to match upstream `v1.13.0`
- **Android**: `KotlinApiOverrides.patch` regenerated against `v1.13.0` upstream Kotlin API; `OfflineRecognizer.kt` and `OnlineRecognizer.kt` taken upstream-verbatim now that prior wrapper-side ABI overrides are landed upstream
- **Android**: `OrtAndroidOverrides.patch` regenerated against `v1.13.0` upstream Android build scripts
- **iOS**: VAD handler updated for new `ten_vad` field in `SherpaOnnxVadModelConfig` (Ten VAD opt-in deferred; default zero-init preserves Silero VAD behavior)
- **iOS**: forked `SherpaOnnx.swift` from upstream `swift-api-examples/` into wrapper-owned `ios/native/SherpaOnnx.swift`. Decouples the wrapper from upstream "example" Swift API churn (e.g. v1.13.0 made `recognizer`/`stream` private breaking direct field access). Wrapper now owns the file outright; upstream changes no longer auto-propagate via build script copy. New helper script `scripts/check-swift-drift.sh` surfaces upstream additions on each version bump so they can be hand-ported when relevant.
- **iOS**: `build-sherpa-ios.sh` no longer copies `swift-api-examples/SherpaOnnx*` to `prebuilt/swift/`; orphaned dir removed.
- **iOS**: `sherpa-onnx-rn.podspec` source_files entry for `prebuilt/swift/sherpa-onnx/SherpaOnnx.swift` removed (now picked up via `ios/native/*.swift` glob); `prepare_command` no longer patches the import line (wrapper-owned file already has `import CSherpaOnnx`).
- **Patches**: Pinned version note in `patches/README` updated to `v1.13.0`

### Notes
- Upstream `v1.13.0` adds new ASR backends (Cohere Transcribe, Qwen3 hotwords/lang hint, parakeet-unified) — wrapper exposure deferred to follow-up PRs
- Stale per-file kotlin patches (`AudioTagging.patch`, `OfflineRecognizer.patch`, `OnlineRecognizer.patch`, `Tts.patch`) remain in `patches/` for history; only `KotlinApiOverrides.patch` and `OrtAndroidOverrides.patch` are wired into the build pipeline

### Validation
- **Android**: rebuilt arm64/armeabi-v7a/x86_64 jniLibs link against ONNX Runtime `VERS_1.24.3` (imported and exported symbol versions match per `prebuilt/android/build-metadata.json`)
- **App**: `apps/sherpa-voice` end-to-end ASR (init / decode / release) verified on Android (Pixel 6a) and iOS sim (`sherpa-voice-1`) via `__AGENTIC__.testASR('streaming')` — transcript correct on streaming-zipformer-en-20m-mobile

### APK / IPA size impact (heads-up for downstream consumers)
ORT 1.24.3 is meaningfully larger than 1.23.2. Rebuilt Android `libonnxruntime.so` sizes:
- arm64-v8a: ~24.6 MB
- armeabi-v7a: ~17.5 MB
- x86_64: ~29.9 MB

Expect roughly **+6-8 MB per arch in APK output** vs the prior v1.23.2-linked release.

## [1.1.2] - 2026-03-30

### Changed
- **Web Worker**: Shared singleton worker — all features (ASR, TTS, VAD, diarization, denoising) share one Web Worker thread
- **Web Worker**: `configureSherpaOnnx({ useWorker: false })` disables worker offloading for debugging
- **Web Worker**: Lazy WASM load — WASM binary is fetched only on first feature use, not at import time
- **Web Worker**: Configurable model filenames via worker init options
- **Web Worker**: Clean transferable handling for Float32Array buffers across worker boundary
- **Web Worker**: Bootstrap blob pattern — worker is always loaded via a tiny blob that `importScripts()` the real script, avoiding cross-origin restrictions without try/catch fallbacks

## [1.1.1] - 2026-03-30

### Fixed
- **Android**: Offline Whisper now chunks long files into 29-second windows instead of truncating after ~30 seconds
- **Android**: File-window extraction (`extractAudioWindowFromFile`) prevents OOM on long-file ASR by decoding only the needed segment
- **Android**: Diarization extraction resamples to the model's native sample rate (e.g. 48 kHz -> 16 kHz), avoiding 3x oversized float buffers
- **Android**: Skip redundant buffer copy when extracted audio is already at exact final size, eliminating a hidden ~115 MB allocation on long files
- **Android**: JNI callback interface (`OfflineSpeakerDiarizationCallback.java`) matches the native `invoke(IIJ)Ljava/lang/Integer;` signature, fixing SIGABRT on first diarization progress callback

## [1.1.0] - 2026-03-28

### Added
- **Web/WASM**: Zero-config CDN distribution via jsDelivr — all features work in browser
- `loadWasmModule()` with non-blocking fire-and-forget pattern and `onProgress` callback
- `configureSherpaOnnx()` API for self-hosting WASM files
- `isSherpaOnnxReady()` / `waitForReady()` for readiness gating
- Offline ASR on web (whisper, moonshine, paraformer, sense_voice, etc.)
- `dolphin` model type support
- Generic ONNX inference support (iOS handler, Kotlin, TS API, web)

### Fixed
- **Android kotlin version mismatch**: `build.gradle` uses `safeExtGet`/`getKotlinVersion` — consumers no longer need `kotlin.jvm.target.validation.mode=WARNING`
- README rewritten with correct API examples (`TTS.initialize()`, `ASR.initialize()`, etc.)
- `docs/` directory now shipped in npm package (fixes dead links in README)
- iOS modulemap onnxruntime header path fix
- `modelFiles` made optional in `AsrModelConfig`
- `OFFLINE_ONLY_TYPES` aligned with full model type union
- Removed stale docs: `COMPATIBILITY.md`, `docs/architecture/`, `docs/integration/`
- Removed hallucinated API examples and GitHub links from docs

### Changed
- Prebuilts v1.12.29, fix install.js, WASM path fixes
- Add prebuilt .so files for production builds
- Narrow Commons Compress R8 keep rules

## [1.0.0] - 2026-03-20

First stable release — production-proven via the [Sherpa Voice](https://deeeed.github.io/audiolab/sherpa-voice/) app (live on App Store and Google Play).

### Features
- **Speech-to-Text (ASR)**: On-device speech recognition with streaming and file-based modes
- **Text-to-Speech (TTS)**: On-device speech synthesis with multiple voice models
- **Voice Activity Detection (VAD)**: Real-time voice activity detection
- **Language Identification**: Automatic spoken language detection
- **Speaker Diarization**: Speaker segmentation and identification
- **Audio Tagging**: Audio event classification
- **Audio Denoising**: Noise reduction for audio streams

### Platform Support
- **iOS**: Native TurboModule integration with dual old/new architecture support
- **Android**: Native module with 16KB page alignment compliance
- **Web**: Full WASM feature parity with live microphone support, HuggingFace CDN model loading, and dynamic base path detection for non-root deployments

### Infrastructure
- Model management system with archive support and on-demand downloading
- Native integration testing framework
- React Native new architecture (TurboModules) compatibility
- Expo SDK 54+ / React Native 0.81+ / React 19.1+ support

## [0.2.0] - 2025-05-04
- Initial npm release with core TTS and ASR functionality

## [0.1.0] - 2025-03-04
- Initial development release

[unreleased]: https://github.com/deeeed/audiolab/compare/@siteed/sherpa-onnx.rn@3.1.2...HEAD
[3.1.2]: https://github.com/deeeed/audiolab/compare/@siteed/sherpa-onnx.rn@3.1.1...@siteed/sherpa-onnx.rn@3.1.2
[3.1.1]: https://github.com/deeeed/audiolab/compare/@siteed/sherpa-onnx.rn@3.1.0...@siteed/sherpa-onnx.rn@3.1.1
[3.1.0]: https://github.com/deeeed/audiolab/compare/@siteed/sherpa-onnx.rn@3.0.0...@siteed/sherpa-onnx.rn@3.1.0
[3.0.0]: https://github.com/deeeed/audiolab/compare/@siteed/sherpa-onnx.rn@2.0.2...@siteed/sherpa-onnx.rn@3.0.0
[2.0.2]: https://github.com/deeeed/audiolab/compare/@siteed/sherpa-onnx.rn@2.0.1...@siteed/sherpa-onnx.rn@2.0.2
[2.0.1]: https://github.com/deeeed/audiolab/compare/@siteed/sherpa-onnx.rn@2.0.0...@siteed/sherpa-onnx.rn@2.0.1
[2.0.0]: https://github.com/deeeed/audiolab/compare/@siteed/sherpa-onnx.rn@1.3.1...@siteed/sherpa-onnx.rn@2.0.0
[1.3.2-beta.0]: https://github.com/deeeed/audiolab/compare/@siteed/sherpa-onnx.rn@1.3.1...@siteed/sherpa-onnx.rn@1.3.2-beta.0
[1.3.1]: https://github.com/deeeed/audiolab/compare/@siteed/sherpa-onnx.rn@1.3.0...@siteed/sherpa-onnx.rn@1.3.1
[1.3.0]: https://github.com/deeeed/audiolab/compare/@siteed/sherpa-onnx.rn@1.2.0...@siteed/sherpa-onnx.rn@1.3.0
[1.2.0]: https://github.com/deeeed/audiolab/compare/@siteed/sherpa-onnx.rn@1.1.2...@siteed/sherpa-onnx.rn@1.2.0
[1.1.2]: https://github.com/deeeed/audiolab/compare/@siteed/sherpa-onnx.rn@1.1.1...@siteed/sherpa-onnx.rn@1.1.2
[1.1.1]: https://github.com/deeeed/audiolab/compare/@siteed/sherpa-onnx.rn@1.1.0...@siteed/sherpa-onnx.rn@1.1.1
[1.1.0]: https://github.com/deeeed/audiolab/compare/@siteed/sherpa-onnx.rn@1.0.0...@siteed/sherpa-onnx.rn@1.1.0
[1.0.0]: https://github.com/deeeed/audiolab/compare/@siteed/sherpa-onnx.rn@0.2.0...@siteed/sherpa-onnx.rn@1.0.0
[0.2.0]: https://github.com/deeeed/audiolab/compare/@siteed/sherpa-onnx.rn@0.1.0...@siteed/sherpa-onnx.rn@0.2.0
[0.1.0]: https://github.com/deeeed/audiolab/releases/tag/@siteed/sherpa-onnx.rn@0.1.0
