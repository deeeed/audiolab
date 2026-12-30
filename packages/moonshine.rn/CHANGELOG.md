# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.5.3] - 2026-12-31

From [#590](https://github.com/deeeed/audiolab/pull/590).

### Fixed

- iOS: `transcribe()` frees its audio when it ends. Before, every call kept its samples in memory, and `release()` kept the model of a transcriber made with `createTranscriberFromMemory()`.
- Android and iOS: a transcriber whose first stream cannot be created, for example because of a wrong `saveInputWavPath`, frees its model. Before, every attempt kept another copy.
- Android and iOS: paths can be `file:/x`, `file://x`, `file:///x` or `file://localhost/x`, in `saveInputWavPath` too. Before, some of these were reported as missing, and so was a URI with an unescaped space before iOS 17. A `%` that does not start an escape stays as it is.
- Android and iOS: a very long `chunkDurationMs`, such as one minute at 48 kHz, works. Before, the number overflowed and the audio was sent one sample at a time.
- Web: `transcribe()` rejects with `MOONSHINE_TRANSCRIBE_ERROR` when the model fails. Before, it returned an empty or incomplete text as if it had worked.
- Web: `vadThreshold` no longer changes anything, except that `0` still counts all audio as speech. It is a speech probability on Android and iOS, but web compared it with the loudness, so the README's `0.5` dropped all speech.
- Web: two models can load at the same time after the last one was released. Before, the parts of one model could end up in two workers, and it never returned text.
- Web: `transcribe()` with `wordTimestamps` works for a transcriber made with `createTranscriberFromMemory()` while something listens for events. Before, it tried to download a model named `[memory]` and failed.
- Web: `transcribe()` with `wordTimestamps` and `webDecoderUrl` works on audio over 9 seconds while something listens for events. Before, a failed draft failed the whole call.
- Web: chunks of 8 seconds and more no longer fail with `Maximum call stack size exceeded`.
- Web: `release()` during `transcribe()` with `wordTimestamps` no longer leaves a worker and a model behind.
- iOS and Android: `release()` during `transcribe()` rejects with `MOONSHINE_TRANSCRIPTION_CANCELLED`. Before, the next chunk used the freed model.
- Web: an error in a pass with `wordTimestamps` has the code `MOONSHINE_TRANSCRIBE_ERROR`.
- Web: `release()` during `transcribe()` rejects with `MOONSHINE_TRANSCRIPTION_CANCELLED`. Before, the error said that the transcriber does not exist.
- Web: times restart at 0 with every `start()`, as on Android and iOS. Before, they continued from the previous session, whose last 100 ms were also added to the new one.
- Web: `transcribe()` joins lines with a space, as on Android and iOS. Before, it used a line break.
- Web: `transcribe()` with `wordTimestamps` returns `audioData` when `includeAudioData` is on.
- Web: `addAudio()` and other calls on a released transcriber reject with `MOONSHINE_NOT_INITIALIZED`. Before, they threw at once, so `.catch()` missed it.
- Web: an intent phrase with spaces around it can be unregistered, and `match.triggerPhrase` is the phrase as registered.
- `transcribe()` with `progress` and a signal that is already aborted no longer causes `transcriptionProgress` events in the next live session.
- README: the `webProgressModelBasePath` example uses a model of the same size as `modelArch`. The old one failed with `wordTimestamps`. The README and the types now say which options web ignores.
- `@siteed/moonshine.rn/package.json` can be imported by tools that read it.

## [0.5.2] - 2026-12-30

### Fixed

- Android and iOS: a live session started after one that was stopped mid-speech no longer opens with an extra line such as "Yeah" or "you". The voice detector kept the previous session's speech scores.
- Android and iOS: long lines are no longer cut at 10 seconds, often mid-sentence. The default limit (`vadMaxSegmentDurationMs`) is 15 seconds, and lines now end close to it: after 11 to 12 seconds in our phone tests. Before, any limit was cut at two thirds of its value. With `vadThreshold: 0` the limit used to be ignored, and it now ends lines too. Longer lines take more work per live update, so lower the limit if a slow phone falls behind.
- iOS: the app links again after `node_modules` is reinstalled while `Pods/` is kept. `pod install` dropped `-l"moonshine_core"` in that case, and the build failed with undefined `_moonshine_*` symbols. The build phase that restores the xcframework now also finds node through `.xcode.env` when Xcode does not have it on its `PATH`.

## [0.5.1] - 2026-12-24

### Fixed

- Web: `transcribe()` with `wordTimestamps` on audio up to 30 seconds no longer computes draft text when nothing listens for it. It used to transcribe everything so far again after each 200 ms of audio.
- Web: `transcribe()` with `wordTimestamps` always reports 100% progress at the end. It stopped short when the audio was not a whole number of chunks.
- Web: every line that starts in a live stream now ends with `lineCompleted`. When the final pass returned no text or failed, the event was skipped and the line stayed open, so an app could show it out of order.
- Web: live streams with `wordTimestamps` complete lines longer than about 9 seconds. The decoder with word timings fails on audio that long, and the stream reported an error and dropped the line. It now transcribes such a line in 5 second windows, as `transcribe()` already did.

## [0.5.0] - 2026-12-22

Includes everything in 0.5.0-beta.1, with these fixes on top. Upgrading from 0.4.3 on iOS needs new model files for intent recognition and `identifySpeakers`; see the breaking changes under 0.5.0-beta.1.

### Fixed

- Android: transcription works in release builds that use R8. The package now ships its own keep rules, so apps no longer need `-keep class ai.moonshine.voice.** { *; }`.
- Android: `./gradlew assembleRelease` no longer fails with `Direct local .aar file dependencies are not supported when building an AAR`.
- Android: `diarizationModelDir` accepts a `file://` URI, as `modelPath` and iOS already did.

## [0.5.0-beta.1] - 2026-12-22

### Changed

- Android and iOS now both use Moonshine 0.1.6, built from upstream's source with fixes for streaming word times and the token limit (see Fixed). Its ONNX Runtime stays private as before. The iOS download drops from 86 MB to 32 MB. This upgrade does not touch web.
- **iOS, breaking:** intent recognition needs ORT-format models (`model_q4.ort` or `model_quantized.ort`, plus `tokenizer.bin`). The old `.onnx` and `.onnx_data` files no longer load, and the `fp32`, `fp16` and `q4f16` variants are gone. Android already worked this way.
- **iOS, breaking:** `identifySpeakers` needs `segmentation.ort` and `embedding.ort`, passed through `diarizationModelDir`. They used to be compiled into the library. Android already worked this way.
- Web: models run in a Web Worker, so the page stays responsive. They run on the main thread, with a console warning, if the worker cannot start.
- Web: no `<script>` tag for `onnxruntime-web` is needed any more.
- Web: model files are kept in the browser's Cache Storage, so a second visit does not download them again.
- iOS: `unregisterIntent` now succeeds for a phrase that isn't registered, as on Android.
- iOS lines report `haveSpeakersChanged`, and a completed line whose speaker is revised arrives in another `lineUpdated` event, as on Android.

### Removed

- `speakerIdClusterThreshold` on Android and iOS. Moonshine 0.1 has no such option, so passing it now fails with an error that names it. It still works on web.

### Fixed

- Web: following the README mixed ONNX Runtime 1.21.1 with WASM files from 1.22.0.
- Web: a relative `modelPath` such as `model/tiny` resolves against `modelAssetBasePath`, as the README says. It used to resolve against the page.
- Web: `release()` frees the model sessions. They used to stay in memory until the page closed.
- Web: cancelling a transcription near its end now rejects instead of returning a result.
- Web: word timestamps on audio over 30 seconds no longer transcribe everything again after each 200 ms of audio.
- iOS: an existing checkout now replaces the native library when the pinned version changes. It used to keep any library already there.
- Android and iOS: `identifySpeakers` with missing or damaged speaker models now fails before the speech model loads. It used to leak that model.
- Android and iOS: streaming word times are correct with `wordTimestamps` or `identifySpeakers`, and no line loses its last word or punctuation in `words`. Moonshine 0.1.6 gets both wrong when it reuses its previous draft ([moonshine#247](https://github.com/moonshine-ai/moonshine/issues/247)). The upstream Maven AAR (`SITEED_MOONSHINE_ANDROID_USE_MAVEN=1`) still does.
- Android: live transcription honors `maxTokensPerSecond` for every update. It used 6.5 whenever it reused its previous draft, which cut off the end of fast speech ([moonshine#251](https://github.com/moonshine-ai/moonshine/issues/251)).
- iOS: transcribers created from memory keep their model data for as long as they live. Moonshine reads those buffers in place, and they were freed right after loading.

## [0.4.3] - 2026-11-27

### Fixed

- Apply `kotlin-android` only when Gradle has no `kotlin` extension, and set JVM 17 on the Kotlin compile tasks (#533).

## [0.4.2] - 2026-11-07

### Fixed

- The podspec's slice-selection phase now runs on every build. Xcode used to skip it once `prebuilt/ios/current` existed, so an xcframework update or a simulator/device switch kept linking the previous library.
- iOS: the xcframework's embedded ONNX Runtime 1.23 exported global `Ort*` symbols. In apps that also link Sherpa, these shadowed Sherpa's runtime, and Sherpa 2.x (ORT API 28) crashed on its first model load. `scripts/build-isolated-ios-xcframework.sh` rebuilds the 0.4.1 asset so it exports only `_moonshine_*`, and `moonshineArtifacts.ios.xcframeworkSha256` pins that asset. The installer downloads it from this release's `Moonshine.xcframework.zip`; the Android AAR is unchanged from 0.4.1.

## [0.4.1] - 2026-08-25

### Changed

- Promoted the validated 0.4.1 beta after clean registry installation, checksum-pinned native asset retrieval, iOS simulator validation, Android API 26 runtime coexistence testing, and Pixel on-device benchmarks.

## [0.4.1-beta.2] - 2026-08-25

### Changed

- Android now uses upstream Moonshine 0.1.5 at minSdk 26. Intent matching uses the public `EmbeddingModel` API, and speaker attribution uses `speakerSpans`. iOS remains on the pinned v0.0.59 xcframework.
- Default Android installs download a checksum-pinned AAR whose ONNX Runtime has a private SONAME, allowing Moonshine and Sherpa to load their own runtime versions without `pickFirst`.
- Expose the Android 0.1.5-only `diarizationModelDir` option so `identifySpeakers` can load the required `segmentation.ort` and `embedding.ort` files. iOS remains on v0.0.59 and does not accept this override.

### Fixed

- Emit completed-line speaker attribution revisions and update cached transcription results when upstream diarization changes `speakerSpans` retroactively.

## [0.4.1-beta.1] - 2026-08-24

### Fixed

- `build-moonshine-android.sh` now fails immediately with an actionable message when the `speaker-embedding-model-data.cpp` LFS asset is missing or unmaterialized, instead of letting gradle run on for ~80s into an opaque CMake "Cannot find source file" error.
- Source builds now check out the pinned Moonshine commit rather than assuming the matching tag resolves to the intended source revision.
- LFS pointer detection now uses portable `grep` instead of requiring `rg` on consumer build machines.

### Changed

- Updated the development and release-validation toolchain for React Native 0.86.

## [0.4.0] - 2026-05-15

Long-streaming release focused on keeping Moonshine transcription memory bounded for very long recordings.

### Breaking / Migration

- Native per-line audio retention now follows the public `includeAudioData`
  option. If you depended on implicit upstream per-line PCM data, pass
  `includeAudioData: true`; otherwise long streams default to text/progress
  retention only.

### Changed

- Accept `Float32Array` as a Moonshine PCM input type at the JS API boundary. Legacy React Native native-module calls still materialize arrays internally, so long-stream callers should keep chunks bounded until a JSI/ArrayBuffer path is available.
- Align native `return_audio_data` retention with the public `includeAudioData`
  option on Android and iOS. RN now defaults native per-line PCM retention off,
  preventing long streaming sessions from keeping every VAD segment's samples
  when callers only need transcript text/progress.
- Avoid copying historical VAD segment PCM on every streaming update and release
  completed VAD segment samples after transcription when `return_audio_data=false`,
  so very long Moonshine streams retain only active-segment audio plus text
  transcript state unless callers explicitly request per-line audio.

## [0.3.3] - 2026-05-08

### Changed

- Promote the lightweight public install flow from beta to stable. Public npm installs stay thin while iOS resolves the xcframework from a checksum-pinned GitHub release asset and Android resolves native binaries through Maven by default.

## [0.3.3-beta.7] - 2026-05-08

### Added

- Add CocoaPods-driven iOS artifact preparation for public installs without shipping the xcframework in npm.
- Add Android Maven fallback for public installs while preserving source-AAR/custom-AAR overrides for development.
- Add release validators for the packed npm tarball contract, iOS release asset integrity, and optional Android AAR symbol inspection.
- Add fixture-based tests for the iOS artifact installer covering cache hit, cache miss, corrupt cache refetch, checksum mismatch, and missing cache-root failures.
- Add consumer README guidance for cross-platform setup, customization hooks, and web ORT/model asset configuration.

### Changed

- Keep the public npm tarball lightweight by excluding heavyweight iOS xcframework and Android AAR binaries.
- Cache downloaded iOS artifacts outside `node_modules` using version/checksum keys, with URL-hash fallback for unpinned artifacts.
- Verify pinned iOS artifact checksums both during consumer install and during the publish gate.
- Make CocoaPods artifact preparation use explicit package-root paths and POSIX-compatible shell conditionals.
- Prefer newer Android NDK `llvm-readelf` candidates during native release validation.
- Support `sha256sum` as a fallback when `shasum` is unavailable.

## [0.3.2] - 2026-05-06

### Added

- Native release validation via `yarn validate:native-release`, covering the packed npm tarball, required iOS xcframework device/simulator slices, Android Maven fallback expectations, headers, and package-size reporting.
- `yarn release:beta:preflight` now runs typecheck, tests, and native release validation so incomplete native artifacts are caught before publishing.

### Changed

- Updated the beta release plan to require native preflight validation and to document packed-size evidence for future releases.

## [0.3.1] - 2026-05-06

### Changed

- Published the stable `0.3.1` package and documented `AUDIOLAB_NPM_TOKEN`-based npm publishing credentials for the monorepo release flow.

## [0.3.0] - 2026-04-09

### Added

- Moonshine RN package with iOS, Android, and web transcription support, source-built native tooling, offline progress events, and word timestamp parity fixes.
- Beta release plan and external consumer validation checklist.

[unreleased]: https://github.com/deeeed/audiolab/compare/@siteed/moonshine.rn@0.5.1...HEAD
[0.5.1]: https://github.com/deeeed/audiolab/compare/@siteed/moonshine.rn@0.5.0...@siteed/moonshine.rn@0.5.1
[0.5.0]: https://github.com/deeeed/audiolab/compare/65fa3f4a5284b714b461eb66aa4a295eda05c5bd...@siteed/moonshine.rn@0.5.0
[0.5.0-beta.1]: https://github.com/deeeed/audiolab/compare/@siteed/moonshine.rn@0.4.3...65fa3f4a5284b714b461eb66aa4a295eda05c5bd
[0.4.3]: https://github.com/deeeed/audiolab/compare/@siteed/moonshine.rn@0.4.2...@siteed/moonshine.rn@0.4.3
[0.4.2]: https://github.com/deeeed/audiolab/compare/@siteed/moonshine.rn@0.4.1...@siteed/moonshine.rn@0.4.2
[0.4.1]: https://github.com/deeeed/audiolab/compare/@siteed/moonshine.rn@0.4.1-beta.2...@siteed/moonshine.rn@0.4.1
[0.4.1-beta.2]: https://github.com/deeeed/audiolab/compare/@siteed/moonshine.rn@0.4.1-beta.1...@siteed/moonshine.rn@0.4.1-beta.2
[0.4.1-beta.1]: https://github.com/deeeed/audiolab/compare/@siteed/moonshine.rn@0.4.1-beta.0...@siteed/moonshine.rn@0.4.1-beta.1
[0.4.0]: https://github.com/deeeed/audiolab/compare/@siteed/moonshine.rn@0.3.3...@siteed/moonshine.rn@0.4.0
[0.3.3]: https://github.com/deeeed/audiolab/compare/@siteed/moonshine.rn@0.3.3-beta.7...@siteed/moonshine.rn@0.3.3
[0.3.3-beta.7]: https://github.com/deeeed/audiolab/compare/@siteed/moonshine.rn@0.3.2...@siteed/moonshine.rn@0.3.3-beta.7
[0.3.2]: https://github.com/deeeed/audiolab/compare/@siteed/moonshine.rn@0.3.1...@siteed/moonshine.rn@0.3.2
[0.3.1]: https://github.com/deeeed/audiolab/compare/@siteed/moonshine.rn@0.3.0...@siteed/moonshine.rn@0.3.1
[0.3.0]: https://github.com/deeeed/audiolab/releases/tag/@siteed/moonshine.rn@0.3.0
