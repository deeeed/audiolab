[**@siteed/audio-studio**](../README.md)

***

[@siteed/audio-studio](../README.md) / startRecordingErrorCode

# Function: startRecordingErrorCode()

> **startRecordingErrorCode**(`error`): `"ALREADY_RECORDING"` \| `"RECORDING_STOPPING"` \| `"ONGOING_CALL"` \| `"FILE_CREATION_FAILED"` \| `"INVALID_SETTINGS"` \| `"INVALID_CONFIG"` \| `"PERMISSION_DENIED"` \| `"NOTIFICATION_PERMISSION_DENIED"` \| `"AUDIO_FOCUS_ERROR"` \| `"INITIALIZATION_FAILED"` \| `"BUFFER_SIZE_ERROR"` \| `"COMPRESSED_INIT_FAILED"` \| `"COMPRESSED_START_FAILED"` \| `"START_FAILED"` \| `"UNEXPECTED_ERROR"`

Defined in: [src/errors/StartRecordingError.ts:89](https://github.com/deeeed/audiolab/blob/%40siteed%2Faudio-studio%404.0.0/packages/audio-studio/src/errors/StartRecordingError.ts#L89)

Narrows an unknown rejection from `startRecording` to a typed code.

Anything unrecognised — including older native builds that still reject with a generic
code — becomes `START_FAILED`, so callers can switch exhaustively without a default
that silently swallows new reasons.

## Parameters

### error

`unknown`

## Returns

`"ALREADY_RECORDING"` \| `"RECORDING_STOPPING"` \| `"ONGOING_CALL"` \| `"FILE_CREATION_FAILED"` \| `"INVALID_SETTINGS"` \| `"INVALID_CONFIG"` \| `"PERMISSION_DENIED"` \| `"NOTIFICATION_PERMISSION_DENIED"` \| `"AUDIO_FOCUS_ERROR"` \| `"INITIALIZATION_FAILED"` \| `"BUFFER_SIZE_ERROR"` \| `"COMPRESSED_INIT_FAILED"` \| `"COMPRESSED_START_FAILED"` \| `"START_FAILED"` \| `"UNEXPECTED_ERROR"`
