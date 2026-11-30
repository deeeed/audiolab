// Compile-time checks for extractLibrosaFeatures (run by `yarn typecheck`;
// never executed).
import type {
    ExtractLibrosaFeaturesOptions,
    LibrosaAggregate,
    LibrosaFeatures,
} from '../AudioAnalysis.types'
import type { extractLibrosaFeatures } from '../extractLibrosaFeatures'

declare const extract: typeof extractLibrosaFeatures
const features = { mfcc: {} }

export async function callSites() {
    // Default: frame means (vectors).
    const means = await extract({ fileUri: 'a.wav', features })
    const meanValue: number | undefined = means.mfcc?.[0]

    // aggregate 'none' is inferred at the call site: [frame][bin] matrices.
    const frames = await extract({
        fileUri: 'a.wav',
        aggregate: 'none',
        features,
    })
    const frameValue: number[] | undefined = frames.mfcc?.[0]

    // @ts-expect-error mean results are vectors, not matrices
    const notAMatrix: number[] | undefined = means.mfcc?.[0]

    // A mode chosen at runtime (e.g. from config) compiles and yields either shape.
    const mode: LibrosaAggregate = Math.random() > 0.5 ? 'mean' : 'none'
    const either = await extract({
        fileUri: 'a.wav',
        aggregate: mode,
        features,
    })
    const eitherValue: number | number[] | undefined = either.mfcc?.[0]

    return { meanValue, frameValue, notAMatrix, eitherValue }
}

// A declared per-frame options object requires the explicit discriminant.
// @ts-expect-error aggregate: 'none' must be passed explicitly
export const missingNone: ExtractLibrosaFeaturesOptions<'none'> = { features }
export const explicitNone: ExtractLibrosaFeaturesOptions<'none'> = {
    features,
    aggregate: 'none',
}

declare const meanResult: LibrosaFeatures<'mean'>
// @ts-expect-error mean results are vectors, not matrices
export const notAMatrix2: number[] | undefined = meanResult.mfcc?.[0]
