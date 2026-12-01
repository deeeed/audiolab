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
        }
        capture.events.push(entry)
    }
    return { capture, onAudioStream }
}

/**
 * Owns bridge-started recordings. useAudioRecorder replaces its onAudioStream
 * before native rejects a duplicate start, so a second start must be refused
 * here. Recorder state can't vouch for the window between the start call and
 * the state reporting a recording, so the starter claims that window itself,
 * synchronously. Once the state reports busy it is the authority again: a
 * stop that clears it, failed or not, frees the starter. release() and stop()
 * cover a recording that ends before the state ever reported it. Only the
 * pending start settles its own claim.
 */
export function createCapturedRecordingStarter(isBusy: () => boolean) {
    let claim: 'none' | 'pending' | 'awaitingState' = 'none'
    let busySeenWhilePending = false
    let current = emptyStreamCapture()
    // A function, so TypeScript re-reads claim after an await instead of
    // keeping a narrowed value; a start can claim while a stop is in flight.
    const startPending = () => claim === 'pending'
    return {
        getCapture: () => current,
        /** Feed every recorder state update. */
        observe: (busy: boolean) => {
            if (!busy) return
            if (claim === 'pending') busySeenWhilePending = true
            else if (claim === 'awaitingState') claim = 'none'
        },
        /** Call when the recording has stopped. A pending start keeps its claim. */
        release: () => {
            if (!startPending()) claim = 'none'
        },
        /**
         * Stops through the bridge. Refused while a start is pending: the hook
         * would clear the stream callback the pending start is about to own,
         * and only that start may settle its claim.
         */
        async stop<R>(stop: () => Promise<R>): Promise<R | { error: 'START_PENDING' }> {
            if (startPending()) return { error: 'START_PENDING' }
            try {
                return await stop()
            } finally {
                if (!startPending()) claim = 'none'
            }
        },
        async start<R>(
            captureStream: boolean,
            start: (onAudioStream?: (event: StreamCaptureEvent) => Promise<void>) => Promise<R>,
        ): Promise<R | { error: 'ALREADY_RECORDING' }> {
            if (claim !== 'none' || isBusy()) return { error: 'ALREADY_RECORDING' }
            claim = 'pending'
            busySeenWhilePending = false
            const capture = captureStream ? createStreamCapture() : undefined
            try {
                const result = await start(capture?.onAudioStream)
                current = capture?.capture ?? emptyStreamCapture()
                claim = busySeenWhilePending || isBusy() ? 'none' : 'awaitingState'
                return result
            } catch (e) {
                current = emptyStreamCapture()
                claim = 'none'
                throw e
            }
        },
    }
}

function base64ByteLength(base64: string): number {
    const padding = base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0
    return (base64.length * 3) / 4 - padding
}
