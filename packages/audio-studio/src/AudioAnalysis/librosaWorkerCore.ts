// Pure functions run inside the web extraction worker. The worker source is
// built from their toString(), so each must stay self-contained: no imports,
// no references to module scope, no syntax that needs runtime helpers.
import type { LibrosaFeaturesWasmModule } from './audio-features-wasm'
import type { RawLibrosaFeature } from './librosaParams'

/**
 * Converts interleaved WAV sample bytes to mono float32, averaging channels
 * like `librosa.load(mono=True)`, with libsndfile's integer scaling.
 * `format` is 1 (integer PCM) or 3 (IEEE float).
 */
export function pcmToMono(
    bytes: ArrayBuffer,
    format: number,
    bits: number,
    channels: number
): Float32Array {
    const view = new DataView(bytes)
    const width = bits / 8
    const read = (at: number): number => {
        if (format === 3)
            return bits === 32
                ? view.getFloat32(at, true)
                : view.getFloat64(at, true)
        if (bits === 16) return view.getInt16(at, true) / 32768
        if (bits === 32) return view.getInt32(at, true) / 2147483648
        if (bits === 8) return (view.getUint8(at) - 128) / 128
        const v =
            view.getUint8(at) |
            (view.getUint8(at + 1) << 8) |
            (view.getInt8(at + 2) << 16)
        return v / 8388608
    }
    const frameBytes = width * channels
    const samples = new Float32Array(Math.floor(bytes.byteLength / frameBytes))
    for (let i = 0; i < samples.length; i++) {
        let sum = 0
        for (let c = 0; c < channels; c++)
            sum += read(i * frameBytes + c * width)
        samples[i] = sum / channels
    }
    return samples
}

/** Runs cpp/LibrosaFeaturesBridge.h through the WASM module. */
export function computeLibrosaFeatures(
    Module: LibrosaFeaturesWasmModule,
    samples: Float32Array,
    sampleRate: number,
    params: number[],
    numFeatures: number
): { stftFrames: number; features: (RawLibrosaFeature | null)[] } {
    const samplesPtr = Module._malloc(samples.length * 4)
    const paramsPtr = Module._malloc(params.length * 4)
    let result = 0
    try {
        Module.HEAPF32.set(samples, samplesPtr >> 2)
        Module.HEAPF32.set(params, paramsPtr >> 2)
        result = Module._librosa_features_compute(
            samplesPtr,
            samples.length,
            sampleRate,
            paramsPtr,
            params.length
        )
        if (!result) {
            throw new Error(
                'Invalid parameters or audio too short for feature extraction'
            )
        }
        const features: (RawLibrosaFeature | null)[] = []
        for (let feature = 0; feature < numFeatures; feature++) {
            const dataPtr = Module._librosa_features_data(result, feature)
            if (!dataPtr) {
                features.push(null)
                continue
            }
            const numFrames = Module._librosa_features_num_frames(
                result,
                feature
            )
            const numBins = Module._librosa_features_num_bins(result, feature)
            features.push({
                numFrames,
                numBins,
                values: Module.HEAPF32.slice(
                    dataPtr >> 2,
                    (dataPtr >> 2) + numFrames * numBins
                ),
            })
        }
        return {
            stftFrames: Module._librosa_features_stft_frames(result),
            features,
        }
    } finally {
        if (result) Module._librosa_features_free(result)
        Module._free(samplesPtr)
        Module._free(paramsPtr)
    }
}
