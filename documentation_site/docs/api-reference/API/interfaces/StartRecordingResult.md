[**@siteed/audio-studio**](../README.md)

***

[@siteed/audio-studio](../README.md) / StartRecordingResult

# Interface: StartRecordingResult

Defined in: src/AudioStudio.types.ts:179

## Properties

### androidAudioSource?

> `optional` **androidAudioSource?**: `"mic"` \| `"voiceRecognition"` \| `"unprocessed"`

Defined in: src/AudioStudio.types.ts:197

The `MediaRecorder.AudioSource` recording actually opened. Android only.

May differ from `android.audioSource` when the request could not be honoured — for
example `'unprocessed'` on a device that does not support it falls back to `'mic'`.
Check this rather than assuming the requested source was used.

***

### bitDepth?

> `optional` **bitDepth?**: [`BitDepth`](../type-aliases/BitDepth.md)

Defined in: src/AudioStudio.types.ts:187

Bit depth of the audio (8, 16, or 32 bits)

***

### channels?

> `optional` **channels?**: `number`

Defined in: src/AudioStudio.types.ts:185

Number of audio channels (1 for mono, 2 for stereo)

***

### compression?

> `optional` **compression?**: [`CompressionInfo`](CompressionInfo.md) & `object`

Defined in: src/AudioStudio.types.ts:199

Information about compression if enabled, including the URI to the compressed file

#### Type Declaration

##### compressedFileUri

> **compressedFileUri**: `string`

URI to the compressed audio file

***

### fileUri

> **fileUri**: `string`

Defined in: src/AudioStudio.types.ts:181

URI to the file being recorded

***

### mimeType

> **mimeType**: `string`

Defined in: src/AudioStudio.types.ts:183

MIME type of the recording

***

### sampleRate?

> `optional` **sampleRate?**: [`SampleRate`](../type-aliases/SampleRate.md)

Defined in: src/AudioStudio.types.ts:189

Sample rate of the audio in Hz
