[**@siteed/audio-studio**](../README.md)

***

[@siteed/audio-studio](../README.md) / MaxDurationReachedEvent

# Interface: MaxDurationReachedEvent

Defined in: src/AudioStudio.types.ts:205

## Properties

### autoStopped

> **autoStopped**: `boolean`

Defined in: src/AudioStudio.types.ts:215

Whether the recorder was configured to stop automatically after this event

***

### durationMs

> **durationMs**: `number`

Defined in: src/AudioStudio.types.ts:207

Active recording duration that triggered the event, in milliseconds

***

### maxDurationMs

> **maxDurationMs**: `number`

Defined in: src/AudioStudio.types.ts:209

Configured active recording duration limit, in milliseconds

***

### overrunMs

> **overrunMs**: `number`

Defined in: src/AudioStudio.types.ts:211

Amount by which timer delivery exceeded the limit, in milliseconds

***

### streamUuid?

> `optional` **streamUuid?**: `string`

Defined in: src/AudioStudio.types.ts:213

Active stream identifier when available
