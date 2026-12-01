[**@siteed/audio-studio**](../README.md)

***

[@siteed/audio-studio](../README.md) / mapExtractionError

# Function: mapExtractionError()

> **mapExtractionError**(`err`, `fileUri?`): [`AudioExtractionError`](../classes/AudioExtractionError.md)

Defined in: src/errors/AudioExtractionError.ts:111

Map a thrown native/JS value into an AudioExtractionError with a stable code.
Heuristics inspect message text and known native error codes.

## Parameters

### err

`unknown`

### fileUri?

`string`

## Returns

[`AudioExtractionError`](../classes/AudioExtractionError.md)
