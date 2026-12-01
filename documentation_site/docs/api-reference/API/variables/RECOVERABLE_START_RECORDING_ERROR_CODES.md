[**@siteed/audio-studio**](../README.md)

***

[@siteed/audio-studio](../README.md) / RECOVERABLE\_START\_RECORDING\_ERROR\_CODES

# Variable: RECOVERABLE\_START\_RECORDING\_ERROR\_CODES

> `const` **RECOVERABLE\_START\_RECORDING\_ERROR\_CODES**: readonly \[`"ONGOING_CALL"`, `"ALREADY_RECORDING"`, `"RECORDING_STOPPING"`, `"AUDIO_FOCUS_ERROR"`, `"PERMISSION_DENIED"`, `"NOTIFICATION_PERMISSION_DENIED"`\]

Defined in: [src/errors/StartRecordingError.ts:61](https://github.com/deeeed/audiolab/blob/%40siteed%2Faudio-studio%404.0.0/packages/audio-studio/src/errors/StartRecordingError.ts#L61)

Codes worth retrying once the blocking condition clears.

Permission denials are included because retrying is meaningful after the user grants
access; the caller decides when that is.
