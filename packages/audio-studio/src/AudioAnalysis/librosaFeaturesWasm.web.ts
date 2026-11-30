import type { LibrosaFeaturesWasmModule } from './audio-features-wasm'
import { LIBROSA_FEATURES, RawLibrosaFeature } from './librosaParams'
import { getWasmModule } from './wasmLoader.web'

/** Runs the librosa-compatible C++ feature extractor via WASM. */
export async function computeLibrosaFeaturesWasm(
    samples: Float32Array,
    sampleRate: number,
    params: number[]
): Promise<{ stftFrames: number; features: (RawLibrosaFeature | null)[] }> {
    const Module = (await getWasmModule()) as LibrosaFeaturesWasmModule
    if (typeof Module._librosa_features_compute !== 'function') {
        throw new Error(
            'The loaded audio-studio WASM predates extractLibrosaFeatures. Serve the mel-spectrogram.js shipped with this package version and call setMelSpectrogramWasmUrl().'
        )
    }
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
        const features = LIBROSA_FEATURES.map((_, feature) => {
            const dataPtr = Module._librosa_features_data(result, feature)
            if (!dataPtr) return null
            const numFrames = Module._librosa_features_num_frames(
                result,
                feature
            )
            const numBins = Module._librosa_features_num_bins(result, feature)
            return {
                numFrames,
                numBins,
                values: Module.HEAPF32.slice(
                    dataPtr >> 2,
                    (dataPtr >> 2) + numFrames * numBins
                ),
            }
        })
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
