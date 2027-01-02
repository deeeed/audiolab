# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.2.0] - 2027-01-02

### Added

- A new English model, `en.tzf.gz` (35 MB). TinyASR measures 9.38% word errors on average over six English test sets, against 12.74% for `en-ru-uk.tzf.gz`, so 26% fewer. It knows `en-US`, `en-CA`, `en-GB` and `en-AU`; plain `en` also works. It was trained with more noise, echo and background voices.
- `selectTinyAsrModelPack(language)` gives the recommended pack for a language or locale, and the code to recognize with. It follows TinyASR's rule for model versions.
- Packs in `TINYASR_MODEL_PACKS` have `minEngineVersion` and `offeredLanguages`, and `TINYASR_ENGINE_VERSION` is the engine version this package contains. Apps with over-the-air updates can pass `{ engineVersion }` of the installed engine, so new JavaScript never picks a model that an older native library can't load.

### Changed

- The engine is TinyASR 11 on iOS, Android and web. It runs the punctuation and capitalization model inside the new English file, and has fixes for lost first words, missing text in beam search, cut sentences and long live sessions. The `.wasm` files are about 0.13 MB larger.
- `findTinyAsrModelPacks` returns the recommended pack first. Before, the smallest came first, so English gave the English and Persian pack. The others still follow by size. It has a second parameter now, so TypeScript needs `codes.map((code) => findTinyAsrModelPacks(code))` instead of `codes.map(findTinyAsrModelPacks)`.
- `TINYASR_MODEL_PACKS` is in TinyASR's own order instead of by name.

### Known limits

- The new English model needs about twice the CPU time of `en-ru-uk` in live sessions, and reports `isEndOfTurn` less often. The [README](README.md#speed) has the numbers and how to choose the other pack.

## [0.1.1] - 2026-12-31

From [#590](https://github.com/deeeed/audiolab/pull/590) and [#591](https://github.com/deeeed/audiolab/pull/591).

### Fixed

- iOS and Android: `file:/...` and `file://localhost/...` URIs work, as recording libraries return them. Before, Android could not open such a file. A `%` that is not part of an escape no longer fails.
- The model catalog has the size and SHA-256 of the files it links to. Before, 17 of the 41 were wrong, including the language detector and the paragraph model, so an app that checks its downloads refused them.
- iOS with CocoaPods before 1.13: a build after a package update links the new library. Before, it could keep the old one.
- iOS: an `.xcode.env` file that reads an unset variable no longer stops the build.
- iOS and Android: an error while cleaning up after a transcription no longer ends the app. The Android library is rebuilt for this. ([#591](https://github.com/deeeed/audiolab/pull/591))

## [0.1.0] - 2026-12-30

### Added

- First version: live and full-context transcription, word timestamps, end-of-turn detection, paragraphs and language identification with [TinyASR](https://github.com/dkaraush/tinyasr) on iOS, Android and web.
