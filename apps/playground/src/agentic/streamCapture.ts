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
 * here, synchronously, including while the first is still in flight and before
 * React state reports isRecording.
 */
export function createCapturedRecordingStarter(isBusy: () => boolean) {
    let claimed = false
    let current = emptyStreamCapture()
    return {
        getCapture: () => current,
        /** Call when the bridge-started recording has stopped. */
        release: () => {
            claimed = false
        },
        async start<R>(
            captureStream: boolean,
            start: (onAudioStream?: (event: StreamCaptureEvent) => Promise<void>) => Promise<R>,
        ): Promise<R | { error: 'ALREADY_RECORDING' }> {
            if (claimed || isBusy()) return { error: 'ALREADY_RECORDING' }
            claimed = true
            const capture = captureStream ? createStreamCapture() : undefined
            try {
                const result = await start(capture?.onAudioStream)
                current = capture?.capture ?? emptyStreamCapture()
                return result
            } catch (e) {
                claimed = false
                throw e
            }
        },
    }
}

function base64ByteLength(base64: string): number {
    const padding = base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0
    return (base64.length * 3) / 4 - padding
}
