import AudioStudioModule from '../AudioStudioModule'
import { isWeb } from '../constants'
import {
    ExtractLibrosaFeaturesOptions,
    LibrosaFeatures,
} from './AudioAnalysis.types'
import {
    computeLibrosaFeaturesWasm,
    LibrosaParams,
} from './librosaFeaturesWasm'
import { cleanNativeOptions } from '../utils/cleanNativeOptions'
import { getWavFileInfo } from '../utils/getWavFileInfo'

function resolveParams(options: ExtractLibrosaFeaturesOptions): LibrosaParams {
    const nFft = options.nFft ?? 2048
    const { mfcc, melSpectrogram, chromaStft, spectralContrast, tonnetz } =
        options.features
    return {
        nFft,
        hopLength: options.hopLength ?? Math.floor(nFft / 4),
        winLength: options.winLength ?? nFft,
        nMfcc: mfcc ? (mfcc.nMfcc ?? 20) : 0,
        mfccNMels: mfcc?.nMels ?? 128,
        nMels: melSpectrogram ? (melSpectrogram.nMels ?? 128) : 0,
        nChroma: chromaStft ? (chromaStft.nChroma ?? 12) : 0,
        contrastBands: spectralContrast ? (spectralContrast.nBands ?? 6) : 0,
        contrastFmin: spectralContrast?.fmin ?? 200,
        tonnetz: tonnetz === true,
    }
}

/** Split the flat native/WASM output (fixed order) into named features. */
function splitValues(
    values: ArrayLike<number>,
    p: LibrosaParams
): Omit<LibrosaFeatures, 'sampleRate' | 'numFrames' | 'durationMs'> {
    const out: Omit<
        LibrosaFeatures,
        'sampleRate' | 'numFrames' | 'durationMs'
    > = {}
    let pos = 0
    const take = (n: number) => {
        const slice = Array.from(values).slice(pos, pos + n)
        pos += n
        return slice
    }
    if (p.nMfcc > 0) out.mfcc = take(p.nMfcc)
    if (p.nMels > 0) out.melSpectrogram = take(p.nMels)
    if (p.nChroma > 0) out.chromaStft = take(p.nChroma)
    if (p.contrastBands > 0) out.spectralContrast = take(p.contrastBands + 1)
    if (p.tonnetz) out.tonnetz = take(6)
    return out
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
export async function extractLibrosaFeatures(
    options: ExtractLibrosaFeaturesOptions
): Promise<LibrosaFeatures> {
    const params = resolveParams(options)

    if (isWeb) {
        const { samples, sampleRate } = await decodeWeb(options)
        const { numFrames, values } = await computeLibrosaFeaturesWasm(
            samples,
            sampleRate,
            params
        )
        return {
            sampleRate,
            numFrames,
            durationMs: (samples.length / sampleRate) * 1000,
            ...splitValues(values, params),
        }
    }

    if (!options.fileUri) {
        throw new Error('fileUri is required on native platforms')
    }
    const result: {
        values: number[]
        numFrames: number
        sampleRate: number
        durationMs: number
    } = await AudioStudioModule.extractLibrosaFeatures(
        // Native maps reject undefined values (e.g. an unset time range).
        cleanNativeOptions({
            fileUri: options.fileUri,
            startTimeMs: options.startTimeMs,
            endTimeMs: options.endTimeMs,
            ...params,
        })
    )
    return {
        sampleRate: result.sampleRate,
        numFrames: result.numFrames,
        durationMs: result.durationMs,
        ...splitValues(result.values, params),
    }
}
