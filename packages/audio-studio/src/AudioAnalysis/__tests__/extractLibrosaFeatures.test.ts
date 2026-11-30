import { extractLibrosaFeatures } from '../extractLibrosaFeatures'
import { LIBROSA_PARAMS } from '../librosaParams'
import { MAX_DURATION_MS } from '../limits'

const mockNative = jest.fn()

jest.mock('../../AudioStudioModule', () => ({
    __esModule: true,
    default: {
        extractLibrosaFeatures: (options: unknown) => mockNative(options),
    },
}))
jest.mock('../../constants', () => ({ isWeb: false }))

// Native bridge output: stftFrames + per LibrosaFeature (mfcc, mel, chroma, contrast, tonnetz).
const nativeResult = (mfcc: object | null) => ({
    stftFrames: 3,
    sampleRate: 16000,
    durationMs: 1000,
    features: [mfcc, null, null, null, null],
})

describe('extractLibrosaFeatures (native)', () => {
    beforeEach(() => mockNative.mockReset())

    it('sends defined options only, with the duration cap and full params', async () => {
        mockNative.mockResolvedValue(
            nativeResult({ numFrames: 1, numBins: 2, values: [1, 2] })
        )
        await extractLibrosaFeatures({
            fileUri: 'file:///a.wav',
            features: { mfcc: { nMfcc: 2 } },
        })
        const sent = mockNative.mock.calls[0][0]
        expect(sent).not.toHaveProperty('startTimeMs')
        expect(sent).not.toHaveProperty('endTimeMs')
        expect(sent.maxDurationMs).toBe(MAX_DURATION_MS)
        expect(sent.params).toHaveLength(LIBROSA_PARAMS.length)
    })

    it('returns frame means by default', async () => {
        mockNative.mockResolvedValue(
            nativeResult({ numFrames: 1, numBins: 2, values: [1, 2] })
        )
        const result = await extractLibrosaFeatures({
            fileUri: 'file:///a.wav',
            features: { mfcc: { nMfcc: 2 } },
        })
        expect(result).toEqual({
            sampleRate: 16000,
            numFrames: 3,
            durationMs: 1000,
            mfcc: [1, 2],
        })
    })

    it("returns [frame][bin] matrices for aggregate 'none'", async () => {
        mockNative.mockResolvedValue(
            nativeResult({ numFrames: 2, numBins: 2, values: [1, 2, 3, 4] })
        )
        const result = await extractLibrosaFeatures({
            fileUri: 'file:///a.wav',
            aggregate: 'none',
            features: { mfcc: { nMfcc: 2 } },
        })
        expect(result.mfcc).toEqual([
            [1, 2],
            [3, 4],
        ])
    })
})
