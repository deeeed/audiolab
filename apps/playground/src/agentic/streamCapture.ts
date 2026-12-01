/** The fields of an onAudioStream event the capture reads. AudioDataEvent satisfies it. */
export interface StreamCaptureEvent {
    eventDataSize: number
    data: { length: number }
    compression?: { data?: string | Blob }
}

/** One onAudioStream callback, as recorded by startRecording({ captureStream: true }). */
export interface AgenticStreamEvent {
    eventDataSize: number
    dataLength: number
    /** Base64 compressed chunk on native, kept until the capture is truncated. */
    compressionData?: string
    /** Compressed size in bytes: web Blobs, and native chunks after truncation. */
    compressionBytes?: number
    /** The web chunk itself, kept so a check can compare its bytes with the file. */
    compressionBlob?: Blob
}

export interface AgenticStreamCapture {
    events: AgenticStreamEvent[]
    /** Set once anything stops being kept, so a partial capture is never read as complete. */
    truncated: boolean
    /** Events past the row cap, counted but not stored. */
    droppedEvents: number
}

export interface StreamCaptureLimits {
    /** About 3 MB of compressed audio, a few minutes at 128 kbps. */
    maxBase64Chars: number
    maxEvents: number
}

export const STREAM_CAPTURE_LIMITS: StreamCaptureLimits = {
    maxBase64Chars: 4_000_000,
    maxEvents: 10_000,
}

export function emptyStreamCapture(): AgenticStreamCapture {
    return { events: [], truncated: false, droppedEvents: 0 }
}

export function createStreamCapture(limits: StreamCaptureLimits = STREAM_CAPTURE_LIMITS) {
    const capture = emptyStreamCapture()
    let keptChars = 0
    const onAudioStream = async (event: StreamCaptureEvent) => {
        if (capture.events.length >= limits.maxEvents) {
            capture.truncated = true
            capture.droppedEvents++
            return
        }
        const compressed = event.compression?.data
        const entry: AgenticStreamEvent = {
            eventDataSize: event.eventDataSize,
            dataLength: event.data.length,
        }
        if (typeof compressed === 'string') {
            // Once one chunk is cut, later ones are cut too, even if smaller,
            // so the kept chunks are always a contiguous prefix.
            if (!capture.truncated && keptChars + compressed.length <= limits.maxBase64Chars) {
                keptChars += compressed.length
                entry.compressionData = compressed
            } else {
                capture.truncated = true
                entry.compressionBytes = base64ByteLength(compressed)
            }
        } else if (compressed) {
            entry.compressionBytes = compressed.size
            entry.compressionBlob = compressed
        }
        capture.events.push(entry)
    }
    return { capture, onAudioStream }
}

/**
 * Owns bridge-started recordings. useAudioRecorder replaces its onAudioStream
 * on start and clears it on stop, even when native later rejects either call,
 * so overlapping bridge calls can strand a recording without its callback.
 * The bridge therefore runs one start or stop at a time and refuses the rest.
 *
 * Between calls, recorder state says whether a recording is running. It lags
 * a just-resolved start, so the starter vouches for that start until the state
 * reports busy, the recording stops, or a stop settles.
 */
export function createCapturedRecordingStarter(isBusy: () => boolean) {
    let inFlight: 'start' | 'stop' | null = null
    let awaitingState = false
    let busySeenDuringStart = false
    let current = emptyStreamCapture()
    const busyError = () =>
        ({ error: inFlight === 'stop' ? 'STOP_PENDING' : 'START_PENDING' }) as const
    return {
        getCapture: () => current,
        /** Feed every recorder state update. */
        observe: (busy: boolean) => {
            if (!busy) return
            if (inFlight === 'start') busySeenDuringStart = true
            else awaitingState = false
        },
        /** Call when the recording has stopped. */
        release: () => {
            awaitingState = false
        },
        async start<R>(
            captureStream: boolean,
            start: (onAudioStream?: (event: StreamCaptureEvent) => Promise<void>) => Promise<R>,
        ): Promise<R | { error: 'ALREADY_RECORDING' | 'START_PENDING' | 'STOP_PENDING' }> {
            if (inFlight) return busyError()
            if (awaitingState || isBusy()) return { error: 'ALREADY_RECORDING' }
            inFlight = 'start'
            busySeenDuringStart = false
            const capture = captureStream ? createStreamCapture() : undefined
            try {
                const result = await start(capture?.onAudioStream)
                current = capture?.capture ?? emptyStreamCapture()
                awaitingState = !busySeenDuringStart && !isBusy()
                return result
            } catch (e) {
                current = emptyStreamCapture()
                throw e
            } finally {
                inFlight = null
            }
        },
        async stop<R>(
            stop: () => Promise<R>,
        ): Promise<R | { error: 'START_PENDING' | 'STOP_PENDING' }> {
            if (inFlight) return busyError()
            inFlight = 'stop'
            try {
                return await stop()
            } finally {
                inFlight = null
                awaitingState = false
            }
        },
    }
}

function base64ByteLength(base64: string): number {
    const padding = base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0
    return (base64.length * 3) / 4 - padding
}
