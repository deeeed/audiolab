import AudioStudioModule from '../AudioStudioModule'
import { isWeb } from '../constants'
import {
    ExtractLibrosaFeaturesOptions,
    LibrosaAggregate,
    LibrosaFeatures,
    LibrosaFeatureValue,
} from './AudioAnalysis.types'
import { computeLibrosaFeaturesWeb } from './librosaFeaturesWasm'
import {
    buildLibrosaParams,
    LIBROSA_FEATURES,
    RawLibrosaFeature,
    shapeFeature,
} from './librosaParams'
import { MAX_DURATION_MS } from './limits'
import { cleanNativeOptions } from '../utils/cleanNativeOptions'

/** Turns raw bridge output into named, shaped features. */
function toResult<A extends LibrosaAggregate>(
    raw: { stftFrames: number; features: (RawLibrosaFeature | null)[] },
    sampleRate: number,
    durationMs: number,
    aggregate: A
): LibrosaFeatures<A> {
    const result: LibrosaFeatures<A> = {
        sampleRate,
        numFrames: raw.stftFrames,
        durationMs,
    }
    LIBROSA_FEATURES.forEach((name, index) => {
        const feature = raw.features[index]
        if (feature) {
            // shapeFeature returns the vector/matrix form selected by `aggregate`.
            result[name] = shapeFeature(
                feature,
                aggregate
            ) as LibrosaFeatureValue<A>
        }
    })
    return result
}

/** Fetches the encoded file (web); returns whether the buffer may be transferred. */
async function loadWebBuffer(
    options: ExtractLibrosaFeaturesOptions<LibrosaAggregate>
): Promise<{ buffer: ArrayBuffer; owned: boolean }> {
    if (options.arrayBuffer)
        return { buffer: options.arrayBuffer, owned: false }
    if (!options.fileUri) {
        throw new Error('Either fileUri or arrayBuffer must be provided')
    }
    const response = await fetch(options.fileUri)
    if (!response.ok) {
        throw new Error(`Failed to fetch fileUri: ${response.statusText}`)
    }
    return { buffer: await response.arrayBuffer(), owned: true }
}

/**
 * Computes librosa-compatible audio features on device, as frame means
 * (`aggregate: 'mean'`, default) or per frame (`aggregate: 'none'`).
 *
 * Uses the same C++ implementation on all platforms (native on iOS/Android,
 * WASM on web). Results match librosa 0.11 to float precision; see
 * cpp/tests/librosa_parity_test.cpp. At most {@link MAX_DURATION_MS} of audio
 * is analysed per call. Web accepts PCM/float WAV input only and runs in a
 * Web Worker with the WASM build embedded (no network fetch).
 */
export function extractLibrosaFeatures(
    options: ExtractLibrosaFeaturesOptions<'none'>
): Promise<LibrosaFeatures<'none'>>
export function extractLibrosaFeatures(
    options: ExtractLibrosaFeaturesOptions<'mean'>
): Promise<LibrosaFeatures<'mean'>>
export async function extractLibrosaFeatures(
    options: ExtractLibrosaFeaturesOptions<LibrosaAggregate>
): Promise<LibrosaFeatures<LibrosaAggregate>> {
    const aggregate: LibrosaAggregate = options.aggregate ?? 'mean'
    const params = buildLibrosaParams(options)

    if (isWeb) {
        const { buffer, owned } = await loadWebBuffer(options)
        const raw = await computeLibrosaFeaturesWeb(
            {
                buffer,
                startMs: options.startTimeMs ?? 0,
                endMs: options.endTimeMs ?? null,
                maxDurationMs: MAX_DURATION_MS,
                params,
            },
            owned
        )
        return toResult(raw, raw.sampleRate, raw.durationMs, aggregate)
    }

    if (!options.fileUri) {
        throw new Error('fileUri is required on native platforms')
    }
    const raw: {
        stftFrames: number
        features: (RawLibrosaFeature | null)[]
        sampleRate: number
        durationMs: number
    } = await AudioStudioModule.extractLibrosaFeatures(
        // Native maps reject undefined values (e.g. an unset time range).
        cleanNativeOptions({
            fileUri: options.fileUri,
            startTimeMs: options.startTimeMs,
            endTimeMs: options.endTimeMs,
            maxDurationMs: MAX_DURATION_MS,
            params,
        })
    )
    return toResult(raw, raw.sampleRate, raw.durationMs, aggregate)
}
