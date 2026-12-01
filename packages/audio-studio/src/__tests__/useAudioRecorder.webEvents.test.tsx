import React from 'react'
import TestRenderer, { act } from 'react-test-renderer'

import type { AudioDataEvent } from '../AudioStudio.types'
import type { AudioEventPayload } from '../events'
import { useAudioRecorder, UseAudioRecorderState } from '../useAudioRecorder'

// React 19 warns about updates outside act() unless the environment opts in.
const actEnvironment = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
actEnvironment.IS_REACT_ACT_ENVIRONMENT = true

jest.mock('expo-modules-core', () => ({ Platform: { OS: 'web' } }))
jest.mock('react-native', () => ({ Platform: { OS: 'web' } }))

// On web the module export is a factory that returns the recorder instance.
jest.mock('../AudioStudioModule', () => {
    const instance = {
        startRecording: jest.fn(async () => ({
            fileUri: 'blob:recording',
            mimeType: 'audio/wav',
            compression: {
                compressedFileUri: 'blob:compressed',
                mimeType: 'audio/webm',
                bitrate: 64000,
                format: 'opus',
                size: 0,
            },
        })),
        status: jest.fn(() => ({ isRecording: true, isPaused: false })),
    }
    return { __esModule: true, default: jest.fn(() => instance) }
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

function webEvent(overrides: Partial<AudioEventPayload>): AudioEventPayload {
    return {
        fileUri: 'blob:recording',
        lastEmittedSize: 0,
        position: 0,
        deltaSize: 0,
        totalSize: 0,
        mimeType: 'audio/wav',
        streamUuid: 'stream',
        buffer: new Float32Array(0),
        ...overrides,
    }
}

let renderer: TestRenderer.ReactTestRenderer | undefined

// Unmount even when an assertion fails: the mounted hook polls status on an
// interval that would otherwise keep Jest from exiting.
afterEach(() => {
    act(() => renderer?.unmount())
    renderer = undefined
})

async function startWithStream(onAudioStream: jest.Mock) {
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
}

describe('useAudioRecorder web audio events', () => {
    it('delivers an empty PCM buffer that carries compressed bytes', async () => {
        const onAudioStream = jest.fn<Promise<void>, [AudioDataEvent]>()
        await startWithStream(onAudioStream)
        const blob = new Blob(['opus'])

        await act(async () => {
            await emitAudioEvent!(
                webEvent({
                    compression: {
                        data: blob,
                        position: 0,
                        eventDataSize: 4,
                        totalSize: 4,
                    },
                })
            )
        })

        expect(onAudioStream).toHaveBeenCalledTimes(1)
        const event = onAudioStream.mock.calls[0][0]
        expect(event.eventDataSize).toBe(0)
        expect(event.compression).toMatchObject({ data: blob, size: 4 })
    })

    it('still drops an empty PCM buffer without compressed bytes', async () => {
        const onAudioStream = jest.fn<Promise<void>, [AudioDataEvent]>()
        await startWithStream(onAudioStream)

        await act(async () => {
            await emitAudioEvent!(webEvent({}))
        })

        expect(onAudioStream).not.toHaveBeenCalled()
    })
})
