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
import {
    ByteReader,
    readWavFrames,
    readWavLayout,
    wavFrameRange,
} from './librosaWav'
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

/**
 * Byte reader over the web input. A fetched file is kept as a Blob, so only the
 * header and the requested range are copied into memory.
 */
async function openWebSource(
    options: ExtractLibrosaFeaturesOptions<LibrosaAggregate>
): Promise<{ read: ByteReader; byteLength: number }> {
    const buffer = options.arrayBuffer
    if (buffer) {
        return {
            read: async (offset, length) =>
                buffer.slice(offset, offset + length),
            byteLength: buffer.byteLength,
        }
    }
    if (!options.fileUri) {
        throw new Error('Either fileUri or arrayBuffer must be provided')
    }
    const response = await fetch(options.fileUri)
    if (!response.ok) {
        throw new Error(`Failed to fetch fileUri: ${response.statusText}`)
    }
    const blob = await response.blob()
    return {
        read: (offset, length) =>
            blob.slice(offset, offset + length).arrayBuffer(),
        byteLength: blob.size,
    }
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
export function extractLibrosaFeatures(
    options: ExtractLibrosaFeaturesOptions<LibrosaAggregate>
): Promise<LibrosaFeatures<LibrosaAggregate>>
export async function extractLibrosaFeatures(
    options: ExtractLibrosaFeaturesOptions<LibrosaAggregate>
): Promise<LibrosaFeatures<LibrosaAggregate>> {
    const aggregate: LibrosaAggregate = options.aggregate ?? 'mean'
    const params = buildLibrosaParams(options)

    if (isWeb) {
        const { read, byteLength } = await openWebSource(options)
        const layout = await readWavLayout(read, byteLength)
        const range = wavFrameRange(
            layout,
            options.startTimeMs ?? 0,
            options.endTimeMs ?? null,
            MAX_DURATION_MS
        )
        const raw = await computeLibrosaFeaturesWeb({
            bytes: await readWavFrames(read, layout, range),
            format: layout.format,
            bits: layout.bits,
            channels: layout.channels,
            sampleRate: layout.sampleRate,
            params,
        })
        return toResult(
            raw,
            layout.sampleRate,
            (range.frameCount / layout.sampleRate) * 1000,
            aggregate
        )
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
