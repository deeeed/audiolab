import { extractMelSpectrogram } from '../extractMelSpectrogram'

const mockWasm = jest.fn<Promise<number[][]>, [Float32Array]>()

jest.mock('../..', () => ({ __esModule: true, AudioStudioModule: {} }))
jest.mock('../../constants', () => ({ isWeb: true }))
jest.mock('react-native', () => ({ Platform: { OS: 'web' } }))
jest.mock('../melSpectrogramWasm', () => ({
    computeMelSpectrogramWasm: (samples: Float32Array) => mockWasm(samples),
}))

const RATE = 16000

// Just enough Web Audio for processAudioBuffer: a decoded clip of `seconds` at
// 16 kHz mono, and an offline render that returns its input unchanged.
class FakeBuffer {
    readonly numberOfChannels = 1
    readonly sampleRate = RATE
    readonly data: Float32Array
    constructor(readonly length: number) {
        this.data = new Float32Array(length).fill(0.5)
    }
    get duration() {
        return this.length / RATE
    }
    getChannelData() {
        return this.data
    }
}
let clipSeconds = 0
class FakeAudioContext {
    async decodeAudioData() {
        return new FakeBuffer(clipSeconds * RATE)
    }
    createBuffer(_channels: number, length: number) {
        return new FakeBuffer(length)
    }
    async close() {}
}
class FakeOfflineAudioContext {
    readonly destination = {}
    private source = { buffer: new FakeBuffer(0), connect() {}, start() {} }
    createBufferSource() {
        return this.source
    }
    async startRendering() {
        return this.source.buffer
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
    Object.defineProperty(globalThis, 'OfflineAudioContext', {
        value: FakeOfflineAudioContext,
        configurable: true,
    })
})

describe('extractMelSpectrogram (web) range', () => {
    beforeEach(() => mockWasm.mockReset().mockResolvedValue([]))

    it.each([
        ['no range', {}, 11_000],
        ['a start only', { startTimeMs: 1000 }, 10_000],
        [
            'an end past the clip',
            { startTimeMs: 1000, endTimeMs: 20_000 },
            10_000,
        ],
    ])('stops %s at the end of an 11 s clip', async (_, range, durationMs) => {
        clipSeconds = 11
        const result = await extractMelSpectrogram({
            arrayBuffer: new ArrayBuffer(8),
            windowSizeMs: 25,
            hopLengthMs: 10,
            nMels: 40,
            ...range,
        })

        expect(result.durationMs).toBe(durationMs)
        const samples = mockWasm.mock.calls[0][0]
        expect(samples).toHaveLength((durationMs / 1000) * RATE)
        expect(samples.some(Number.isNaN)).toBe(false)
    })

    it('rejects a start at or past the end of the clip', async () => {
        clipSeconds = 11
        await expect(
            extractMelSpectrogram({
                arrayBuffer: new ArrayBuffer(8),
                windowSizeMs: 25,
                hopLengthMs: 10,
                nMels: 40,
                startTimeMs: 11_000,
            })
        ).rejects.toThrow('starts at or past the end of the audio (11.000 s)')
        expect(mockWasm).not.toHaveBeenCalled()
    })

    it.each([
        ['empty', 5000, 5000],
        ['inverted', 5000, 4000],
    ])(
        'rejects an %s range inside the clip as such',
        async (_, startTimeMs, endTimeMs) => {
            clipSeconds = 11
            await expect(
                extractMelSpectrogram({
                    arrayBuffer: new ArrayBuffer(8),
                    windowSizeMs: 25,
                    hopLengthMs: 10,
                    nMels: 40,
                    startTimeMs,
                    endTimeMs,
                })
            ).rejects.toThrow('The range is empty or ends before it starts')
        }
    )

    it('caps a long clip at MAX_DURATION_MS', async () => {
        clipSeconds = 40
        const result = await extractMelSpectrogram({
            arrayBuffer: new ArrayBuffer(8),
            windowSizeMs: 25,
            hopLengthMs: 10,
            nMels: 40,
            startTimeMs: 5000,
        })
        expect(result.durationMs).toBe(30_000)
    })
})
