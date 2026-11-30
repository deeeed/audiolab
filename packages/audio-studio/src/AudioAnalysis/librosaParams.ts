import type {
    ExtractLibrosaFeaturesOptions,
    LibrosaAggregate,
} from './AudioAnalysis.types'

/**
 * Index order of the flat params array (mirrors `LibrosaParam` in
 * cpp/LibrosaFeaturesBridge.h; kept in sync by librosaParams.test.ts).
 */
export const LIBROSA_PARAMS = [
    'N_FFT',
    'HOP_LENGTH',
    'WIN_LENGTH',
    'AGGREGATE_MEAN',
    'MFCC_N_MFCC',
    'MFCC_N_MELS',
    'MFCC_FMIN',
    'MFCC_FMAX',
    'MEL_N_MELS',
    'MEL_FMIN',
    'MEL_FMAX',
    'CHROMA_N_CHROMA',
    'CONTRAST_N_BANDS',
    'CONTRAST_FMIN',
    'CONTRAST_QUANTILE',
    'TONNETZ',
    'TONNETZ_HOP_LENGTH',
    'TONNETZ_N_OCTAVES',
    'TONNETZ_BINS_PER_OCTAVE',
] as const

/** Output order of features (mirrors `LibrosaFeature`). */
export const LIBROSA_FEATURES = [
    'mfcc',
    'melSpectrogram',
    'chromaStft',
    'spectralContrast',
    'tonnetz',
] as const

export type LibrosaFeatureName = (typeof LIBROSA_FEATURES)[number]

/** Resolves options to the flat params array, applying librosa defaults. */
export function buildLibrosaParams(
    options: ExtractLibrosaFeaturesOptions<LibrosaAggregate>
): number[] {
    const nFft = options.nFft ?? 2048
    const { mfcc, melSpectrogram, chromaStft, spectralContrast, tonnetz } =
        options.features
    const tonnetzOptions = typeof tonnetz === 'object' ? tonnetz : {}
    const values: Record<(typeof LIBROSA_PARAMS)[number], number> = {
        N_FFT: nFft,
        HOP_LENGTH: options.hopLength ?? Math.floor(nFft / 4),
        WIN_LENGTH: options.winLength ?? nFft,
        AGGREGATE_MEAN: (options.aggregate ?? 'mean') === 'mean' ? 1 : 0,
        MFCC_N_MFCC: mfcc ? (mfcc.nMfcc ?? 20) : 0,
        MFCC_N_MELS: mfcc?.nMels ?? 128,
        MFCC_FMIN: mfcc?.fMin ?? 0,
        MFCC_FMAX: mfcc?.fMax ?? 0, // 0 = sr / 2
        MEL_N_MELS: melSpectrogram ? (melSpectrogram.nMels ?? 128) : 0,
        MEL_FMIN: melSpectrogram?.fMin ?? 0,
        MEL_FMAX: melSpectrogram?.fMax ?? 0, // 0 = sr / 2
        CHROMA_N_CHROMA: chromaStft ? (chromaStft.nChroma ?? 12) : 0,
        CONTRAST_N_BANDS: spectralContrast ? (spectralContrast.nBands ?? 6) : 0,
        CONTRAST_FMIN: spectralContrast?.fMin ?? 200,
        CONTRAST_QUANTILE: spectralContrast?.quantile ?? 0.02,
        TONNETZ: tonnetz ? 1 : 0,
        TONNETZ_HOP_LENGTH: tonnetzOptions.hopLength ?? 512,
        TONNETZ_N_OCTAVES: tonnetzOptions.nOctaves ?? 7,
        TONNETZ_BINS_PER_OCTAVE: tonnetzOptions.binsPerOctave ?? 36,
    }
    return LIBROSA_PARAMS.map((name) => values[name])
}

/** One computed feature in the bridge's flat, row-major layout. */
export interface RawLibrosaFeature {
    numFrames: number
    numBins: number
    values: ArrayLike<number>
}

/** Shapes a raw feature as a vector ('mean') or a [frame][bin] matrix. */
export function shapeFeature(
    raw: RawLibrosaFeature,
    aggregate: 'mean' | 'none'
): number[] | number[][] {
    const values = Array.from(raw.values)
    if (aggregate === 'mean') return values
    const frames: number[][] = []
    for (let t = 0; t < raw.numFrames; t++) {
        frames.push(values.slice(t * raw.numBins, (t + 1) * raw.numBins))
    }
    return frames
}
