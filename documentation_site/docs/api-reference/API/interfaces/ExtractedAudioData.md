[**@siteed/audio-studio**](../README.md)

***

[@siteed/audio-studio](../README.md) / ExtractedAudioData

# Interface: ExtractedAudioData

Defined in: src/AudioStudio.types.ts:730

## Properties

### base64Data?

> `optional` **base64Data?**: `string`

Defined in: src/AudioStudio.types.ts:736

Base64 encoded string representation of the audio data (when includeBase64Data is true)

***

### bitDepth

> **bitDepth**: [`BitDepth`](../type-aliases/BitDepth.md)

Defined in: src/AudioStudio.types.ts:742

Bits per sample (8, 16, or 32)

***

### channels

> **channels**: `number`

Defined in: src/AudioStudio.types.ts:740

Number of audio channels (1 for mono, 2 for stereo)

***

### checksum?

> `optional` **checksum?**: `number`

Defined in: src/AudioStudio.types.ts:752

CRC32 Checksum of PCM data

***

### durationMs

> **durationMs**: `number`

Defined in: src/AudioStudio.types.ts:744

Duration of the audio in milliseconds

***

### format

> **format**: `"pcm_32bit"` \| `"pcm_16bit"` \| `"pcm_8bit"`

Defined in: src/AudioStudio.types.ts:746

PCM format identifier (e.g., "pcm_16bit")

***

### hasWavHeader?

> `optional` **hasWavHeader?**: `boolean`

Defined in: src/AudioStudio.types.ts:750

Whether the pcmData includes a WAV header

***

### normalizedData?

> `optional` **normalizedData?**: `Float32Array`\<`ArrayBufferLike`\>

Defined in: src/AudioStudio.types.ts:734

Normalized audio data in [-1, 1] range (when includeNormalizedData is true)

***

### pcmData

> **pcmData**: `Uint8Array`

Defined in: src/AudioStudio.types.ts:732

Raw PCM audio data

***

### sampleRate

> **sampleRate**: `number`

Defined in: src/AudioStudio.types.ts:738

Sample rate in Hz (e.g., 44100, 48000)

***

### samples

> **samples**: `number`

Defined in: src/AudioStudio.types.ts:748

Total number of audio samples per channel
