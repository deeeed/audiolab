[**@siteed/audio-studio**](../README.md)

***

[@siteed/audio-studio](../README.md) / DecodingConfig

# Interface: DecodingConfig

Defined in: src/AudioAnalysis/AudioAnalysis.types.ts:8

Represents the configuration for decoding audio data.

## Properties

### normalizeAudio?

> `optional` **normalizeAudio?**: `boolean`

Defined in: src/AudioAnalysis/AudioAnalysis.types.ts:16

Whether to normalize audio levels (Android and Web)

***

### silenceRmsThreshold?

> `optional` **silenceRmsThreshold?**: `number`

Defined in: src/AudioAnalysis/AudioAnalysis.types.ts:22

RMS threshold below which a segment is flagged silent.
Range 0..1. Default 0.01.
Currently applied as a JS post-process so the same behavior holds across iOS/Android/Web.

***

### targetBitDepth?

> `optional` **targetBitDepth?**: [`BitDepth`](../type-aliases/BitDepth.md)

Defined in: src/AudioAnalysis/AudioAnalysis.types.ts:14

Target bit depth (Android and Web)

***

### targetChannels?

> `optional` **targetChannels?**: `number`

Defined in: src/AudioAnalysis/AudioAnalysis.types.ts:12

Target number of channels (Android and Web)

***

### targetSampleRate?

> `optional` **targetSampleRate?**: `number`

Defined in: src/AudioAnalysis/AudioAnalysis.types.ts:10

Target sample rate for decoded audio (Android and Web)
