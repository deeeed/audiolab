// Native stub — the WASM build is only used on web; native platforms call
// AudioStudioModule.extractLibrosaFeatures (same C++ core).

export interface LibrosaParams {
    nFft: number
    hopLength: number
    winLength: number
    nMfcc: number
    mfccNMels: number
    nMels: number
    nChroma: number
    contrastBands: number
    contrastFmin: number
    tonnetz: boolean
}

export async function computeLibrosaFeaturesWasm(
    _samples: Float32Array,
    _sampleRate: number,
    _params: LibrosaParams
): Promise<{ numFrames: number; values: Float32Array }> {
    throw new Error('WASM librosa features are not available on native')
}
