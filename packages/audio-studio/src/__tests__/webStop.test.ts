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
        let settled = false
        void waiting.then(() => (settled = true))
        await Promise.resolve()
        expect(settled).toBe(false)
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

async function recording(output: { primary: boolean; compressed: boolean }) {
    const module = new AudioStudioWeb({
        audioWorkletUrl: '',
        featuresExtratorUrl: '',
    })
    await module.startRecording({
        filename: 'take.wav',
        output: {
            primary: { enabled: output.primary },
            compressed: { enabled: output.compressed, format: 'opus' },
        },
    })
    return module
}

describe('AudioStudioWeb.stopRecording', () => {
    beforeEach(() => stopMock.mockReset())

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
    })

    it('rejects when the incomplete compressed file was the only output, and can record again', async () => {
        stopMock.mockResolvedValue({ compressedIncomplete: true })
        const module = await recording({ primary: false, compressed: true })

        await expect(module.stopRecording()).rejects.toThrow(
            'could not be finalized'
        )
        expect(module.isRecording).toBe(false)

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
})
