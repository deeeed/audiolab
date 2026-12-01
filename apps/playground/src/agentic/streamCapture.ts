import type { AudioDataEvent } from '@siteed/audio-studio'

/** One onAudioStream callback, as recorded by startRecording({ captureStream: true }). */
export interface AgenticStreamEvent {
    eventDataSize: number
    dataLength: number
    /** Base64 compressed chunk on native, kept until the capture cap is reached. */
    compressionData?: string
    /** Compressed size in bytes: web Blobs, and native chunks past the cap. */
    compressionBytes?: number
}

export interface AgenticStreamCapture {
    events: AgenticStreamEvent[]
    /** Set once chunks stop being kept, so a partial capture is never read as complete. */
    truncated: boolean
}

/** About 3 MB of compressed audio, a few minutes at 128 kbps. */
export const STREAM_CAPTURE_MAX_BASE64_CHARS = 4_000_000

export function createStreamCapture(maxBase64Chars: number = STREAM_CAPTURE_MAX_BASE64_CHARS) {
    const capture: AgenticStreamCapture = { events: [], truncated: false }
    let keptChars = 0
    const onAudioStream = async (event: AudioDataEvent) => {
        const compressed = event.compression?.data
        const entry: AgenticStreamEvent = {
            eventDataSize: event.eventDataSize,
            dataLength: event.data.length,
        }
        if (typeof compressed === 'string') {
            if (keptChars + compressed.length <= maxBase64Chars) {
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

function base64ByteLength(base64: string): number {
    const padding = base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0
    return (base64.length * 3) / 4 - padding
}
