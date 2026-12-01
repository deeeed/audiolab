[**@siteed/audio-studio**](../README.md)

***

[@siteed/audio-studio](../README.md) / addRecordingErrorListener

# Function: addRecordingErrorListener()

> **addRecordingErrorListener**(`listener`): `EventSubscription`

Defined in: [src/events.ts:123](https://github.com/deeeed/audiolab/blob/%40siteed%2Faudio-studio%404.0.0/packages/audio-studio/src/events.ts#L123)

Recording errors reported by the recorder (native, and on web a lost compressed file).

This is the existing generic iOS `error` event, which had no typed subscription until
now — so a failure that does not reject a call was effectively unobservable. That
mattered for #420: when the primary WAV stops accepting writes the compressed output
keeps going, and a caller relying on the WAV for crash recovery had no signal.

The event is not limited to that case, and the severity varies. It currently carries:
- a primary WAV that stopped and could not be recovered — recording continues, and any
  compressed output is unaffected
- a compressed recorder that failed to complete or hit an encode error — that output is
  finished
- a failed auto-resume or resume after an interruption
- input hardware reporting an unusable format, so no tap was installed — this happens on
  resume, device switching and foreground recovery as well as on prepare/start
- prepare/start refused during an active phone call

During prepare/start, either of those last two also accompanies the rejected call, so
handling both surfaces the same failure twice.

There is no machine-readable discriminator; `message` is prose and its wording is not a
stable API. Do not branch on it, and note there is no state to poll in response either —
`status()` reports whether recording is running, not whether an output is still healthy.
Until the event carries a code, the practical use is logging and telemetry: surfacing
that something degraded, not deciding what.

iOS and Android emit it, but not for the same failures — the underlying APIs fail in
different places (#447). Web emits it only when the compressed (Opus) recorder has not
stopped 2 s after a stop: the compressed file is dropped, and the stop rejects if it was
the only output. Android reports: the AudioRecord leaving its initialized state
mid-recording, a read returning an error code, the primary WAV failing to flush, and the
recording loop dying. It reports at most one event per uninterrupted failure episode
per kind, so a persistent read fault cannot swallow an unrelated flush failure that
follows it. The read-failure latch re-arms once audio flows again, so a fault that
recurs after recovery is reported again. Either way the count of events is not a count
of failed buffers.

Treat silence on either platform as "nothing was reported", not as "recording is
healthy": neither platform emits for every way a recording can go wrong.

## Parameters

### listener

(`event`) => `void`

## Returns

`EventSubscription`
