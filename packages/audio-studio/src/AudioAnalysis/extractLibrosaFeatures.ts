import AudioStudioModule from '../AudioStudioModule'
import { isWeb } from '../constants'
import {
    ExtractLibrosaFeaturesOptions,
    LibrosaAggregate,
    LibrosaFeatures,
    LibrosaFeatureValue,
} from './AudioAnalysis.types'
import { computeLibrosaFeaturesWasm } from './librosaFeaturesWasm'
import {
    buildLibrosaParams,
    LIBROSA_FEATURES,
    RawLibrosaFeature,
    shapeFeature,
} from './librosaParams'
import { cleanNativeOptions } from '../utils/cleanNativeOptions'
import { getWavFileInfo } from '../utils/getWavFileInfo'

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

/** Decode to mono float PCM at the file's own sample rate (web). */
async function decodeWeb(
    options: ExtractLibrosaFeaturesOptions
): Promise<{ samples: Float32Array; sampleRate: number }> {
    let encoded = options.arrayBuffer
    if (!encoded) {
        if (!options.fileUri) {
            throw new Error('Either fileUri or arrayBuffer must be provided')
        }
        const response = await fetch(options.fileUri)
        if (!response.ok) {
            throw new Error(`Failed to fetch fileUri: ${response.statusText}`)
        }
        encoded = await response.arrayBuffer()
    }

    // Browsers resample to the AudioContext rate; decode WAV at its own rate so
    // samples match librosa.load(sr=None) exactly.
    let sampleRate: number | undefined
    try {
        sampleRate = (await getWavFileInfo(encoded)).sampleRate
    } catch {
        sampleRate = undefined // not a WAV: use the context's default rate
    }
    const ctx = new AudioContext(sampleRate ? { sampleRate } : undefined)
    try {
        const buffer = await ctx.decodeAudioData(encoded.slice(0))
        const channels = buffer.numberOfChannels
        const mono = new Float32Array(buffer.length)
        for (let c = 0; c < channels; c++) {
            const data = buffer.getChannelData(c)
            for (let i = 0; i < data.length; i++) mono[i] += data[i] / channels
        }
        const rate = buffer.sampleRate
        const start = Math.floor(((options.startTimeMs ?? 0) / 1000) * rate)
        const end =
            options.endTimeMs != null
                ? Math.min(
                      mono.length,
                      Math.floor((options.endTimeMs / 1000) * rate)
                  )
                : mono.length
        if (start < 0 || start >= end) {
            throw new Error('Invalid time range')
        }
        return { samples: mono.subarray(start, end), sampleRate: rate }
    } finally {
        await ctx.close()
    }
}

/**
 * Computes librosa-compatible audio features (frame means) on device.
 *
 * Uses the same C++ implementation on all platforms (native on iOS/Android,
 * WASM on web). Results match librosa 0.11 to float precision; see
 * cpp/tests/librosa_parity_test.cpp.
 */
export async function extractLibrosaFeatures<
    A extends LibrosaAggregate = 'mean',
>(options: ExtractLibrosaFeaturesOptions<A>): Promise<LibrosaFeatures<A>> {
    const aggregate = (options.aggregate ?? 'mean') as A
    const params = buildLibrosaParams(options)

    if (isWeb) {
        const { samples, sampleRate } = await decodeWeb(options)
        const raw = await computeLibrosaFeaturesWasm(
            samples,
            sampleRate,
            params
        )
        return toResult(
            raw,
            sampleRate,
            (samples.length / sampleRate) * 1000,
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
            params,
        })
    )
    return toResult(raw, raw.sampleRate, raw.durationMs, aggregate)
}
