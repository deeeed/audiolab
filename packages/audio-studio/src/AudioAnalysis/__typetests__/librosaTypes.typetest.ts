// Compile-time checks for extractLibrosaFeatures (run by `yarn typecheck`).
import type {
    ExtractLibrosaFeaturesOptions,
    LibrosaFeatures,
} from '../AudioAnalysis.types'

const features = { mfcc: {} }

// Per-frame results require the explicit discriminant.
// @ts-expect-error aggregate: 'none' must be passed explicitly
export const missingNone: ExtractLibrosaFeaturesOptions<'none'> = { features }
export const explicitNone: ExtractLibrosaFeaturesOptions<'none'> = {
    features,
    aggregate: 'none',
}
export const defaultMean: ExtractLibrosaFeaturesOptions = { features }

declare const meanResult: LibrosaFeatures<'mean'>
declare const frameResult: LibrosaFeatures<'none'>
export const meanValue: number | undefined = meanResult.mfcc?.[0]
export const frameValue: number[] | undefined = frameResult.mfcc?.[0]
// @ts-expect-error mean results are vectors, not matrices
export const notAMatrix: number[] | undefined = meanResult.mfcc?.[0]
