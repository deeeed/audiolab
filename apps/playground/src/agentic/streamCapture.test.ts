import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
    createCapturedRecordingStarter,
    createStreamCapture,
    type StreamCaptureEvent,
} from './streamCapture'

function event(compressionData?: string | Blob): StreamCaptureEvent {
    return {
        data: 'AAAA',
        eventDataSize: 3,
        ...(compressionData !== undefined && {
            compression: { data: compressionData },
        }),
    }
}

test('cuts native chunks at the cap and keeps cutting smaller ones after it', async () => {
    const { capture, onAudioStream } = createStreamCapture({
        maxBase64Chars: 8,
        maxEvents: 10,
    })
    await onAudioStream(event('QUJD')) // 4 chars, 3 bytes: kept
    await onAudioStream(event('QURUUw==')) // 4 + 8 > 8: cut
    await onAudioStream(event('QQ==')) // 4 + 4 would fit, but follows a cut
    await onAudioStream(event())

    assert.deepEqual(capture.events, [
        { eventDataSize: 3, dataLength: 4, compressionData: 'QUJD' },
        { eventDataSize: 3, dataLength: 4, compressionBytes: 4 },
        { eventDataSize: 3, dataLength: 4, compressionBytes: 1 },
        { eventDataSize: 3, dataLength: 4 },
    ])
    assert.equal(capture.truncated, true)
})

test('reports web Blobs by size, and counts rows past the cap without storing them', async () => {
    const { capture, onAudioStream } = createStreamCapture({
        maxBase64Chars: 1,
        maxEvents: 1,
    })
    const blob = new Blob(['opus'])
    await onAudioStream(event(blob))
    assert.deepEqual(capture.events, [
        { eventDataSize: 3, dataLength: 4, compressionBytes: 4, compressionBlob: blob },
    ])
    assert.equal(capture.events[0].compressionBlob, blob)
    assert.equal(capture.truncated, false)

    await onAudioStream(event(new Blob(['opus'])))
    assert.equal(capture.events.length, 1)
    assert.equal(capture.truncated, true)
    assert.equal(capture.droppedEvents, 1)
})

test('a retry during a pending start is refused and the accepted recording keeps its capture', async () => {
    // Stands in for useAudioRecorder: every start replaces the callback the
    // running recording delivers to, as the hook's ref does.
    let hookCallback: ((e: StreamCaptureEvent) => Promise<void>) | undefined
    let finishFirstStart!: () => void
    const starter = createCapturedRecordingStarter(() => false)

    const first = starter.start(true, (onAudioStream) => {
        hookCallback = onAudioStream
        return new Promise<string>((resolve) => {
            finishFirstStart = () => resolve('started')
        })
    })
    const retry = await starter.start(true, async (onAudioStream) => {
        hookCallback = onAudioStream
        return 'second'
    })
    assert.deepEqual(retry, { error: 'START_PENDING' })

    finishFirstStart()
    assert.equal(await first, 'started')
    await hookCallback!(event('QUJD'))
    assert.deepEqual(starter.getCapture().events, [
        { eventDataSize: 3, dataLength: 4, compressionData: 'QUJD' },
    ])

    starter.release()
    assert.equal(await starter.start(false, async () => 'next'), 'next')
})

test('a failed start releases the claim and clears the previous capture', async () => {
    const starter = createCapturedRecordingStarter(() => false)
    let deliver: ((e: StreamCaptureEvent) => Promise<void>) | undefined
    await starter.start(true, async (onAudioStream) => {
        deliver = onAudioStream
    })
    await deliver!(event('QUJD'))
    starter.release()

    await assert.rejects(
        starter.start(true, async () => {
            throw new Error('permission denied')
        }),
    )
    assert.deepEqual(starter.getCapture().events, [])
    assert.equal(await starter.start(false, async () => 'ok'), 'ok')
})

test('a stop that fails but clears recorder state frees the starter', async () => {
    let busy = false
    const starter = createCapturedRecordingStarter(() => busy)
    await starter.start(false, async () => 'started')

    // State has not reported the recording yet: still claimed.
    assert.deepEqual(await starter.start(false, async () => 'early'), {
        error: 'ALREADY_RECORDING',
    })

    busy = true
    starter.observe(true)
    assert.deepEqual(await starter.start(false, async () => 'busy'), {
        error: 'ALREADY_RECORDING',
    })

    // The hook rejects the stop but clears its state; no stopped callback runs
    // and nothing calls release().
    busy = false
    starter.observe(false)
    assert.equal(await starter.start(false, async () => 'restarted'), 'restarted')
})

test('a stop during a pending start is refused and the start keeps its claim', async () => {
    let hookCallback: ((e: StreamCaptureEvent) => Promise<void>) | undefined
    let finishFirstStart!: () => void
    let hookStops = 0
    const starter = createCapturedRecordingStarter(() => false)

    const first = starter.start(true, (onAudioStream) => {
        hookCallback = onAudioStream
        return new Promise<string>((resolve) => {
            finishFirstStart = () => resolve('started')
        })
    })
    const stop = await starter.stop(async () => {
        hookStops++
        hookCallback = undefined // the hook clears its callback on stop
    })
    assert.deepEqual(stop, { error: 'START_PENDING' })
    assert.equal(hookStops, 0)

    starter.release() // a stray stopped callback does not free a pending start
    assert.deepEqual(await starter.start(true, async () => 'retry'), {
        error: 'START_PENDING',
    })

    finishFirstStart()
    assert.equal(await first, 'started')
    await hookCallback!(event('QUJD'))
    assert.deepEqual(starter.getCapture().events, [
        { eventDataSize: 3, dataLength: 4, compressionData: 'QUJD' },
    ])

    assert.equal(await starter.stop(async () => 'stopped'), 'stopped')
    assert.equal(await starter.start(false, async () => 'next'), 'next')
})

test('a start during an in-flight stop is refused, so the stop cannot clear its callback', async () => {
    // Stands in for useAudioRecorder: start installs the callback, stop clears
    // it, even when native then rejects the stop.
    let hookCallback: ((e: StreamCaptureEvent) => Promise<void>) | undefined
    let rejectStop!: (e: Error) => void
    const starter = createCapturedRecordingStarter(() => false)

    const stop = starter.stop(
        () =>
            new Promise<void>((_resolve, reject) => {
                hookCallback = undefined
                rejectStop = reject
            }),
    )
    assert.deepEqual(
        await starter.start(true, async (onAudioStream) => {
            hookCallback = onAudioStream
        }),
        { error: 'STOP_PENDING' },
    )
    assert.deepEqual(await starter.stop(async () => 'again'), {
        error: 'STOP_PENDING',
    })

    rejectStop(new Error('not recording'))
    await assert.rejects(stop)

    await starter.start(true, async (onAudioStream) => {
        hookCallback = onAudioStream
    })
    await hookCallback!(event('QUJD'))
    assert.deepEqual(starter.getCapture().events, [
        { eventDataSize: 3, dataLength: 4, compressionData: 'QUJD' },
    ])
})
