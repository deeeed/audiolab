import { AudioStudioWeb } from '../AudioStudio.web'
import { WebRecorder } from '../WebRecorder.web'
import {
    StoppableMediaRecorder,
    waitForMediaRecorderStop,
} from '../utils/waitForMediaRecorderStop'

jest.mock('react-native', () => ({ Platform: { OS: 'web' } }))
jest.mock('expo-modules-core', () => ({
    LegacyEventEmitter: class {
        emit() {}
    },
}))
// Automocked: the module under test is AudioStudioWeb; each test sets what the
// recorder's stop() returns.
jest.mock('../WebRecorder.web')

// Like the browser, fires 'stop' some time after stop(). `hang` never fires it.
class FakeMediaRecorder extends EventTarget implements StoppableMediaRecorder {
    state: RecordingState = 'recording'
    constructor(private readonly hang = false) {
        super()
    }
    stop() {
        this.state = 'inactive'
        if (!this.hang)
            setTimeout(() => this.dispatchEvent(new Event('stop')), 50)
    }
}

describe('waitForMediaRecorderStop', () => {
    afterEach(() => jest.useRealTimers())

    it('resolves true once the recorder stops', async () => {
        await expect(
            waitForMediaRecorderStop(new FakeMediaRecorder(), 2000)
        ).resolves.toBe(true)
    })

    it('resolves false at the deadline if the recorder never stops', async () => {
        jest.useFakeTimers()
        const waiting = waitForMediaRecorderStop(
            new FakeMediaRecorder(true),
            2000
        )
        await jest.advanceTimersByTimeAsync(1999)
        const settled = jest.fn()
        waiting.then(settled, settled)
        await Promise.resolve()
        expect(settled).not.toHaveBeenCalled()
        await jest.advanceTimersByTimeAsync(1)
        await expect(waiting).resolves.toBe(false)
    })

    it('resolves true at once without an active recorder', async () => {
        await expect(waitForMediaRecorderStop(null, 2000)).resolves.toBe(true)
        const inactive = new FakeMediaRecorder()
        inactive.state = 'inactive'
        await expect(waitForMediaRecorderStop(inactive, 2000)).resolves.toBe(
            true
        )
    })
})

// Just enough of the browser for AudioStudioWeb.startRecording to reach the recorder.
class FakeAudioContext {
    createMediaStreamSource() {
        return {}
    }
}
beforeAll(() => {
    Object.defineProperty(globalThis, 'window', {
        value: globalThis,
        configurable: true,
    })
    Object.defineProperty(globalThis, 'AudioContext', {
        value: FakeAudioContext,
        configurable: true,
    })
    Object.defineProperty(globalThis, 'navigator', {
        value: {
            mediaDevices: {
                getUserMedia: async () => ({
                    getTracks: () => [],
                    getAudioTracks: () => [],
                }),
            },
        },
        configurable: true,
    })
})

const stopMock = jest.mocked(WebRecorder.prototype.stop)
const wav = new Blob(['RIFF'])
const webm = new Blob(['webm'])

// No logger: a failure the caller should see has to arrive as a result, a rejection
// or an event.
const emitEvent = jest.fn<void, [string, unknown]>()
const errorEvents = () =>
    emitEvent.mock.calls.filter(([name]) => name === 'error').map(([, e]) => e)

async function recording(
    output: { primary: boolean; compressed: boolean },
    maxDurationMs?: number
) {
    const module = new AudioStudioWeb({
        audioWorkletUrl: '',
        featuresExtratorUrl: '',
        emitEvent,
    })
    await module.startRecording({
        filename: 'take.wav',
        maxDurationMs,
        autoStopOnMaxDuration: maxDurationMs !== undefined,
        output: {
            primary: { enabled: output.primary },
            compressed: { enabled: output.compressed, format: 'opus' },
        },
    })
    return module
}

const finalizationError = {
    message:
        'The compressed recording could not be finalized: MediaRecorder did not stop',
}

describe('AudioStudioWeb.stopRecording', () => {
    beforeEach(() => {
        stopMock.mockReset()
        emitEvent.mockReset()
    })
    afterEach(() => jest.useRealTimers())

    it('gives a second caller the stop already in progress', async () => {
        let finish: () => void = () => {}
        stopMock.mockImplementation(
            () =>
                new Promise((resolve) => {
                    finish = () => resolve({ uncompressedBlob: wav })
                })
        )
        const module = await recording({ primary: true, compressed: false })

        const first = module.stopRecording()
        const second = module.stopRecording()
        finish()
        const [a, b] = await Promise.all([first, second])

        expect(stopMock).toHaveBeenCalledTimes(1)
        expect(a).toBe(b)
        expect(a.fileUri).toMatch(/^blob:/)
        expect(a.mimeType).toBe('audio/wav')
    })

    it('keeps the WAV and returns no compression when the compressed file is incomplete', async () => {
        stopMock.mockResolvedValue({
            uncompressedBlob: wav,
            compressedIncomplete: true,
        })
        const module = await recording({ primary: true, compressed: true })

        const result = await module.stopRecording()

        expect(result.mimeType).toBe('audio/wav')
        expect(result.fileUri).toMatch(/^blob:/)
        expect(result.compression).toBeUndefined()
        expect(errorEvents()).toEqual([finalizationError])
    })

    it('rejects when the incomplete compressed file was the only output, and can record again', async () => {
        stopMock.mockResolvedValue({ compressedIncomplete: true })
        const module = await recording({ primary: false, compressed: true })

        await expect(module.stopRecording()).rejects.toThrow(
            'could not be finalized'
        )
        expect(module.isRecording).toBe(false)
        expect(errorEvents()).toEqual([finalizationError])

        stopMock.mockResolvedValue({ compressedBlob: webm })
        await module.startRecording({
            output: {
                primary: { enabled: false },
                compressed: { enabled: true },
            },
        })
        const result = await module.stopRecording()
        expect(result.mimeType).toBe('audio/webm')
        expect(result.compression?.size).toBe(4)
    })

    it('reports an auto-stop that loses the only output through the error event', async () => {
        jest.useFakeTimers()
        stopMock.mockResolvedValue({ compressedIncomplete: true })
        const module = await recording(
            { primary: false, compressed: true },
            1000
        )

        await jest.advanceTimersByTimeAsync(1000)

        expect(emitEvent).toHaveBeenCalledWith(
            'MaxDurationReached',
            expect.objectContaining({ autoStopped: true })
        )
        expect(stopMock).toHaveBeenCalledTimes(1)
        expect(errorEvents()).toEqual([finalizationError])
        expect(module.isRecording).toBe(false)
    })

    it('rejects a stop after the recording has stopped, as native does', async () => {
        stopMock.mockResolvedValue({ uncompressedBlob: wav })
        const module = await recording({ primary: true, compressed: false })
        await module.stopRecording()

        await expect(module.stopRecording()).rejects.toThrow(
            'Recording is not active'
        )
        expect(stopMock).toHaveBeenCalledTimes(1)
    })

    it('releases the recorder and rejects the start when init fails', async () => {
        jest.mocked(WebRecorder.prototype.init).mockRejectedValueOnce(
            new Error('addModule failed')
        )
        const cleanup = jest.mocked(WebRecorder.prototype.cleanup)
        cleanup.mockClear()

        await expect(
            recording({ primary: true, compressed: false })
        ).rejects.toThrow('addModule failed')
        expect(cleanup).toHaveBeenCalledTimes(1)
    })

    it('sends no error event when the compressed file is complete', async () => {
        stopMock.mockResolvedValue({ compressedBlob: webm })
        const module = await recording({ primary: false, compressed: true })
        await module.stopRecording()
        expect(errorEvents()).toEqual([])
    })

    it('keeps the WAV, and the compressed-only rejection, when an error listener throws', async () => {
        emitEvent.mockImplementation((name) => {
            if (name === 'error') throw new Error('listener failed')
        })
        stopMock.mockResolvedValue({
            uncompressedBlob: wav,
            compressedIncomplete: true,
        })
        const both = await recording({ primary: true, compressed: true })
        await expect(both.stopRecording()).resolves.toMatchObject({
            mimeType: 'audio/wav',
        })

        stopMock.mockResolvedValue({ compressedIncomplete: true })
        const only = await recording({ primary: false, compressed: true })
        await expect(only.stopRecording()).rejects.toThrow(
            'could not be finalized'
        )
    })
})

describe('AudioStudioWeb audio events', () => {
    it('counts sizes in WAV bytes, 2 per sample, not the Float32 stream bytes', async () => {
        emitEvent.mockReset()
        jest.mocked(WebRecorder).mockClear()
        const module = await recording({ primary: true, compressed: false })
        const [{ emitAudioEventCallback }] =
            jest.mocked(WebRecorder).mock.calls[0]
        emitAudioEventCallback({ data: new Float32Array(480), position: 0 })
        emitAudioEventCallback({ data: new Float32Array(480), position: 0.01 })

        const events = emitEvent.mock.calls
            .filter(([name]) => name === 'AudioData')
            .map(([, e]) => e)
        expect(events).toMatchObject([
            { deltaSize: 960, totalSize: 960 },
            { deltaSize: 960, totalSize: 1920 },
        ])
        expect(module.status().size).toBe(1920)
    })
})

describe('AudioStudioWeb device fallback', () => {
    const settle = async () => {
        for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0))
    }
    const recorders = () => jest.mocked(WebRecorder).mock.instances
    let releaseFallbackStream: () => void = () => {}
    let fallbackStreamPending = false

    beforeEach(() => {
        stopMock.mockReset()
        stopMock.mockResolvedValue({ uncompressedBlob: wav })
        emitEvent.mockReset()
        jest.mocked(WebRecorder).mockClear()
        jest.mocked(WebRecorder.prototype.cleanup).mockClear()
        jest.mocked(WebRecorder.prototype.start).mockClear()
        jest.mocked(WebRecorder.prototype.getCompressedChunks).mockReturnValue(
            []
        )
        const stream = { getTracks: () => [], getAudioTracks: () => [] }
        const mediaDevices = navigator.mediaDevices as unknown as Record<
            string,
            unknown
        >
        mediaDevices.enumerateDevices = async () => [
            { kind: 'audioinput', deviceId: 'usb', label: 'USB' },
        ]
        mediaDevices.getUserMedia = (constraints: { audio: unknown }) =>
            typeof constraints.audio === 'object' && fallbackStreamPending
                ? new Promise((resolve) => {
                      releaseFallbackStream = () => resolve(stream)
                  })
                : Promise.resolve(stream)
    })
    afterEach(() => {
        fallbackStreamPending = false
    })

    // Records with fallback on, then unplugs the device. `holdFallbackStream` makes
    // the fallback's request for the new device wait for releaseFallbackStream.
    async function unplugged(holdFallbackStream = false) {
        const module = new AudioStudioWeb({
            audioWorkletUrl: '',
            featuresExtratorUrl: '',
            emitEvent,
        })
        await module.startRecording({ deviceDisconnectionBehavior: 'fallback' })
        fallbackStreamPending = holdFallbackStream
        const [{ onInterruption }] = jest.mocked(WebRecorder).mock.calls[0]
        onInterruption?.({
            reason: 'deviceDisconnected',
            isPaused: true,
            timestamp: Date.now(),
        })
        return module
    }

    it('drops a fallback device that arrives after the stop', async () => {
        const module = await unplugged(true)
        await settle()

        await module.stopRecording()
        releaseFallbackStream()
        await settle()

        const fallback = recorders()[1]
        expect(fallback).toBeDefined()
        expect(fallback?.start).not.toHaveBeenCalled()
        expect(fallback?.cleanup).toHaveBeenCalled()
        expect(module.isRecording).toBe(false)
    })

    it('keeps the take on its old recorder when the fallback worklet fails', async () => {
        const module = await unplugged()
        jest.mocked(WebRecorder.prototype.init).mockRejectedValueOnce(
            new Error('addModule failed')
        )
        await settle()

        const [old, fallback] = recorders()
        expect(fallback?.cleanup).toHaveBeenCalled()
        expect(emitEvent).toHaveBeenCalledWith(
            'onRecordingInterrupted',
            expect.objectContaining({ reason: 'deviceSwitchFailed' })
        )
        // The stop still returns the audio recorded before the unplug.
        await module.stopRecording()
        expect(stopMock.mock.instances).toEqual([old])
    })
})
