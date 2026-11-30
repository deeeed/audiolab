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

/** librosa-compatible feature exports (cpp/LibrosaFeaturesBridge.h) in the same WASM module. */
export interface LibrosaFeaturesWasmModule extends AudioFeaturesWasmModule {
    /** Returns a result pointer, or 0 on invalid input. */
    _librosa_features_compute(
        samples: number,
        numSamples: number,
        sampleRate: number,
        params: number,
        numParams: number
    ): number
    _librosa_features_num_frames(result: number, feature: number): number
    _librosa_features_num_bins(result: number, feature: number): number
    /** Pointer to row-major float32 values, or 0 when not requested. */
    _librosa_features_data(result: number, feature: number): number
    _librosa_features_stft_frames(result: number): number
    _librosa_features_free(result: number): void
}
