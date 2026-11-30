import type { LibrosaFeaturesWasmModule } from './audio-features-wasm'
import type { LibrosaParams } from './librosaFeaturesWasm'
import { getWasmModule } from './wasmLoader.web'

export type { LibrosaParams } from './librosaFeaturesWasm'

/** Runs the librosa-compatible C++ feature extractor via WASM. */
export async function computeLibrosaFeaturesWasm(
    samples: Float32Array,
    sampleRate: number,
    p: LibrosaParams
): Promise<{ numFrames: number; values: Float32Array }> {
    const Module = (await getWasmModule()) as LibrosaFeaturesWasmModule
    const size = Module._librosa_features_output_size(
        p.nMfcc,
        p.nMels,
        p.nChroma,
        p.contrastBands,
        p.tonnetz ? 1 : 0
    )
    const inPtr = Module._malloc(samples.length * 4)
    const outPtr = Module._malloc(Math.max(size, 1) * 4)
    try {
        Module.HEAPF32.set(samples, inPtr >> 2)
        const numFrames = Module._librosa_features_compute_means(
            inPtr,
            samples.length,
            sampleRate,
            p.nFft,
            p.hopLength,
            p.winLength,
            p.nMfcc,
            p.mfccNMels,
            p.nMels,
            p.nChroma,
            p.contrastBands,
            p.contrastFmin,
            p.tonnetz ? 1 : 0,
            outPtr
        )
        if (numFrames < 0) {
            throw new Error(
                'Invalid parameters or audio too short for feature extraction'
            )
        }
        const values = Module.HEAPF32.slice(outPtr >> 2, (outPtr >> 2) + size)
        return { numFrames, values }
    } finally {
        Module._free(inPtr)
        Module._free(outPtr)
    }
}
