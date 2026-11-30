// Native stub — the WASM build is only used on web; native platforms call
// AudioStudioModule.extractLibrosaFeatures (same C++ core).
import type { RawLibrosaFeature } from './librosaParams'

export async function computeLibrosaFeaturesWasm(
    _samples: Float32Array,
    _sampleRate: number,
    _params: number[]
): Promise<{ stftFrames: number; features: (RawLibrosaFeature | null)[] }> {
    throw new Error('WASM librosa features are not available on native')
}
