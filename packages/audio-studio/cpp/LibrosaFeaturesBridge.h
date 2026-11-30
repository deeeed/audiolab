#pragma once

// C ABI for LibrosaFeatures (used by JNI, the iOS wrapper and WASM).
//
// Parameters are passed as a flat float array indexed by LibrosaParam so the
// ABI can grow without changing function signatures: callers pass
// LIBROSA_PARAM_COUNT values; missing trailing values take librosa defaults.

#ifdef __cplusplus
extern "C" {
#endif

typedef enum {
    LIBROSA_PARAM_N_FFT = 0,             // default 2048
    LIBROSA_PARAM_HOP_LENGTH,            // default n_fft / 4
    LIBROSA_PARAM_WIN_LENGTH,            // default n_fft
    LIBROSA_PARAM_AGGREGATE_MEAN,        // 1 = frame means, 0 = per-frame values
    LIBROSA_PARAM_MFCC_N_MFCC,           // 0 = skip mfcc
    LIBROSA_PARAM_MFCC_N_MELS,           // default 128
    LIBROSA_PARAM_MFCC_FMIN,             // default 0
    LIBROSA_PARAM_MFCC_FMAX,             // <= 0 means sr / 2
    LIBROSA_PARAM_MEL_N_MELS,            // 0 = skip melspectrogram
    LIBROSA_PARAM_MEL_FMIN,              // default 0
    LIBROSA_PARAM_MEL_FMAX,              // <= 0 means sr / 2
    LIBROSA_PARAM_CHROMA_N_CHROMA,       // 0 = skip chroma_stft
    LIBROSA_PARAM_CONTRAST_N_BANDS,      // 0 = skip spectral_contrast
    LIBROSA_PARAM_CONTRAST_FMIN,         // default 200
    LIBROSA_PARAM_CONTRAST_QUANTILE,     // default 0.02
    LIBROSA_PARAM_TONNETZ,               // 1 = compute tonnetz
    LIBROSA_PARAM_TONNETZ_HOP_LENGTH,    // chroma_cqt hop, default 512
    LIBROSA_PARAM_TONNETZ_N_OCTAVES,     // default 7
    LIBROSA_PARAM_TONNETZ_BINS_PER_OCTAVE,  // default 36
    LIBROSA_PARAM_COUNT
} LibrosaParam;

typedef enum {
    LIBROSA_FEATURE_MFCC = 0,
    LIBROSA_FEATURE_MEL_SPECTROGRAM,
    LIBROSA_FEATURE_CHROMA_STFT,
    LIBROSA_FEATURE_SPECTRAL_CONTRAST,
    LIBROSA_FEATURE_TONNETZ,
    LIBROSA_FEATURE_COUNT
} LibrosaFeature;

typedef struct LibrosaFeaturesResult LibrosaFeaturesResult;

// Computes the requested features of mono float PCM. Returns NULL on invalid
// input or parameters. Free with librosa_features_free.
LibrosaFeaturesResult* librosa_features_compute(const float* samples, int numSamples,
                                                int sampleRate, const float* params,
                                                int numParams);

// Frames of a feature (1 when aggregated), 0 when the feature was not requested.
int librosa_features_num_frames(const LibrosaFeaturesResult* result, int feature);
// Bins (rows in librosa layout) of a feature, 0 when not requested.
int librosa_features_num_bins(const LibrosaFeaturesResult* result, int feature);
// Row-major [numFrames][numBins] values, NULL when not requested.
const float* librosa_features_data(const LibrosaFeaturesResult* result, int feature);
// STFT frame count of the analysed signal.
int librosa_features_stft_frames(const LibrosaFeaturesResult* result);

void librosa_features_free(LibrosaFeaturesResult* result);

#ifdef __cplusplus
}
#endif
