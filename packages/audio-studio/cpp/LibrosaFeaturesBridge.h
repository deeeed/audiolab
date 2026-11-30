#pragma once

// C ABI for LibrosaFeatures (used by JNI, the iOS wrapper and WASM).

#ifdef __cplusplus
extern "C" {
#endif

// Number of floats librosa_features_compute_means writes for these options.
// A feature is skipped when its size parameter is 0 (tonnetz: flag 0/1).
int librosa_features_output_size(int nMfcc, int nMels, int nChroma, int contrastBands,
                                 int tonnetz);

// Computes frame-mean librosa features of mono float PCM and writes them to
// `out` (length librosa_features_output_size) in this order:
//   mfcc[nMfcc] | melspectrogram[nMels] | chroma_stft[nChroma] |
//   spectral_contrast[contrastBands + 1] | tonnetz[6]
// STFT-based features use nFft / hopLength / winLength (center=True, hann).
// MFCC uses mfccNMels mel bands (librosa default 128). tonnetz follows
// librosa.feature.tonnetz(y, sr) defaults (chroma_cqt, hop 512).
// Returns the number of STFT frames, or -1 on invalid input.
int librosa_features_compute_means(const float* samples, int numSamples, int sampleRate,
                                   int nFft, int hopLength, int winLength, int nMfcc,
                                   int mfccNMels, int nMels, int nChroma, int contrastBands,
                                   float contrastFmin, int tonnetz, float* out);

#ifdef __cplusplus
}
#endif
