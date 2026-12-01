[**@siteed/audio-studio**](../README.md)

***

[@siteed/audio-studio](../README.md) / ExtractAudioDataOptions

# Interface: ExtractAudioDataOptions

Defined in: [src/AudioStudio.types.ts:711](https://github.com/deeeed/audiolab/blob/%40siteed%2Faudio-studio%404.0.0/packages/audio-studio/src/AudioStudio.types.ts#L711)

## Properties

### computeChecksum?

> `optional` **computeChecksum?**: `boolean`

Defined in: [src/AudioStudio.types.ts:731](https://github.com/deeeed/audiolab/blob/%40siteed%2Faudio-studio%404.0.0/packages/audio-studio/src/AudioStudio.types.ts#L731)

Compute the checksum of the PCM data

***

### decodingOptions?

> `optional` **decodingOptions?**: [`DecodingConfig`](DecodingConfig.md)

Defined in: [src/AudioStudio.types.ts:733](https://github.com/deeeed/audiolab/blob/%40siteed%2Faudio-studio%404.0.0/packages/audio-studio/src/AudioStudio.types.ts#L733)

Target config for the normalized audio (Android and Web)

***

### endTimeMs?

> `optional` **endTimeMs?**: `number`

Defined in: [src/AudioStudio.types.ts:717](https://github.com/deeeed/audiolab/blob/%40siteed%2Faudio-studio%404.0.0/packages/audio-studio/src/AudioStudio.types.ts#L717)

End time in milliseconds (for time-based range)

***

### fileUri

> **fileUri**: `string`

Defined in: [src/AudioStudio.types.ts:713](https://github.com/deeeed/audiolab/blob/%40siteed%2Faudio-studio%404.0.0/packages/audio-studio/src/AudioStudio.types.ts#L713)

URI of the audio file to extract data from

***

### includeBase64Data?

> `optional` **includeBase64Data?**: `boolean`

Defined in: [src/AudioStudio.types.ts:725](https://github.com/deeeed/audiolab/blob/%40siteed%2Faudio-studio%404.0.0/packages/audio-studio/src/AudioStudio.types.ts#L725)

Include base64 encoded string representation of the audio data

***

### includeNormalizedData?

> `optional` **includeNormalizedData?**: `boolean`

Defined in: [src/AudioStudio.types.ts:723](https://github.com/deeeed/audiolab/blob/%40siteed%2Faudio-studio%404.0.0/packages/audio-studio/src/AudioStudio.types.ts#L723)

Include normalized audio data in [-1, 1] range

***

### includeWavHeader?

> `optional` **includeWavHeader?**: `boolean`

Defined in: [src/AudioStudio.types.ts:727](https://github.com/deeeed/audiolab/blob/%40siteed%2Faudio-studio%404.0.0/packages/audio-studio/src/AudioStudio.types.ts#L727)

Include WAV header in the PCM data (makes it a valid WAV file)

***

### length?

> `optional` **length?**: `number`

Defined in: [src/AudioStudio.types.ts:721](https://github.com/deeeed/audiolab/blob/%40siteed%2Faudio-studio%404.0.0/packages/audio-studio/src/AudioStudio.types.ts#L721)

Length in bytes to extract (for byte-based range)

***

### logger?

> `optional` **logger?**: [`ConsoleLike`](../type-aliases/ConsoleLike.md)

Defined in: [src/AudioStudio.types.ts:729](https://github.com/deeeed/audiolab/blob/%40siteed%2Faudio-studio%404.0.0/packages/audio-studio/src/AudioStudio.types.ts#L729)

Logger for debugging - can pass console directly.

***

### position?

> `optional` **position?**: `number`

Defined in: [src/AudioStudio.types.ts:719](https://github.com/deeeed/audiolab/blob/%40siteed%2Faudio-studio%404.0.0/packages/audio-studio/src/AudioStudio.types.ts#L719)

Start position in bytes (for byte-based range)

***

### startTimeMs?

> `optional` **startTimeMs?**: `number`

Defined in: [src/AudioStudio.types.ts:715](https://github.com/deeeed/audiolab/blob/%40siteed%2Faudio-studio%404.0.0/packages/audio-studio/src/AudioStudio.types.ts#L715)

Start time in milliseconds (for time-based range)
