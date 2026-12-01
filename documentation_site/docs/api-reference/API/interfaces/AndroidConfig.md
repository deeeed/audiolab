[**@siteed/audio-studio**](../README.md)

***

[@siteed/audio-studio](../README.md) / AndroidConfig

# Interface: AndroidConfig

Defined in: [src/AudioStudio.types.ts:286](https://github.com/deeeed/audiolab/blob/%40siteed%2Faudio-studio%404.0.0/packages/audio-studio/src/AudioStudio.types.ts#L286)

Android platform specific configuration options

## Properties

### audioFocusStrategy?

> `optional` **audioFocusStrategy?**: `"none"` \| `"background"` \| `"interactive"` \| `"communication"`

Defined in: [src/AudioStudio.types.ts:297](https://github.com/deeeed/audiolab/blob/%40siteed%2Faudio-studio%404.0.0/packages/audio-studio/src/AudioStudio.types.ts#L297)

Audio focus strategy for handling interruptions and background behavior

- `'background'`: Continue recording when app loses focus (voice recorders, transcription apps)
- `'interactive'`: Pause when losing focus, resume when gaining (music apps, games)
- `'communication'`: Maintain priority for real-time communication (video calls, voice chat)
- `'none'`: No automatic audio focus management (custom handling)

#### Default

```ts
'background' when keepAwake=true, 'interactive' otherwise
```

***

### audioSource?

> `optional` **audioSource?**: `"mic"` \| `"voiceRecognition"` \| `"unprocessed"` \| `"auto"`

Defined in: [src/AudioStudio.types.ts:324](https://github.com/deeeed/audiolab/blob/%40siteed%2Faudio-studio%404.0.0/packages/audio-studio/src/AudioStudio.types.ts#L324)

Which `MediaRecorder.AudioSource` to capture from.

The default `'mic'` may receive OEM voice processing — noise suppression, AGC, and
on some devices an "AI voice enhancement" pass. What is applied varies by vendor. That is usually what you want for voice
memos, and usually what you do not want for speech-to-text, acoustic analysis, or
anything measuring the signal itself. This is the Android counterpart to
`ios.audioSession.mode: 'measurement'`.

- `'mic'`: the device's primary microphone, with whatever processing the OEM applies
- `'voiceRecognition'`: tuned for ASR; usually skips AGC and aggressive noise suppression
- `'unprocessed'`: raw capture with no processing. Requires hardware support —
  Android treats it as `DEFAULT` on devices without it, so support is checked via
  `PROPERTY_SUPPORT_AUDIO_SOURCE_UNPROCESSED` and falls back to `'mic'`
- `'auto'`: `'unprocessed'` where supported, otherwise `'voiceRecognition'`

Only `'unprocessed'` can fall back; `'mic'` and `'voiceRecognition'` are available
everywhere. Because `'auto'` resolves per device, prefer an explicit value when you
need consistent behaviour across a fleet.

The resolved source is reported on the recording result as `androidAudioSource`, so
you can tell whether a fallback happened rather than assuming the request was honoured.

#### Default

```ts
'mic'
```
