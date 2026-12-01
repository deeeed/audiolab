import assert from 'node:assert/strict'
import { test } from 'node:test'

import type { AudioDataEvent } from '@siteed/audio-studio'

import { createStreamCapture } from './streamCapture'

function event(compressionData?: string | Blob): AudioDataEvent {
    return {
        data: 'AAAA',
        position: 0,
        fileUri: 'file:///r.wav',
        eventDataSize: 3,
        totalSize: 3,
        ...(compressionData !== undefined && {
            compression: {
                data: compressionData,
                format: 'aac',
                bitrate: 128000,
                size: 0,
                mimeType: 'audio/aac',
            },
        }),
    }
}

test('keeps native chunks up to the cap, then records sizes and flags truncation', async () => {
    const { capture, onAudioStream } = createStreamCapture(8)
    await onAudioStream(event('QURUUw==')) // 8 chars, 5 bytes: kept
    await onAudioStream(event('QUJD')) // 4 chars, 3 bytes: over the cap
    await onAudioStream(event())

    assert.deepEqual(capture.events, [
        { eventDataSize: 3, dataLength: 4, compressionData: 'QURUUw==' },
        { eventDataSize: 3, dataLength: 4, compressionBytes: 3 },
        { eventDataSize: 3, dataLength: 4 },
    ])
    assert.equal(capture.truncated, true)
})

test('reports web Blobs by size without truncating', async () => {
    const { capture, onAudioStream } = createStreamCapture(1)
    await onAudioStream(event(new Blob(['opus'])))

    assert.deepEqual(capture.events, [{ eventDataSize: 3, dataLength: 4, compressionBytes: 4 }])
    assert.equal(capture.truncated, false)
})
