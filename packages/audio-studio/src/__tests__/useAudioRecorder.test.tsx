import React from 'react'
import TestRenderer, { act } from 'react-test-renderer'

import type { AudioDataEvent } from '../AudioStudio.types'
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

async function startWithStream() {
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
        await recorder!.startRecording({ onAudioStream })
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

    it("delivers the stopped stream's last chunk when it arrives after stop resolves", async () => {
        const onAudioStream = await startWithStream()
        await emit(audioEvent({ encoded: 'AAAA', deltaSize: 3 }))
        await act(async () => {
            await mountedRecorder!.stopRecording()
        })

        // iOS can deliver the final chunk after the stop promise; another stream's
        // event is still dropped.
        const tail = {
            data: 'QURUUw==',
            position: 0,
            eventDataSize: 4,
            totalSize: 4,
        }
        await emit(
            audioEvent({ encoded: 'AAAA', deltaSize: 3, compression: tail }),
            audioEvent({ encoded: 'AAAA', deltaSize: 3, streamUuid: 'other' })
        )

        expect(onAudioStream).toHaveBeenCalledTimes(2)
        expect(onAudioStream.mock.calls[1][0].compression).toMatchObject({
            data: 'QURUUw==',
        })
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

    it('still drops an empty PCM buffer without compressed bytes', async () => {
        const onAudioStream = await startWithStream()

        await emit(audioEvent({ buffer: new Float32Array(0) }))

        expect(onAudioStream).not.toHaveBeenCalled()
    })
})
