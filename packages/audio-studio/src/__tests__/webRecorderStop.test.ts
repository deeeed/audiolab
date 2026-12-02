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
    readonly destination = {}
    audioWorklet = { addModule: async (_url: string) => {} }
    createConstantSource() {
        return { offset: { value: 0 }, connect() {}, start() {} }
    }
    createMediaStreamSource(mediaStream: unknown) {
        return { mediaStream, connect() {}, disconnect() {} }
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
// The worklet's side of the port: on 'stop' it sends the samples it still holds, then
// 'stopped', as inlineAudioWebWorker does. `held` is what it sends. With
// `neverAcknowledges` set it sends the samples but not 'stopped'.
class FakeWorkletPort extends EventTarget {
    static held = new Float32Array(0)
    static neverAcknowledges = false
    onmessage: ((event: MessageEvent) => void) | null = null
    postMessage(message: { command: string }) {
        if (message.command !== 'stop') return
        setTimeout(() => {
            this.deliver({
                command: 'newData',
                recordedData: FakeWorkletPort.held,
                sampleRate: 48000,
                position: 0,
            })
            if (!FakeWorkletPort.neverAcknowledges)
                this.deliver({ command: 'stopped' })
        }, 10)
    }
    private deliver(data: object) {
        const event = new MessageEvent('message', { data })
        this.onmessage?.(event)
        this.dispatchEvent(event)
    }
}
class FakeAudioWorkletNode {
    port = new FakeWorkletPort()
    connect() {}
    disconnect() {}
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
    Object.defineProperty(globalThis, 'AudioWorkletNode', {
        value: FakeAudioWorkletNode,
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

async function pcmRecorder(compressed = false) {
    const audioContext = new AudioContext()
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
    const recorder = new WebRecorder({
        audioContext,
        source: audioContext.createMediaStreamSource(stream),
        recordingConfig: {
            interval: 1000,
            output: { compressed: { enabled: compressed } },
        },
        emitAudioEventCallback: () => {},
        emitAudioAnalysisCallback: () => {},
    })
    return { recorder, audioContext }
}

describe('WebRecorder PCM output', () => {
    afterEach(() => {
        jest.useRealTimers()
        FakeWorkletPort.neverAcknowledges = false
    })

    it('writes the samples the worklet still held at stop into the WAV', async () => {
        // 100 ms the worklet had not sent yet, at half scale.
        FakeWorkletPort.held = new Float32Array(4800).fill(0.5)
        const { recorder } = await pcmRecorder()
        await recorder.init()

        const { uncompressedBlob } = await recorder.stop()
        if (!uncompressedBlob) throw new Error('stop returned no WAV')

        const view = new DataView(await uncompressedBlob.arrayBuffer())
        expect(view.getUint32(24, true)).toBe(48000)
        expect(view.getUint16(34, true)).toBe(16)
        expect(view.getUint32(40, true)).toBe(4800 * 2)
        // The WAV writer scales the floats to 16-bit. That the worklet sends floats
        // for pcm_16bit is inlineAudioWebWorker.test.ts's.
        expect(view.getInt16(44, true)).toBe(16384)
    })

    it('stops MediaRecorder with the worklet, and reports a WAV the worklet never acknowledged', async () => {
        jest.useFakeTimers()
        FakeWorkletPort.neverAcknowledges = true
        FakeWorkletPort.held = new Float32Array(4800).fill(0.5)
        const { recorder } = await pcmRecorder(true)
        await recorder.init()

        const stopping = recorder.stop()
        // Both stops go out at once: MediaRecorder does not wait for the worklet.
        expect(FakeMediaRecorder.latest?.state).toBe('inactive')
        await jest.advanceTimersByTimeAsync(499)
        const settled = jest.fn()
        stopping.then(settled, settled)
        await Promise.resolve()
        expect(settled).not.toHaveBeenCalled()
        await jest.advanceTimersByTimeAsync(1)
        const result = await stopping

        expect(result.pcmIncomplete).toBe(true)
        expect(result.compressedIncomplete).toBe(false)
        // The samples it did send are kept.
        const view = new DataView(
            await (result.uncompressedBlob as Blob).arrayBuffer()
        )
        expect(view.getUint32(40, true)).toBe(4800 * 2)
    })

    it('reports a complete WAV when the worklet acknowledges the stop', async () => {
        FakeWorkletPort.held = new Float32Array(480).fill(0.5)
        const { recorder } = await pcmRecorder()
        await recorder.init()
        expect((await recorder.stop()).pcmIncomplete).toBe(false)
    })

    it('rejects init when the worklet cannot load', async () => {
        const { recorder, audioContext } = await pcmRecorder()
        jest.spyOn(audioContext.audioWorklet, 'addModule').mockRejectedValue(
            new Error('addModule failed')
        )
        await expect(recorder.init()).rejects.toThrow('addModule failed')
    })
})
