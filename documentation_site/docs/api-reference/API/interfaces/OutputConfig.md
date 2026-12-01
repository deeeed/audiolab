[**@siteed/audio-studio**](../README.md)

***

[@siteed/audio-studio](../README.md) / OutputConfig

# Interface: OutputConfig

Defined in: [src/AudioStudio.types.ts:410](https://github.com/deeeed/audiolab/blob/%40siteed%2Faudio-studio%404.0.0/packages/audio-studio/src/AudioStudio.types.ts#L410)

Configuration for audio output files during recording

## Properties

### compressed?

> `optional` **compressed?**: `object`

Defined in: [src/AudioStudio.types.ts:424](https://github.com/deeeed/audiolab/blob/%40siteed%2Faudio-studio%404.0.0/packages/audio-studio/src/AudioStudio.types.ts#L424)

Configuration for the compressed output file

#### bitrate?

> `optional` **bitrate?**: `number`

Bitrate for compression in bits per second (default: 128000)

#### enabled?

> `optional` **enabled?**: `boolean`

Whether to create a compressed output file (default: false)

#### format?

> `optional` **format?**: `"aac"` \| `"opus"`

Format for compression
- 'aac': Advanced Audio Coding - supported on all platforms
- 'opus': Opus encoding - supported on Android and Web; on iOS will automatically fall back to AAC

#### preferRawStream?

> `optional` **preferRawStream?**: `boolean`

Prefer raw stream over container format (AAC on Android and iOS)
- true: Use raw ADTS AAC (.aac files) like in v2.10.6, so streamed compression chunks can be joined and decoded
- false/undefined: Use M4A container (.m4a files) for better seeking support

***

### primary?

> `optional` **primary?**: `object`

Defined in: [src/AudioStudio.types.ts:414](https://github.com/deeeed/audiolab/blob/%40siteed%2Faudio-studio%404.0.0/packages/audio-studio/src/AudioStudio.types.ts#L414)

Configuration for the primary (uncompressed) output file

#### enabled?

> `optional` **enabled?**: `boolean`

Whether to create the primary output file (default: true)

#### format?

> `optional` **format?**: `"wav"`

Format for the primary output (currently only 'wav' is supported)
