---
id: playground
title: Playground Application
sidebar_label: Playground Application
description: Try the AudioLab packages for recording, audio analysis and on-device speech-to-text on the web, or build the app for iOS and Android.
---

# Playground Application

![Playground App on WEB](/img/playground_web.png)

<div style={{display: "flex", justifyContent: "center", gap: "20px", margin: "30px 0"}}>
  <div>
    <h3>iOS Demo</h3>
    <img src={require('@site/static/img/ios.gif').default} alt="iOS Demo" width={280} />
  </div>
  <div>
    <h3>Android Demo</h3>
    <img src={require('@site/static/img/android.gif').default} alt="Android Demo" width={280} />
  </div>
</div>

<div style={{display: "flex", flexDirection: "column", alignItems: "center", margin: "20px 0"}}>
  <p><strong>Get AudioPlayground 2.4.0 from the stores, or open the current version on the web</strong></p>
  <div style={{display: "flex", justifyContent: "center", gap: "20px", margin: "10px 0"}}>
    <a href="https://apps.apple.com/app/audio-playground/id6739774966">
      <img src="https://developer.apple.com/app-store/marketing/guidelines/images/badge-download-on-the-app-store.svg" alt="Download on the App Store" height="40" />
    </a>
    <a href="https://play.google.com/store/apps/details?id=net.siteed.audioplayground">
      <img src="https://play.google.com/intl/en_us/badges/static/images/badges/en_badge_web_generic.png" alt="Get it on Google Play" height="40" />
    </a>
    <a href="https://deeeed.github.io/audiolab/playground/" style={{textDecoration: "none"}}>
      <div style={{display: "inline-block", padding: "10px 20px", backgroundColor: "#007bff", color: "white", borderRadius: "5px", fontSize: "16px"}}>
        Try it on the Web
      </div>
    </a>
  </div>
</div>

The playground is the demo app for the AudioLab packages:

- [`@siteed/audio-studio`](https://github.com/deeeed/audiolab/tree/main/packages/audio-studio) records, analyzes and trims audio.
- [`@siteed/audio-ui`](https://github.com/deeeed/audiolab/tree/main/packages/audio-ui) draws waveforms and other audio visuals.
- [`@siteed/tinyasr.rn`](https://www.npmjs.com/package/@siteed/tinyasr.rn) transcribes speech live or from a file with TinyASR, and identifies the language.
- [`@siteed/moonshine.rn`](https://www.npmjs.com/package/@siteed/moonshine.rn) transcribes speech with Moonshine and recognizes intents.
- [`@siteed/sherpa-onnx.rn`](https://www.npmjs.com/package/@siteed/sherpa-onnx.rn) runs Sherpa-ONNX models for speech-to-text and text-to-speech.

## Speech-to-text benchmark

Open the [web playground](https://deeeed.github.io/audiolab/playground/), then choose **More**, then **Speech-to-Text Benchmark**. The screen runs the engines you select on the same recorded sentences and exports the results. The web version runs TinyASR, Parakeet 110M through Sherpa-ONNX, and Moonshine tiny and base. Whisper, Parakeet 0.6B and the Moonshine streaming models need a phone build.

The App Store and Google Play still have version 2.4.0, which doesn't include this screen. To run it on a phone, [build the app from source](#run-it-from-source). The [benchmark page](performance/speech-to-text.mdx) has the published results.

## Features

The playground app includes the following features:

- **Real-time Audio Streaming**: Stream audio data in real-time across different platforms.
- **Audio Visualization**: Visualize audio waveforms and other audio features such as energy, RMS, and spectral data.
- **Feature Extraction**: Extract and display various audio features such as MFCC, chromagram, and tempo.
- **Audio Transcription**: Turn live or recorded audio into text with TinyASR, Moonshine, Sherpa-ONNX or Whisper.
- **Interactive Controls**: Control audio recording and playback interactively.
- **Mel Spectrogram Generation**: Visualize mel spectrograms for audio analysis and machine learning applications.
- **Audio Trimming and Splitting**: Demonstrate precision audio manipulation with the trimming API.
- **Dual-stream Recording**: Showcase simultaneous raw PCM and compressed audio recording.
- **Advanced Audio Analysis**: Display comprehensive audio features including spectral centroid, flatness, and pitch detection.
- **Notification Controls**: Demonstrate rich notification systems with live waveform visualization on Android.

## Usage

Open the [web playground](https://deeeed.github.io/audiolab/playground/). There is nothing to install.

### Run it from source

You need Node.js 22, Yarn through Corepack, and [Git LFS](https://git-lfs.com), which holds the models and some native libraries. iOS also needs Xcode and CocoaPods. Android needs JDK 17 and the Android SDK, with `ANDROID_HOME` set and `adb` and `emulator` on your `PATH`.

```bash
git clone https://github.com/deeeed/audiolab.git
cd audiolab
./scripts/setup-lfs.sh
yarn install
cd apps/playground
yarn build:deps
```

Then run one of these inside `apps/playground`:

```bash
yarn web      # Chrome
yarn ios      # iOS simulator
yarn android  # Android emulator
```

Before the first `yarn android`, create an emulator named `audiolab` in Android Studio's Device Manager, or put the name of one you have in `ANDROID_DEVICE`. Then generate the native project:

```bash
APP_VARIANT=development yarn expo prebuild --platform android
```

`yarn ios` creates a simulator named `playground-1` if you don't have one. For a connected phone, put `DEVICE_MODE=device` in front of either command.

## Example Use Cases

The playground app can be used for the following purposes:

1. **Demonstrating Library Capabilities**: Show the real-time audio processing and feature extraction capabilities of the `@siteed/audio-studio` library.
2. **Visualizing Audio Features**: Display and analyze various audio features extracted from real-time audio data.
3. **Interactive Testing**: Provide an interactive environment to test and experiment with different configurations and features of the library.
4. **Speech-to-Text Applications**: Try `@siteed/tinyasr.rn`, `@siteed/moonshine.rn` and `@siteed/sherpa-onnx.rn` for voice commands, dictation, or accessibility features.
5. **Learning Resource**: Serve as a code reference for implementing advanced audio features in your own applications.
6. **Performance Benchmarking**: Test the performance of audio processing across different platforms and devices.

## UI Components

The playground also showcases the ready-to-use UI components available in the [@siteed/audio-ui](https://github.com/deeeed/audiolab/tree/main/packages/audio-ui) package, including:

- Waveform visualizers
- Recording controls
- Playback components
- Spectrogram displays
- Audio analysis visualizations
- Transcription displays

These components can be directly incorporated into your own applications for a polished audio experience.
