[**@siteed/audio-studio**](../README.md)

***

[@siteed/audio-studio](../README.md) / TrimProgressEvent

# Interface: TrimProgressEvent

Defined in: src/AudioStudio.types.ts:836

Represents an event emitted during the trimming process to report progress.

## Properties

### bytesProcessed?

> `optional` **bytesProcessed?**: `number`

Defined in: src/AudioStudio.types.ts:845

The number of bytes that have been processed so far. This is optional and may not be provided in all implementations.

***

### progress

> **progress**: `number`

Defined in: src/AudioStudio.types.ts:840

The percentage of the trimming process that has been completed, ranging from 0 to 100.

***

### totalBytes?

> `optional` **totalBytes?**: `number`

Defined in: src/AudioStudio.types.ts:850

The total number of bytes to process. This is optional and may not be provided in all implementations.
