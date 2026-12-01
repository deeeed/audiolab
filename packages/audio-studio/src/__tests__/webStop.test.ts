import { AudioStudioWeb } from '../AudioStudio.web'
import { WebRecorder } from '../WebRecorder.web'
import { CompressedChunks } from '../utils/compressedChunks'

jest.mock('react-native', () => ({ Platform: { OS: 'web' } }))
jest.mock('expo-modules-core', () => ({
    LegacyEventEmitter: class {
        emit() {}
    },
}))

// A MediaRecorder that, like the browser, delivers its last chunk and then fires
// 'stop' some time after stop() is called. `hang` never fires either.
class FakeMediaRecorder extends EventTarget {
    state: 'recording' | 'inactive' = 'recording'
    constructor(
        private readonly onFinalChunk: (chunk: Blob) => void,
        private readonly hang = false
    ) {
        super()
    }
    stop() {
        this.state = 'inactive'
        if (this.hang) return
        setTimeout(() => {
            this.onFinalChunk(new Blob(['final']))
            this.dispatchEvent(new Event('stop'))
        }, 50)
    }
}

const text = async (blob: Blob | undefined) =>
    blob ? Buffer.from(await blob.arrayBuffer()).toString() : undefined

// WebRecorder's constructor needs a live AudioContext and MediaStream; stop() needs
// neither. Object.create skips the constructor, and the fields stop() reads are set
// on the untyped instance it returns before it is used as a WebRecorder.
function recorderWith(hang = false) {
    const raw = Object.create(WebRecorder.prototype)
    const chunks = new CompressedChunks()
    const emitted: Blob[] = []
    const logger = {
        log: jest.fn(),
        debug: jest.fn(),
        warn: jest.fn(),
        error: jest.fn(),
    }
    raw.compressedChunks = chunks
    raw.compressedMediaRecorder = new FakeMediaRecorder(
        (chunk) => chunks.push(chunk),
        hang
    )
    raw.emitAudioEventCallback = ({
        compression,
    }: {
        compression?: { data: unknown }
    }) => {
        if (compression?.data instanceof Blob) emitted.push(compression.data)
    }
    raw.config = { output: { compressed: { enabled: true } } }
    raw.position = 0
    raw.pcmData = null
    raw.logger = logger
    chunks.push(new Blob(['aa']))
    chunks.push(new Blob(['bb']))
    const recorder: WebRecorder = raw
    return { recorder, emitted, logger }
}

describe('WebRecorder.stop', () => {
    afterEach(() => jest.useRealTimers())

    it('waits for the final chunk, emits it, and returns the whole file', async () => {
        const { recorder, emitted } = recorderWith()
        const { compressedBlob } = await recorder.stop()

        expect(await text(compressedBlob)).toBe('aabbfinal')
        const delivered = await Promise.all(emitted.map(text))
        expect(delivered.join('')).toBe('aabbfinal')
    })

    it('returns no compressed file when MediaRecorder never stops', async () => {
        jest.useFakeTimers()
        const { recorder, logger } = recorderWith(true)
        const stopping = recorder.stop()
        await jest.advanceTimersByTimeAsync(2000)
        const { compressedBlob } = await stopping

        expect(compressedBlob).toBeUndefined()
        expect(logger.error).toHaveBeenCalled()
    })
})

describe('AudioStudioWeb.stopRecording', () => {
    it('gives a second caller the stop already in progress', async () => {
        const raw = Object.create(AudioStudioWeb.prototype)
        let finish: (value: { compressedBlob?: Blob }) => void = () => {}
        const stop = jest.fn(
            () =>
                new Promise<{ compressedBlob?: Blob }>((resolve) => {
                    finish = resolve
                })
        )
        const { recorder } = recorderWith()
        recorder.stop = stop
        raw.customRecorder = recorder
        raw.streamUuid = 'abc'
        raw.extension = 'wav'
        const module: AudioStudioWeb = raw

        const first = module.stopRecording()
        const second = module.stopRecording()
        finish({})
        const [a, b] = await Promise.all([first, second])

        expect(stop).toHaveBeenCalledTimes(1)
        expect(a).toBe(b)
        expect(a.filename).toBe('abc.wav')
    })
})
