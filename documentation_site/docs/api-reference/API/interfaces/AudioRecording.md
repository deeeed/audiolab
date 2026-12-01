[**@siteed/audio-studio**](../README.md)

***

[@siteed/audio-studio](../README.md) / AudioRecording

# Interface: AudioRecording

Defined in: src/AudioStudio.types.ts:146

## Properties

### analysisData?

> `optional` **analysisData?**: [`AudioAnalysis`](AudioAnalysis.md)

Defined in: src/AudioStudio.types.ts:171

Full analysis data for the recording if processing was enabled and
`keepFullAnalysis` was not set to `false`.

***

### bitDepth

> **bitDepth**: [`BitDepth`](../type-aliases/BitDepth.md)

Defined in: src/AudioStudio.types.ts:160

Bit depth of the audio (8, 16, or 32 bits)

***

### channels

> **channels**: `number`

Defined in: src/AudioStudio.types.ts:158

Number of audio channels (1 for mono, 2 for stereo)

***

### compression?

> `optional` **compression?**: [`CompressionInfo`](CompressionInfo.md) & `object`

Defined in: src/AudioStudio.types.ts:173

Information about compression if enabled, including the URI to the compressed file

#### Type Declaration

##### compressedFileUri

> **compressedFileUri**: `string`

URI to the compressed audio file

***

### createdAt?

> `optional` **createdAt?**: `number`

Defined in: src/AudioStudio.types.ts:164

Timestamp when the recording was created

***

### durationMs

> **durationMs**: `number`

Defined in: src/AudioStudio.types.ts:152

Duration of the recording in milliseconds

***

### filename

> **filename**: `string`

Defined in: src/AudioStudio.types.ts:150

Filename of the recorded audio

***

### fileUri

> **fileUri**: `string`

Defined in: src/AudioStudio.types.ts:148

URI to the recorded audio file

***

### mimeType

> **mimeType**: `string`

Defined in: src/AudioStudio.types.ts:156

MIME type of the recorded audio

***

### sampleRate

> **sampleRate**: [`SampleRate`](../type-aliases/SampleRate.md)

Defined in: src/AudioStudio.types.ts:162

Sample rate of the audio in Hz

***

### size

> **size**: `number`

Defined in: src/AudioStudio.types.ts:154

Size of the recording in bytes

***

### transcripts?

> `optional` **transcripts?**: [`TranscriberData`](TranscriberData.md)[]

Defined in: src/AudioStudio.types.ts:166

Array of transcription data if available
