[**@siteed/audio-studio**](../README.md)

***

[@siteed/audio-studio](../README.md) / START\_RECORDING\_ERROR\_CODES

# Variable: START\_RECORDING\_ERROR\_CODES

> `const` **START\_RECORDING\_ERROR\_CODES**: readonly \[`"ALREADY_RECORDING"`, `"RECORDING_STOPPING"`, `"ONGOING_CALL"`, `"FILE_CREATION_FAILED"`, `"INVALID_SETTINGS"`, `"INVALID_CONFIG"`, `"PERMISSION_DENIED"`, `"NOTIFICATION_PERMISSION_DENIED"`, `"AUDIO_FOCUS_ERROR"`, `"INITIALIZATION_FAILED"`, `"BUFFER_SIZE_ERROR"`, `"COMPRESSED_INIT_FAILED"`, `"COMPRESSED_START_FAILED"`, `"START_FAILED"`, `"UNEXPECTED_ERROR"`\]

Defined in: [src/errors/StartRecordingError.ts:34](https://github.com/deeeed/audiolab/blob/%40siteed%2Faudio-studio%404.0.0/packages/audio-studio/src/errors/StartRecordingError.ts#L34)

Every code the native layers can reject `startRecording` with.

Single source of truth: the union, the runtime guard, and the tests all derive from
this list. An earlier version maintained the union and a separate `Set` by hand, and a
test claiming to cover "every documented code" passed while four real codes were
missing from both.

 - `ALREADY_RECORDING`            a recording is already running
 - `RECORDING_STOPPING`           the previous recording is still stopping (Android)
 - `ONGOING_CALL`                 a phone call is active
 - `FILE_CREATION_FAILED`         the output file could not be created or opened
 - `INVALID_SETTINGS`             settings were rejected during validation (iOS)
 - `INVALID_CONFIG`               config was rejected during validation (Android)
 - `PERMISSION_DENIED`            microphone permission was not granted
 - `NOTIFICATION_PERMISSION_DENIED` notification permission was not granted (Android)
 - `AUDIO_FOCUS_ERROR`            audio focus could not be obtained (Android)
 - `INITIALIZATION_FAILED`        no supported audio format for the request (Android)
 - `BUFFER_SIZE_ERROR`            no usable buffer size (Android)
 - `COMPRESSED_INIT_FAILED`       the compressed recorder would not initialise (Android)
 - `COMPRESSED_START_FAILED`      the compressed recorder would not start (Android)
 - `START_FAILED`                 no more specific reason is available
 - `UNEXPECTED_ERROR`             an unexpected error escaped the native layer
