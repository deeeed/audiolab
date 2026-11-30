#pragma once

// librosa-compatible feature extraction (reference: librosa 0.11.0).
//
// Reproduces librosa's numerics so models trained on librosa features in Python
// can run on device with the same inputs. Matrices are row-major, one row per
// frame: element (frame t, bin k) is at [t * numBins + k].
//
// Parity with librosa is covered by cpp/tests/librosa_parity_test.cpp.

#include <cstddef>
#include <vector>

namespace audiostudio {
namespace librosa {

struct SpectrogramConfig {
    int sampleRate = 22050;
    int nFft = 2048;
    int hopLength = 512;   // librosa default: nFft / 4
    int winLength = 2048;  // librosa default: nFft
};

struct Matrix {
    int numFrames = 0;
    int numBins = 0;
    std::vector<float> data;  // [numFrames * numBins]
};

// |stft(y)| with center=True, pad_mode="constant", periodic Hann window of
// winLength zero-padded (centered) to nFft. numBins = nFft / 2 + 1.
Matrix stftMagnitude(const float* y, size_t numSamples, const SpectrogramConfig& config);

// librosa.filters.mel (Slaney mel scale, norm="slaney"), shape [nMels][nFft/2+1].
std::vector<double> melFilterbank(int sampleRate, int nFft, int nMels, double fmin, double fmax);

// librosa.feature.melspectrogram from a magnitude spectrogram, power=2.
Matrix melSpectrogram(const Matrix& stftMag, int sampleRate, int nFft, int nMels,
                      double fmin = 0.0, double fmax = -1.0 /* sr/2 */);

// librosa.power_to_db(S, ref=1.0, amin=1e-10, top_db=80.0), in place.
void powerToDb(Matrix& power, double amin = 1e-10, double topDb = 80.0);

// librosa.feature.mfcc(y, n_mfcc, n_mels, fmin, fmax), DCT-II ortho, no lifter.
Matrix mfcc(const Matrix& stftMag, int sampleRate, int nFft, int nMfcc, int nMels = 128,
            double fmin = 0.0, double fmax = -1.0 /* sr/2 */);

// librosa.estimate_tuning(S=stftMag, sr, bins_per_octave), using piptrack with
// its defaults (fmin=150, fmax=4000, threshold=0.1) and resolution=0.01.
double estimateTuning(const Matrix& stftMag, int sampleRate, int nFft, int binsPerOctave = 12);

// librosa.filters.chroma(sr, n_fft, n_chroma, tuning), shape [nChroma][nFft/2+1].
std::vector<double> chromaFilterbank(int sampleRate, int nFft, int nChroma, double tuning);

// librosa.feature.chroma_stft(S=stftMag, sr, n_chroma, tuning=None, norm=inf).
// Uses the spectrogram as given (pass a magnitude spectrogram to match S=np.abs(stft)).
Matrix chromaStft(const Matrix& stftMag, int sampleRate, int nFft, int nChroma = 12);

// librosa.feature.spectral_contrast(S=stftMag, sr, n_bands, fmin, quantile=0.02,
// linear=False). numBins = nBands + 1.
Matrix spectralContrast(const Matrix& stftMag, int sampleRate, int nFft, int nBands = 6,
                        double fmin = 200.0, double quantile = 0.02);

// librosa.resample(y, orig_sr=2, target_sr=1, res_type="soxr_hq", scale=True).
// soxr is approximated by a linear-phase Kaiser-windowed sinc low-pass with the
// same passband/stopband specification (in-band differences are negligible).
std::vector<float> downsampleBy2(const std::vector<float>& y);

// |librosa.cqt(y, sr, hop_length, fmin, n_bins, bins_per_octave, tuning)| with
// filter_scale=1, norm=1, sparsity=0.01, window="hann", scale=True.
// fmin <= 0 means C1; tuningIsKnown=false estimates tuning like librosa (tuning=None).
Matrix cqtMagnitude(const std::vector<float>& y, int sampleRate, int hopLength, double fmin,
                    int nBins, int binsPerOctave, bool tuningIsKnown = false,
                    double tuning = 0.0);

// librosa.feature.chroma_cqt(y, sr) with defaults (hop 512, C1, 7 octaves, 36 bpo).
Matrix chromaCqt(const std::vector<float>& y, int sampleRate, int hopLength = 512,
                 int nChroma = 12, int nOctaves = 7, int binsPerOctave = 36);

// librosa.feature.tonnetz(chroma=...) applied to a chromagram (numBins = 12).
Matrix tonnetzFromChroma(const Matrix& chroma);

// Mean over frames for each bin (np.mean(X, axis=1) in librosa layout).
std::vector<double> frameMean(const Matrix& m);

}  // namespace librosa
}  // namespace audiostudio
