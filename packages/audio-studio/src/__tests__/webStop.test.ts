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
    async close() {}
}

function deferred<T = void>() {
    let resolve: (value: T) => void = () => {}
    const promise = new Promise<T>((r) => (resolve = r))
    return { promise, resolve }
}

// A microphone stream whose track says when it is stopped.
class FakeStream {
    readonly stopped = deferred()
    readonly track = {
        label: 'mic',
        getSettings: () => ({}),
        stop: () => this.stopped.resolve(),
    }
    getTracks() {
        return [this.track]
    }
    getAudioTracks() {
        return [this.track]
    }
}
type Constraints = { audio?: boolean | { deviceId?: unknown } }
const fakeMediaDevices = {
    getUserMedia: async (_constraints: Constraints) => new FakeStream(),
    enumerateDevices: async () => [
        { kind: 'audioinput', deviceId: 'usb', label: 'USB' },
    ],
}
// The device switch asks for the new device by id; the start does not.
const asksForDevice = ({ audio }: Constraints) =>
    typeof audio === 'object' && audio.deviceId !== undefined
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
        value: { mediaDevices: fakeMediaDevices },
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

const pcmIncompleteError = {
    message:
        'The recording may be missing its last interval: the audio worklet did not respond to the stop',
}
const switchIncompleteError = {
    message:
        'The recording may be missing audio at a device switch: the previous audio worklet did not hand over its last samples',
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

    it('returns the WAV and reports it through the error event when the worklet did not hand over its last samples', async () => {
        stopMock.mockResolvedValue({
            uncompressedBlob: wav,
            pcmIncomplete: true,
        })
        const module = await recording({ primary: true, compressed: false })

        const result = await module.stopRecording()

        expect(result.mimeType).toBe('audio/wav')
        expect(errorEvents()).toEqual([pcmIncompleteError])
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
    const recorders = () => jest.mocked(WebRecorder).mock.instances
    const { getUserMedia } = fakeMediaDevices

    beforeEach(() => {
        stopMock.mockReset()
        stopMock.mockResolvedValue({ uncompressedBlob: wav })
        emitEvent.mockReset()
        jest.mocked(WebRecorder).mockClear()
        for (const method of [
            'cleanup',
            'start',
            'flush',
            'getPcmChunks',
            'init',
        ] as const) {
            jest.mocked(WebRecorder.prototype[method]).mockReset()
        }
        jest.mocked(WebRecorder.prototype.flush).mockResolvedValue(true)
        jest.mocked(WebRecorder.prototype.getCompressedChunks).mockReturnValue(
            []
        )
        fakeMediaDevices.getUserMedia = getUserMedia
    })

    async function recordingWithFallback() {
        const module = new AudioStudioWeb({
            audioWorkletUrl: '',
            featuresExtratorUrl: '',
            emitEvent,
        })
        await module.startRecording({ deviceDisconnectionBehavior: 'fallback' })
        return module
    }
    // The device of the recorder the module built `index`-th goes away.
    function unplug(index = 0) {
        const [{ onInterruption }] = jest.mocked(WebRecorder).mock.calls[index]
        onInterruption?.({
            reason: 'deviceDisconnected',
            isPaused: true,
            timestamp: Date.now(),
        })
    }
    // Resolves once the switch has started a recorder.
    function started() {
        const signal = deferred()
        jest.mocked(WebRecorder.prototype.start).mockImplementation(() =>
            signal.resolve()
        )
        return signal.promise
    }

    it('releases a device that arrives after the stop, without loading its worklet', async () => {
        const requested = deferred()
        const late = new FakeStream()
        const acquired = deferred<FakeStream>()
        fakeMediaDevices.getUserMedia = async (constraints) => {
            if (!asksForDevice(constraints)) return new FakeStream()
            requested.resolve()
            return acquired.promise
        }
        const module = await recordingWithFallback()
        unplug()
        await requested.promise

        await module.stopRecording()
        acquired.resolve(late)
        await late.stopped.promise

        expect(recorders()).toHaveLength(1)
        expect(module.isRecording).toBe(false)
    })

    it('releases a recorder whose worklet is still loading when the take stops', async () => {
        const loading = deferred()
        const loaded = deferred()
        const module = await recordingWithFallback()
        jest.mocked(WebRecorder.prototype.init).mockImplementationOnce(() => {
            loading.resolve()
            return loaded.promise
        })
        unplug()
        await loading.promise
        const fallback = recorders()[1]

        await module.stopRecording()
        // Released at the stop, not when its worklet finishes loading.
        expect(fallback?.cleanup).toHaveBeenCalledTimes(1)

        const releasedAgain = deferred()
        jest.mocked(WebRecorder.prototype.cleanup).mockImplementation(() =>
            releasedAgain.resolve()
        )
        loaded.resolve()
        await releasedAgain.promise
        expect(fallback?.start).not.toHaveBeenCalled()
    })

    // getUserMedia whose lookup streams (asked for after the take started) are kept,
    // and whose request for the new device waits for `acquired`.
    function holdDeviceRequest() {
        const lookups: FakeStream[] = []
        const requested = deferred()
        const acquired = deferred<FakeStream>()
        let recording = false
        fakeMediaDevices.getUserMedia = async (constraints) => {
            if (asksForDevice(constraints)) {
                requested.resolve()
                return acquired.promise
            }
            const stream = new FakeStream()
            if (recording) lookups.push(stream)
            return stream
        }
        return {
            lookups,
            requested: requested.promise,
            acquire: acquired.resolve,
            recordingStarted: () => (recording = true),
        }
    }

    it('keeps the device lookup microphone open until the new one is acquired, and releases it before the worklet loads', async () => {
        const device = holdDeviceRequest()
        const loaded = deferred()
        const module = await recordingWithFallback()
        device.recordingStarted()
        jest.mocked(WebRecorder.prototype.init).mockReturnValueOnce(
            loaded.promise
        )
        const running = started()
        unplug()
        await device.requested

        // Open while the new device is requested: the browser reuses the device.
        const released = jest.fn()
        device.lookups[0]?.stopped.promise.then(released)
        await Promise.resolve()
        expect(device.lookups).toHaveLength(1)
        expect(released).not.toHaveBeenCalled()

        device.acquire(new FakeStream())
        await device.lookups[0]?.stopped.promise
        loaded.resolve()
        await running
        await module.stopRecording()
    })

    it('releases the device lookup microphone at the stop while the new device is pending', async () => {
        const device = holdDeviceRequest()
        const module = await recordingWithFallback()
        device.recordingStarted()
        unplug()
        await device.requested

        await module.stopRecording()
        await device.lookups[0]?.stopped.promise

        const late = new FakeStream()
        device.acquire(late)
        await late.stopped.promise
        expect(recorders()).toHaveLength(1)
    })

    it('keeps the take on its old recorder when the fallback worklet fails', async () => {
        const failed = deferred()
        emitEvent.mockImplementation((name, event) => {
            if (
                name === 'onRecordingInterrupted' &&
                (event as { reason?: string }).reason === 'deviceSwitchFailed'
            )
                failed.resolve()
        })
        const module = await recordingWithFallback()
        jest.mocked(WebRecorder.prototype.init).mockRejectedValueOnce(
            new Error('addModule failed')
        )
        unplug()
        await failed.promise

        const [old, fallback] = recorders()
        expect(fallback?.cleanup).toHaveBeenCalled()
        // The stop still returns the audio recorded before the unplug.
        await module.stopRecording()
        expect(stopMock.mock.instances).toEqual([old])
    })

    it('runs one switch when it is asked for twice', async () => {
        const module = await recordingWithFallback()
        const running = started()
        unplug()
        unplug()
        await running

        expect(WebRecorder.prototype.flush).toHaveBeenCalledTimes(1)
        expect(recorders()).toHaveLength(2)
        await module.stopRecording()
    })

    it("waits for the old worklet's last samples before taking its audio, and keeps the take's rate", async () => {
        // The automock leaves out getters: the old recorder's rate.
        Object.defineProperty(WebRecorder.prototype, 'exportSampleRate', {
            get: () => 48000,
            configurable: true,
        })
        try {
            const flushed = deferred<boolean>()
            jest.mocked(WebRecorder.prototype.flush).mockReturnValueOnce(
                flushed.promise
            )
            const module = await recordingWithFallback()
            const running = started()
            unplug()

            await Promise.resolve()
            expect(WebRecorder.prototype.flush).toHaveBeenCalledTimes(1)
            expect(WebRecorder.prototype.getPcmChunks).not.toHaveBeenCalled()
            flushed.resolve(true)
            await running

            expect(WebRecorder.prototype.getPcmChunks).toHaveBeenCalledTimes(1)
            const [, [{ recordingConfig }]] =
                jest.mocked(WebRecorder).mock.calls
            expect(recordingConfig.sampleRate).toBe(48000)
            await module.stopRecording()
        } finally {
            Reflect.deleteProperty(WebRecorder.prototype, 'exportSampleRate')
        }
    })

    it('reports the WAV incomplete when the old worklet did not hand over its samples', async () => {
        jest.mocked(WebRecorder.prototype.flush).mockResolvedValueOnce(false)
        const module = await recordingWithFallback()
        const running = started()
        unplug()
        await running

        const result = await module.stopRecording()
        expect(result.mimeType).toBe('audio/wav')
        expect(errorEvents()).toEqual([switchIncompleteError])
    })

    it("gives a new take its own switch while a stopped take's is still pending", async () => {
        const firstRequested = deferred()
        const firstAcquired = deferred<FakeStream>()
        let requests = 0
        fakeMediaDevices.getUserMedia = async (constraints) => {
            if (!asksForDevice(constraints)) return new FakeStream()
            requests += 1
            if (requests > 1) return new FakeStream()
            firstRequested.resolve()
            return firstAcquired.promise
        }
        const module = await recordingWithFallback()
        unplug()
        await firstRequested.promise
        await module.stopRecording()

        await module.startRecording({ deviceDisconnectionBehavior: 'fallback' })
        const running = started()
        unplug(1)
        await running
        expect(module.isPaused).toBe(false)

        const late = new FakeStream()
        firstAcquired.resolve(late)
        await late.stopped.promise
        await module.stopRecording()
    })

    it('does not adopt a fallback device that went away while its worklet loaded', async () => {
        const loading = deferred()
        const loaded = deferred()
        const failed = deferred()
        emitEvent.mockImplementation((name, event) => {
            if (
                name === 'onRecordingInterrupted' &&
                (event as { reason?: string }).reason === 'deviceSwitchFailed'
            )
                failed.resolve()
        })
        const module = await recordingWithFallback()
        jest.mocked(WebRecorder.prototype.init).mockImplementationOnce(() => {
            loading.resolve()
            return loaded.promise
        })
        unplug()
        await loading.promise
        const [old, fallback] = recorders()
        Object.defineProperty(fallback, 'isDeviceDisconnected', {
            get: () => true,
        })
        // Its disconnection handler asks for a switch: it joins the one in progress.
        unplug(1)
        loaded.resolve()
        await failed.promise

        expect(fallback?.start).not.toHaveBeenCalled()
        expect(fallback?.cleanup).toHaveBeenCalled()
        expect(module.isPaused).toBe(true)
        await module.stopRecording()
        expect(stopMock.mock.instances).toEqual([old])
    })

    it("does not mark the next take incomplete when a stopped take's flush times out", async () => {
        const flushed = deferred<boolean>()
        jest.mocked(WebRecorder.prototype.flush).mockReturnValueOnce(
            flushed.promise
        )
        const module = await recordingWithFallback()
        unplug()
        await module.stopRecording()
        await module.startRecording({})

        flushed.resolve(false)
        await flushed.promise
        await Promise.resolve()
        await module.stopRecording()
        expect(errorEvents()).toEqual([])
    })

    it('leaves an unplug during the stop to the stop, and the next take clean', async () => {
        const finish = deferred()
        stopMock.mockImplementationOnce(async () => {
            await finish.promise
            return { uncompressedBlob: wav }
        })
        jest.mocked(WebRecorder.prototype.flush).mockResolvedValue(false)
        const module = await recordingWithFallback()
        const stopping = module.stopRecording()
        unplug()

        expect(WebRecorder.prototype.flush).not.toHaveBeenCalled()
        finish.resolve()
        await stopping
        await module.startRecording({})
        await module.stopRecording()
        expect(errorEvents()).toEqual([])
    })
})
