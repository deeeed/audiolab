[**@siteed/audio-studio**](../README.md)

***

[@siteed/audio-studio](../README.md) / ExtractAudioDataOptions

# Interface: ExtractAudioDataOptions

Defined in: src/AudioStudio.types.ts:705

## Properties

### computeChecksum?

> `optional` **computeChecksum?**: `boolean`

Defined in: src/AudioStudio.types.ts:725

Compute the checksum of the PCM data

***

### decodingOptions?

> `optional` **decodingOptions?**: [`DecodingConfig`](DecodingConfig.md)

Defined in: src/AudioStudio.types.ts:727

Target config for the normalized audio (Android and Web)

***

### endTimeMs?

> `optional` **endTimeMs?**: `number`

Defined in: src/AudioStudio.types.ts:711

End time in milliseconds (for time-based range)

***

### fileUri

> **fileUri**: `string`

Defined in: src/AudioStudio.types.ts:707

URI of the audio file to extract data from

***

### includeBase64Data?

> `optional` **includeBase64Data?**: `boolean`

Defined in: src/AudioStudio.types.ts:719

Include base64 encoded string representation of the audio data

***

### includeNormalizedData?

> `optional` **includeNormalizedData?**: `boolean`

Defined in: src/AudioStudio.types.ts:717

Include normalized audio data in [-1, 1] range

***

### includeWavHeader?

> `optional` **includeWavHeader?**: `boolean`

Defined in: src/AudioStudio.types.ts:721

Include WAV header in the PCM data (makes it a valid WAV file)

***

### length?

> `optional` **length?**: `number`

Defined in: src/AudioStudio.types.ts:715

Length in bytes to extract (for byte-based range)

***

### logger?

> `optional` **logger?**: [`ConsoleLike`](../type-aliases/ConsoleLike.md)

Defined in: src/AudioStudio.types.ts:723

Logger for debugging - can pass console directly.

***

### position?

> `optional` **position?**: `number`

Defined in: src/AudioStudio.types.ts:713

Start position in bytes (for byte-based range)

***

### startTimeMs?

> `optional` **startTimeMs?**: `number`

Defined in: src/AudioStudio.types.ts:709

Start time in milliseconds (for time-based range)
