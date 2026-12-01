[**@siteed/audio-studio**](../README.md)

***

[@siteed/audio-studio](../README.md) / MaxDurationReachedEvent

# Interface: MaxDurationReachedEvent

Defined in: [src/AudioStudio.types.ts:207](https://github.com/deeeed/audiolab/blob/%40siteed%2Faudio-studio%404.0.0/packages/audio-studio/src/AudioStudio.types.ts#L207)

## Properties

### autoStopped

> **autoStopped**: `boolean`

Defined in: [src/AudioStudio.types.ts:217](https://github.com/deeeed/audiolab/blob/%40siteed%2Faudio-studio%404.0.0/packages/audio-studio/src/AudioStudio.types.ts#L217)

Whether the recorder was configured to stop automatically after this event

***

### durationMs

> **durationMs**: `number`

Defined in: [src/AudioStudio.types.ts:209](https://github.com/deeeed/audiolab/blob/%40siteed%2Faudio-studio%404.0.0/packages/audio-studio/src/AudioStudio.types.ts#L209)

Active recording duration that triggered the event, in milliseconds

***

### maxDurationMs

> **maxDurationMs**: `number`

Defined in: [src/AudioStudio.types.ts:211](https://github.com/deeeed/audiolab/blob/%40siteed%2Faudio-studio%404.0.0/packages/audio-studio/src/AudioStudio.types.ts#L211)

Configured active recording duration limit, in milliseconds

***

### overrunMs

> **overrunMs**: `number`

Defined in: [src/AudioStudio.types.ts:213](https://github.com/deeeed/audiolab/blob/%40siteed%2Faudio-studio%404.0.0/packages/audio-studio/src/AudioStudio.types.ts#L213)

Amount by which timer delivery exceeded the limit, in milliseconds

***

### streamUuid?

> `optional` **streamUuid?**: `string`

Defined in: [src/AudioStudio.types.ts:215](https://github.com/deeeed/audiolab/blob/%40siteed%2Faudio-studio%404.0.0/packages/audio-studio/src/AudioStudio.types.ts#L215)

Active stream identifier when available
