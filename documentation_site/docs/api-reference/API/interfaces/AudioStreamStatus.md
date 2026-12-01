[**@siteed/audio-studio**](../README.md)

***

[@siteed/audio-studio](../README.md) / AudioStreamStatus

# Interface: AudioStreamStatus

Defined in: src/AudioStudio.types.ts:22

## Properties

### compression?

> `optional` **compression?**: [`CompressionInfo`](CompressionInfo.md)

Defined in: src/AudioStudio.types.ts:38

Information about audio compression if enabled

***

### durationMs

> **durationMs**: `number`

Defined in: src/AudioStudio.types.ts:28

Duration of the current recording in milliseconds

***

### interval

> **interval**: `number`

Defined in: src/AudioStudio.types.ts:32

Interval in milliseconds at which recording data is emitted

***

### intervalAnalysis

> **intervalAnalysis**: `number`

Defined in: src/AudioStudio.types.ts:34

Interval in milliseconds at which analysis data is emitted

***

### isPaused

> **isPaused**: `boolean`

Defined in: src/AudioStudio.types.ts:26

Indicates whether recording is in a paused state

***

### isRecording

> **isRecording**: `boolean`

Defined in: src/AudioStudio.types.ts:24

Indicates whether audio recording is currently active

***

### maxDurationMs?

> `optional` **maxDurationMs?**: `number`

Defined in: src/AudioStudio.types.ts:40

Configured maximum active recording duration in milliseconds, if enabled

***

### maxDurationReached?

> `optional` **maxDurationReached?**: `boolean`

Defined in: src/AudioStudio.types.ts:42

Whether the current recording session has reached the configured maximum duration

***

### mimeType

> **mimeType**: `string`

Defined in: src/AudioStudio.types.ts:36

MIME type of the recorded audio (e.g., 'audio/wav')

***

### size

> **size**: `number`

Defined in: src/AudioStudio.types.ts:30

Size of the recorded audio data in bytes
