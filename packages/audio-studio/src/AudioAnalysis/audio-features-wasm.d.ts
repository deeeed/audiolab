/** Type declarations for audio features functions in the mel-spectrogram WASM module */

import type { MelSpectrogramWasmModule } from './mel-spectrogram-wasm'

export interface AudioFeaturesWasmModule extends MelSpectrogramWasmModule {
    _audio_features_compute(
        samples: number,
        numSamples: number,
        sampleRate: number,
        fftLength: number,
        nMfcc: number,
        nMelFilters: number,
        computeMfcc: number,
        computeChroma: number
    ): number

    _audio_features_free(resultPtr: number): void

    _audio_features_init(
        sampleRate: number,
        fftLength: number,
        nMfcc: number,
        nMelFilters: number,
        computeMfcc: number,
        computeChroma: number
    ): void

    _audio_features_compute_frame(
        samples: number,
        numSamples: number,
        resultPtr: number
    ): number

    _audio_features_free_arrays(resultPtr: number): void

    _audio_features_get_n_mfcc(): number
}

/** librosa-compatible feature exports in the same WASM module. */
export interface LibrosaFeaturesWasmModule extends AudioFeaturesWasmModule {
    _librosa_features_output_size(
        nMfcc: number,
        nMels: number,
        nChroma: number,
        contrastBands: number,
        tonnetz: number
    ): number

    _librosa_features_compute_means(
        samples: number,
        numSamples: number,
        sampleRate: number,
        nFft: number,
        hopLength: number,
        winLength: number,
        nMfcc: number,
        mfccNMels: number,
        nMels: number,
        nChroma: number,
        contrastBands: number,
        contrastFmin: number,
        tonnetz: number,
        out: number
    ): number
}
