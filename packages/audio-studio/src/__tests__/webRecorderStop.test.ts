import { WebRecorder } from '../WebRecorder.web'

jest.mock('react-native', () => ({ Platform: { OS: 'web' } }))

// Like the browser's MediaRecorder: on stop() it delivers its last chunk, then fires
// 'stop'. With `hangOnStop` set it does neither.
class FakeMediaRecorder extends EventTarget {
    static latest: FakeMediaRecorder | undefined
    static hangOnStop = false
    static isTypeSupported() {
        return true
    }
    state: RecordingState = 'recording'
    ondataavailable: ((event: { data: Blob }) => void) | null = null
    constructor() {
        super()
        FakeMediaRecorder.latest = this
    }
    deliver(text: string) {
        this.ondataavailable?.({ data: new Blob([text]) })
    }
    stop() {
        this.state = 'inactive'
        if (FakeMediaRecorder.hangOnStop) return
        setTimeout(() => {
            this.deliver('final')
            this.dispatchEvent(new Event('stop'))
        }, 50)
    }
}
class FakeAudioContext {
    readonly sampleRate = 48000
    readonly state = 'running'
    createMediaStreamSource(mediaStream: unknown) {
        return { mediaStream, disconnect() {} }
    }
    createBuffer(channels: number, length: number, sampleRate: number) {
        const data = new Float32Array(length)
        return {
            numberOfChannels: channels,
            sampleRate,
            getChannelData: () => data,
        }
    }
    async close() {}
}
class FakeMediaStream extends EventTarget {
    getTracks() {
        return []
    }
    getAudioTracks() {
        return []
    }
}

beforeAll(() => {
    Object.defineProperty(globalThis, 'MediaRecorder', {
        value: FakeMediaRecorder,
        configurable: true,
    })
    Object.defineProperty(globalThis, 'AudioContext', {
        value: FakeAudioContext,
        configurable: true,
    })
    Object.defineProperty(globalThis, 'navigator', {
        value: {
            mediaDevices: { getUserMedia: async () => new FakeMediaStream() },
        },
        configurable: true,
    })
})

const text = async (blob: Blob | undefined) =>
    blob ? Buffer.from(await blob.arrayBuffer()).toString() : undefined

// A WebRecorder with compression on, holding two chunks that no PCM event has
// carried yet. The constructor's types come from the DOM; the globals above back them.
async function compressedRecorder() {
    const emitted: Blob[] = []
    const audioContext = new AudioContext()
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
    const recorder = new WebRecorder({
        audioContext,
        source: audioContext.createMediaStreamSource(stream),
        recordingConfig: { output: { compressed: { enabled: true } } },
        emitAudioEventCallback: ({ compression }) => {
            if (compression?.data instanceof Blob)
                emitted.push(compression.data)
        },
        emitAudioAnalysisCallback: () => {},
    })
    FakeMediaRecorder.latest?.deliver('aa')
    FakeMediaRecorder.latest?.deliver('bb')
    return { recorder, emitted }
}

describe('WebRecorder.stop', () => {
    afterEach(() => {
        jest.useRealTimers()
        FakeMediaRecorder.hangOnStop = false
    })

    it('emits the chunks left at stop, which join into the returned file', async () => {
        const { recorder, emitted } = await compressedRecorder()
        const result = await recorder.stop()

        expect(result.compressedIncomplete).toBe(false)
        expect(await text(result.compressedBlob)).toBe('aabbfinal')
        const delivered = await Promise.all(emitted.map(text))
        expect(delivered.join('')).toBe('aabbfinal')
    })

    it('emits nothing and returns no file when MediaRecorder never stops', async () => {
        jest.useFakeTimers()
        FakeMediaRecorder.hangOnStop = true
        const { recorder, emitted } = await compressedRecorder()
        const stopping = recorder.stop()
        await jest.advanceTimersByTimeAsync(2000)
        const result = await stopping

        expect(result.compressedIncomplete).toBe(true)
        expect(result.compressedBlob).toBeUndefined()
        expect(emitted).toEqual([])
    })
})
