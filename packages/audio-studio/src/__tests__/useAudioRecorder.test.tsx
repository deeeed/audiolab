import React from 'react'
import TestRenderer, { act } from 'react-test-renderer'

import type { AudioDataEvent } from '../AudioStudio.types'
import type { AudioEventPayload } from '../events'
import { useAudioRecorder, UseAudioRecorderState } from '../useAudioRecorder'

// React 19 warns about updates outside act() unless the environment opts in.
const actEnvironment = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
actEnvironment.IS_REACT_ACT_ENVIRONMENT = true

jest.mock('expo-modules-core', () => ({ Platform: { OS: 'ios' } }))
jest.mock('react-native', () => ({ Platform: { OS: 'ios' } }))

jest.mock('../AudioStudioModule', () => ({
    __esModule: true,
    default: {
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
        status: jest.fn(() => ({ isRecording: true, isPaused: false })),
    },
}))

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

function nativeEvent(overrides: Partial<AudioEventPayload>): AudioEventPayload {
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

describe('useAudioRecorder native audio events', () => {
    it('delivers a compression-only event (final iOS ADTS flush) to onAudioStream', async () => {
        const onAudioStream = jest.fn<Promise<void>, [AudioDataEvent]>()
        await startWithStream(onAudioStream)

        await act(async () => {
            await emitAudioEvent!(
                nativeEvent({
                    deltaSize: 0,
                    totalSize: 4096,
                    compression: {
                        data: 'QURUUw==',
                        position: 1000,
                        eventDataSize: 5,
                        totalSize: 1005,
                    },
                })
            )
        })

        expect(onAudioStream).toHaveBeenCalledTimes(1)
        const event = onAudioStream.mock.calls[0][0]
        expect(event.data).toBe('')
        expect(event.eventDataSize).toBe(0)
        expect(event.compression).toMatchObject({
            data: 'QURUUw==',
            size: 1005,
            format: 'aac',
        })
    })

    it('still drops an event with neither PCM nor compressed bytes', async () => {
        const onAudioStream = jest.fn<Promise<void>, [AudioDataEvent]>()
        await startWithStream(onAudioStream)

        await act(async () => {
            await emitAudioEvent!(nativeEvent({ deltaSize: 0 }))
            await emitAudioEvent!(
                nativeEvent({
                    deltaSize: 0,
                    compression: {
                        position: 0,
                        eventDataSize: 0,
                        totalSize: 0,
                    },
                })
            )
        })

        expect(onAudioStream).not.toHaveBeenCalled()
    })
})
