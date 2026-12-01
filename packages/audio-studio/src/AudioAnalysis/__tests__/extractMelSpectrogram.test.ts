import { MelSpectrogram } from '../AudioAnalysis.types'
import { extractMelSpectrogram } from '../extractMelSpectrogram'
import { MAX_DURATION_MS } from '../limits'

type NativeOptions = { startTimeMs?: number; endTimeMs?: number }
const mockNative = jest.fn<Promise<MelSpectrogram>, [NativeOptions]>()

jest.mock('../..', () => ({
    __esModule: true,
    AudioStudioModule: {
        extractMelSpectrogram: (options: NativeOptions) => mockNative(options),
    },
}))
jest.mock('../../constants', () => ({ isWeb: false }))
jest.mock('react-native', () => ({ Platform: { OS: 'ios' } }))

const base = {
    fileUri: 'file:///a.wav',
    windowSizeMs: 25,
    hopLengthMs: 10,
    nMels: 40,
}

async function sentRange(range: { startTimeMs?: number; endTimeMs?: number }) {
    mockNative.mockResolvedValue({
        spectrogram: [],
        sampleRate: 16000,
        nMels: 40,
        timeSteps: 0,
        durationMs: 0,
    })
    await extractMelSpectrogram({ ...base, ...range })
    const sent = mockNative.mock.calls[0][0]
    return [sent.startTimeMs, sent.endTimeMs]
}

describe('extractMelSpectrogram (native) range', () => {
    beforeEach(() => mockNative.mockReset())

    it('sends the first MAX_DURATION_MS when no range is set', async () => {
        expect(await sentRange({})).toEqual([0, MAX_DURATION_MS])
    })

    it('caps a start-only range', async () => {
        expect(await sentRange({ startTimeMs: 10_000 })).toEqual([
            10_000,
            10_000 + MAX_DURATION_MS,
        ])
    })

    it('starts an end-only range at 0', async () => {
        expect(await sentRange({ endTimeMs: 5000 })).toEqual([0, 5000])
    })

    it('caps an oversized range and keeps one within the cap', async () => {
        expect(
            await sentRange({ startTimeMs: 1000, endTimeMs: 600_000 })
        ).toEqual([1000, 1000 + MAX_DURATION_MS])
        mockNative.mockReset()
        expect(await sentRange({ startTimeMs: 1000, endTimeMs: 4000 })).toEqual(
            [1000, 4000]
        )
    })

    it('passes an invalid range through for native to reject', async () => {
        expect(await sentRange({ startTimeMs: 5000, endTimeMs: 1000 })).toEqual(
            [5000, 1000]
        )
        mockNative.mockReset()
        expect(await sentRange({ startTimeMs: -200, endTimeMs: -100 })).toEqual(
            [-200, -100]
        )
    })
})
