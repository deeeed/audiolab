import React from 'react'
import TestRenderer, { act } from 'react-test-renderer'

import type {
    AudioDataEvent,
    AudioRecording,
    RecordingConfig,
    StartRecordingResult,
} from '../AudioStudio.types'
import type { AudioEventPayload } from '../events'
import { useAudioRecorder, UseAudioRecorderState } from '../useAudioRecorder'

// React 19 warns about updates outside act() unless the environment opts in.
const actEnvironment = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
actEnvironment.IS_REACT_ACT_ENVIRONMENT = true

// The hook reads Platform.OS at call time, so each suite sets it in
// beforeEach. Both modules share one Platform object.
jest.mock('expo-modules-core', () => ({ Platform: { OS: 'ios' } }))
jest.mock('react-native', () => jest.requireMock('expo-modules-core'))

function setPlatform(os: 'ios' | 'web') {
    jest.requireMock<{ Platform: { OS: string } }>(
        'expo-modules-core'
    ).Platform.OS = os
}

// Native code uses the module object; web calls the export as a factory that
// returns the recorder. One callable object with the methods serves both.
jest.mock('../AudioStudioModule', () => {
    const recorder = {
        startRecording: jest.fn(async () => ({
            fileUri: 'file:///recording.wav',
            mimeType: 'audio/wav',
            compression: {
                compressedFileUri: 'file:///recording.aac',
                mimeType: 'audio/aac',
                bitrate: 128000,
                format: 'aac',
                size: 0,
            },
        })),
        stopRecording: jest.fn(async () => ({
            fileUri: 'file:///recording.wav',
            filename: 'recording.wav',
            durationMs: 1000,
            size: 4,
            mimeType: 'audio/wav',
            channels: 1,
            bitDepth: 16,
            sampleRate: 16000,
            createdAt: 0,
        })),
        status: jest.fn(() => ({ isRecording: true, isPaused: false })),
    }
    return {
        __esModule: true,
        default: Object.assign(
            jest.fn(() => recorder),
            recorder
        ),
    }
})

jest.mock('../AudioDeviceManager', () => ({
    audioDeviceManager: { setLogger: jest.fn() },
}))

let emitAudioEvent: ((event: AudioEventPayload) => Promise<void>) | undefined
jest.mock('../events', () => ({
    addAudioEventListener: (
        listener: (event: AudioEventPayload) => Promise<void>
    ) => {
        emitAudioEvent = listener
        return { remove: jest.fn() }
    },
    addAudioAnalysisListener: () => ({ remove: jest.fn() }),
    addRecordingInterruptionListener: () => ({ remove: jest.fn() }),
    addMaxDurationReachedListener: () => ({ remove: jest.fn() }),
}))

function audioEvent(overrides: Partial<AudioEventPayload>): AudioEventPayload {
    return {
        fileUri: 'file:///recording.wav',
        lastEmittedSize: 0,
        position: 0,
        deltaSize: 0,
        totalSize: 0,
        mimeType: 'audio/wav',
        streamUuid: 'stream',
        ...overrides,
    }
}

// React 19 deprecates react-test-renderer and logs it on every create(); the
// apps use the same renderer. Hide only that notice.
const consoleError = console.error
beforeAll(() => {
    jest.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
        if (String(args[0]).includes('react-test-renderer is deprecated'))
            return
        consoleError(...args)
    })
})
afterAll(() => {
    jest.restoreAllMocks()
})

let renderer: TestRenderer.ReactTestRenderer | undefined
let mountedRecorder: UseAudioRecorderState | undefined

// Unmount even when an assertion fails: the mounted hook polls status on an
// interval that would otherwise keep Jest from exiting.
afterEach(() => {
    act(() => renderer?.unmount())
    renderer = undefined
})

async function startWithStream(config: Partial<RecordingConfig> = {}) {
    const onAudioStream = jest.fn<Promise<void>, [AudioDataEvent]>()
    let recorder: UseAudioRecorderState | undefined
    function Harness() {
        recorder = useAudioRecorder()
        return null
    }
    await act(async () => {
        renderer = TestRenderer.create(React.createElement(Harness))
    })
    await act(async () => {
        await recorder!.startRecording({ ...config, onAudioStream })
    })
    mountedRecorder = recorder
    return onAudioStream
}

async function emit(...events: AudioEventPayload[]) {
    await act(async () => {
        for (const event of events) {
            await emitAudioEvent!(event)
        }
    })
}

const tail = { data: 'QURUUw==', position: 0, eventDataSize: 4, totalSize: 4 }

function nextStartStreamUuid(
    streamUuid: string,
    overrides: Partial<StartRecordingResult> = {}
) {
    const module = jest.requireMock<{
        default: { startRecording: jest.Mock }
    }>('../AudioStudioModule').default
    const defaultStart = module.startRecording.getMockImplementation()!
    module.startRecording.mockImplementationOnce(async () => ({
        ...(await defaultStart()),
        streamUuid,
        ...overrides,
    }))
}

function nextStopResult(overrides: Partial<AudioRecording>) {
    const module = jest.requireMock<{
        default: { stopRecording: jest.Mock }
    }>('../AudioStudioModule').default
    const defaultStop = module.stopRecording.getMockImplementation()!
    module.stopRecording.mockImplementationOnce(async () => ({
        ...(await defaultStop()),
        ...overrides,
    }))
}

async function stop() {
    await act(async () => {
        await mountedRecorder!.stopRecording()
    })
}

describe('useAudioRecorder native audio events', () => {
    beforeEach(() => {
        setPlatform('ios')
    })

    it('delivers a compression-only event (final iOS ADTS flush) to onAudioStream', async () => {
        const onAudioStream = await startWithStream()

        await emit(
            audioEvent({
                encoded: '',
                totalSize: 4096,
                compression: {
                    data: 'QURUUw==',
                    position: 1000,
                    eventDataSize: 4,
                    totalSize: 1004,
                },
            })
        )

        expect(onAudioStream).toHaveBeenCalledTimes(1)
        const event = onAudioStream.mock.calls[0][0]
        expect(event.data).toBe('')
        expect(event.eventDataSize).toBe(0)
        expect(event.compression).toMatchObject({
            data: 'QURUUw==',
            size: 1004,
            format: 'aac',
        })
    })

    it('delivers a compression-only float32 event as an empty Float32Array', async () => {
        const onAudioStream = await startWithStream()

        await emit(
            audioEvent({
                pcmFloat32: [],
                compression: {
                    data: 'QURUUw==',
                    position: 0,
                    eventDataSize: 4,
                    totalSize: 4,
                },
            })
        )

        expect(onAudioStream).toHaveBeenCalledTimes(1)
        const event = onAudioStream.mock.calls[0][0]
        expect(event.data).toEqual(new Float32Array(0))
        expect(event.compression).toMatchObject({ data: 'QURUUw==', size: 4 })
    })

    it("delivers a named take's only chunk when it arrives after stop resolves", async () => {
        // Native returns the take's stream id at start; a named iOS take has one too.
        nextStartStreamUuid('take-1')
        const onAudioStream = await startWithStream()
        await stop()

        await emit(
            audioEvent({
                encoded: 'AAAA',
                deltaSize: 3,
                streamUuid: 'take-1',
                compression: tail,
            }),
            audioEvent({ encoded: 'AAAA', deltaSize: 3, streamUuid: 'other' })
        )

        expect(onAudioStream).toHaveBeenCalledTimes(1)
        expect(onAudioStream.mock.calls[0][0].compression).toMatchObject({
            data: 'QURUUw==',
            format: 'aac',
        })
    })

    it("keeps a stopped take's late-chunk route through a second stop", async () => {
        nextStartStreamUuid('take-1')
        const onAudioStream = await startWithStream()
        await stop()
        // Native rejects a stop with nothing recording.
        const module = jest.requireMock<{
            default: { stopRecording: jest.Mock }
        }>('../AudioStudioModule').default
        module.stopRecording.mockRejectedValueOnce(new Error('NOT_RECORDING'))
        await act(async () => {
            await expect(mountedRecorder!.stopRecording()).rejects.toThrow(
                'NOT_RECORDING'
            )
        })

        await emit(
            audioEvent({ encoded: 'AAAA', deltaSize: 3, streamUuid: 'take-1' })
        )

        expect(onAudioStream).toHaveBeenCalledTimes(1)
    })

    it("sends an old take's late chunk to that take, not to the next one", async () => {
        nextStartStreamUuid('take-1')
        const first = await startWithStream()
        await stop()
        nextStartStreamUuid('take-2', {
            compression: {
                compressedFileUri: 'file:///second.opus',
                mimeType: 'audio/opus',
                bitrate: 32000,
                format: 'opus',
                size: 0,
            },
        })
        const second = jest.fn<Promise<void>, [AudioDataEvent]>()
        await act(async () => {
            await mountedRecorder!.startRecording({ onAudioStream: second })
        })

        // Each take has its own PCM bytes and compressed bytes.
        await emit(
            audioEvent({
                encoded: 'AQID',
                deltaSize: 3,
                position: 7,
                streamUuid: 'take-1',
                compression: { ...tail, data: 'T0xE' },
            }),
            audioEvent({
                encoded: 'BAUG',
                deltaSize: 3,
                position: 0,
                streamUuid: 'take-2',
                compression: { ...tail, data: 'TkVX' },
            })
        )

        expect(first).toHaveBeenCalledTimes(1)
        expect(first.mock.calls[0][0]).toMatchObject({
            data: 'AQID',
            position: 7,
            compression: { data: 'T0xE', format: 'aac', bitrate: 128000 },
        })
        expect(second).toHaveBeenCalledTimes(1)
        expect(second.mock.calls[0][0]).toMatchObject({
            data: 'BAUG',
            position: 0,
            compression: { data: 'TkVX', format: 'opus', bitrate: 32000 },
        })
    })

    it("delivers a take's only chunk after the stop when it writes no file", async () => {
        // Streaming only: no primary or compressed file, but still a stream id.
        // What iOS returns for a take with primary and compressed output disabled.
        nextStartStreamUuid('stream-only', {
            fileUri: '',
            mimeType: 'audio/wav',
            compression: undefined,
        })
        nextStopResult({
            fileUri: '',
            filename: 'stream-only',
            size: 6,
            compression: undefined,
        })
        const onAudioStream = await startWithStream({
            output: {
                primary: { enabled: false },
                compressed: { enabled: false },
            },
        })
        await stop()

        await emit(
            audioEvent({
                fileUri: '',
                encoded: 'AQID',
                deltaSize: 3,
                streamUuid: 'stream-only',
            })
        )

        expect(onAudioStream).toHaveBeenCalledTimes(1)
        expect(onAudioStream.mock.calls[0][0]).toMatchObject({ data: 'AQID' })
    })

    it('still drops an event with neither PCM nor compressed bytes', async () => {
        const onAudioStream = await startWithStream()

        await emit(
            audioEvent({ encoded: '' }),
            audioEvent({
                compression: { position: 0, eventDataSize: 0, totalSize: 0 },
            })
        )

        expect(onAudioStream).not.toHaveBeenCalled()
    })
})

describe('useAudioRecorder web audio events', () => {
    beforeEach(() => {
        setPlatform('web')
    })

    it('delivers an empty PCM buffer that carries compressed bytes', async () => {
        const onAudioStream = await startWithStream()
        const blob = new Blob(['opus'])

        await emit(
            audioEvent({
                buffer: new Float32Array(0),
                compression: {
                    data: blob,
                    position: 0,
                    eventDataSize: 4,
                    totalSize: 4,
                },
            })
        )

        expect(onAudioStream).toHaveBeenCalledTimes(1)
        const event = onAudioStream.mock.calls[0][0]
        expect(event.eventDataSize).toBe(0)
        expect(event.compression).toMatchObject({ data: blob, size: 4 })
    })

    it('does not route a chunk that arrives after the stop on web', async () => {
        // Web emits its last chunk before the stop resolves, and its stream id
        // comes from the filename, so a same-name retake could match.
        const onAudioStream = await startWithStream()
        await emit(audioEvent({ buffer: new Float32Array(4), deltaSize: 4 }))
        await stop()

        await emit(audioEvent({ buffer: new Float32Array(4), deltaSize: 4 }))

        expect(onAudioStream).toHaveBeenCalledTimes(1)
    })

    it('still drops an empty PCM buffer without compressed bytes', async () => {
        const onAudioStream = await startWithStream()

        await emit(audioEvent({ buffer: new Float32Array(0) }))

        expect(onAudioStream).not.toHaveBeenCalled()
    })
})
