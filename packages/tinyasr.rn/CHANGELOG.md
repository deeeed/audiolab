# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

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
