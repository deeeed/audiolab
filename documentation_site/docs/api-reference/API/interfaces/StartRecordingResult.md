[**@siteed/audio-studio**](../README.md)

***

[@siteed/audio-studio](../README.md) / StartRecordingResult

# Interface: StartRecordingResult

Defined in: [src/AudioStudio.types.ts:179](https://github.com/deeeed/audiolab/blob/%40siteed%2Faudio-studio%404.0.0/packages/audio-studio/src/AudioStudio.types.ts#L179)

## Properties

### androidAudioSource?

> `optional` **androidAudioSource?**: `"mic"` \| `"voiceRecognition"` \| `"unprocessed"`

Defined in: [src/AudioStudio.types.ts:197](https://github.com/deeeed/audiolab/blob/%40siteed%2Faudio-studio%404.0.0/packages/audio-studio/src/AudioStudio.types.ts#L197)

The `MediaRecorder.AudioSource` recording actually opened. Android only.

May differ from `android.audioSource` when the request could not be honoured — for
example `'unprocessed'` on a device that does not support it falls back to `'mic'`.
Check this rather than assuming the requested source was used.

***

### bitDepth?

> `optional` **bitDepth?**: [`BitDepth`](../type-aliases/BitDepth.md)

Defined in: [src/AudioStudio.types.ts:187](https://github.com/deeeed/audiolab/blob/%40siteed%2Faudio-studio%404.0.0/packages/audio-studio/src/AudioStudio.types.ts#L187)

Bit depth of the audio (8, 16, or 32 bits)

***

### channels?

> `optional` **channels?**: `number`

Defined in: [src/AudioStudio.types.ts:185](https://github.com/deeeed/audiolab/blob/%40siteed%2Faudio-studio%404.0.0/packages/audio-studio/src/AudioStudio.types.ts#L185)

Number of audio channels (1 for mono, 2 for stereo)

***

### compression?

> `optional` **compression?**: [`CompressionInfo`](CompressionInfo.md) & `object`

Defined in: [src/AudioStudio.types.ts:201](https://github.com/deeeed/audiolab/blob/%40siteed%2Faudio-studio%404.0.0/packages/audio-studio/src/AudioStudio.types.ts#L201)

Information about compression if enabled, including the URI to the compressed file

#### Type Declaration

##### compressedFileUri

> **compressedFileUri**: `string`

URI to the compressed audio file

***

### fileUri

> **fileUri**: `string`

Defined in: [src/AudioStudio.types.ts:181](https://github.com/deeeed/audiolab/blob/%40siteed%2Faudio-studio%404.0.0/packages/audio-studio/src/AudioStudio.types.ts#L181)

URI to the file being recorded

***

### mimeType

> **mimeType**: `string`

Defined in: [src/AudioStudio.types.ts:183](https://github.com/deeeed/audiolab/blob/%40siteed%2Faudio-studio%404.0.0/packages/audio-studio/src/AudioStudio.types.ts#L183)

MIME type of the recording

***

### sampleRate?

> `optional` **sampleRate?**: [`SampleRate`](../type-aliases/SampleRate.md)

Defined in: [src/AudioStudio.types.ts:189](https://github.com/deeeed/audiolab/blob/%40siteed%2Faudio-studio%404.0.0/packages/audio-studio/src/AudioStudio.types.ts#L189)

Sample rate of the audio in Hz

***

### streamUuid?

> `optional` **streamUuid?**: `string`

Defined in: [src/AudioStudio.types.ts:199](https://github.com/deeeed/audiolab/blob/%40siteed%2Faudio-studio%404.0.0/packages/audio-studio/src/AudioStudio.types.ts#L199)

The id this take's audio events carry as `streamUuid`. iOS and Android.
