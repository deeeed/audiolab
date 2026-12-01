[**@siteed/audio-studio**](../README.md)

***

[@siteed/audio-studio](../README.md) / UseAudioRecorderState

# Interface: UseAudioRecorderState

Defined in: src/AudioStudio.types.ts:755

## Properties

### analysisData?

> `optional` **analysisData?**: [`AudioAnalysis`](AudioAnalysis.md)

Defined in: src/AudioStudio.types.ts:819

Analysis data for the recording if processing was enabled

***

### compression?

> `optional` **compression?**: [`CompressionInfo`](CompressionInfo.md)

Defined in: src/AudioStudio.types.ts:813

Information about compression if enabled

***

### durationMs

> **durationMs**: `number`

Defined in: src/AudioStudio.types.ts:809

Duration of the current recording in milliseconds

***

### isPaused

> **isPaused**: `boolean`

Defined in: src/AudioStudio.types.ts:807

Indicates whether recording is in a paused state

***

### isRecording

> **isRecording**: `boolean`

Defined in: src/AudioStudio.types.ts:805

Indicates whether recording is currently active

***

### lastRecordingReason?

> `optional` **lastRecordingReason?**: [`RecordingStopReason`](../type-aliases/RecordingStopReason.md)

Defined in: src/AudioStudio.types.ts:821

Reason associated with the last completed recording

***

### maxDurationMs?

> `optional` **maxDurationMs?**: `number`

Defined in: src/AudioStudio.types.ts:815

Configured maximum active recording duration in milliseconds, if enabled

***

### maxDurationReached?

> `optional` **maxDurationReached?**: `boolean`

Defined in: src/AudioStudio.types.ts:817

Whether the current recording session has reached the configured maximum duration

***

### onMaxDurationReached?

> `optional` **onMaxDurationReached?**: (`_`) => `void`

Defined in: src/AudioStudio.types.ts:825

Optional callback invoked when maxDurationMs is reached

#### Parameters

##### \_

[`MaxDurationReachedEvent`](MaxDurationReachedEvent.md)

#### Returns

`void`

***

### onRecordingInterrupted?

> `optional` **onRecordingInterrupted?**: (`_`) => `void`

Defined in: src/AudioStudio.types.ts:823

Optional callback to handle recording interruptions

#### Parameters

##### \_

[`RecordingInterruptionEvent`](RecordingInterruptionEvent.md)

#### Returns

`void`

***

### onRecordingStopped?

> `optional` **onRecordingStopped?**: (`recording`, `reason`) => `void` \| `Promise`\<`void`\>

Defined in: src/AudioStudio.types.ts:827

Optional callback invoked when a recording fully stops

#### Parameters

##### recording

[`AudioRecording`](AudioRecording.md)

##### reason

[`RecordingStopReason`](../type-aliases/RecordingStopReason.md)

#### Returns

`void` \| `Promise`\<`void`\>

***

### pauseRecording

> **pauseRecording**: () => `Promise`\<`void`\>

Defined in: src/AudioStudio.types.ts:801

Pauses the current recording

#### Returns

`Promise`\<`void`\>

***

### prepareRecording

> **prepareRecording**: (`_`) => `Promise`\<`void`\>

Defined in: src/AudioStudio.types.ts:795

Prepares recording with the specified configuration without starting it.

This method eliminates the latency between calling startRecording and the actual recording beginning.
It pre-initializes all audio resources, requests permissions, and sets up audio sessions in advance,
allowing for true zero-latency recording start when startRecording is called later.

Technical benefits:
- Eliminates audio pipeline initialization delay (50-300ms depending on platform)
- Pre-allocates audio buffers to avoid memory allocation during recording start
- Initializes audio hardware in advance (particularly important on iOS)
- Requests and verifies permissions before the critical recording moment

Use this method when:
- You need zero-latency recording start (e.g., voice commands, musical applications)
- You're building time-sensitive applications where missing initial audio would be problematic
- You want to prepare resources during app initialization, screen loading, or preceding user interaction
- You need to ensure recording starts reliably and instantly on all platforms

#### Parameters

##### \_

[`RecordingConfig`](RecordingConfig.md)

#### Returns

`Promise`\<`void`\>

A promise that resolves when preparation is complete

#### Example

```ts
// Prepare during component mounting
useEffect(() => {
  prepareRecording({
    sampleRate: 44100,
    channels: 1,
    encoding: 'pcm_16bit',
  });
}, []);

// Later when user taps record button, it starts with zero latency
const handleRecordPress = () => startRecording({
  sampleRate: 44100,
  channels: 1,
  encoding: 'pcm_16bit',
});
```

***

### resumeRecording

> **resumeRecording**: () => `Promise`\<`void`\>

Defined in: src/AudioStudio.types.ts:803

Resumes a paused recording

#### Returns

`Promise`\<`void`\>

***

### size

> **size**: `number`

Defined in: src/AudioStudio.types.ts:811

Size of the recorded audio in bytes

***

### startRecording

> **startRecording**: (`_`) => `Promise`\<[`StartRecordingResult`](StartRecordingResult.md)\>

Defined in: src/AudioStudio.types.ts:797

Starts recording with the specified configuration

#### Parameters

##### \_

[`RecordingConfig`](RecordingConfig.md)

#### Returns

`Promise`\<[`StartRecordingResult`](StartRecordingResult.md)\>

***

### stopRecording

> **stopRecording**: () => `Promise`\<[`AudioRecording`](AudioRecording.md) \| `null`\>

Defined in: src/AudioStudio.types.ts:799

Stops the current recording and returns the recording data

#### Returns

`Promise`\<[`AudioRecording`](AudioRecording.md) \| `null`\>
