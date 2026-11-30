#include "LibrosaFeaturesBridge.h"

#include <cmath>
#include <vector>

#include "LibrosaFeatures.h"

using namespace audiostudio::librosa;

struct LibrosaFeaturesResult {
    int stftFrames = 0;
    Matrix features[LIBROSA_FEATURE_COUNT];
};

namespace {

double param(const float* params, int numParams, LibrosaParam index, double fallback) {
    if (!params || index >= numParams || !std::isfinite(params[index])) return fallback;
    return params[index];
}

// Replaces a matrix by its frame mean (one frame).
Matrix aggregateMean(const Matrix& m) {
    Matrix out;
    out.numFrames = m.numFrames > 0 ? 1 : 0;
    out.numBins = m.numBins;
    for (double v : frameMean(m)) out.data.push_back(static_cast<float>(v));
    if (out.numFrames == 0) out.data.clear();
    return out;
}

}  // namespace

extern "C" {

LibrosaFeaturesResult* librosa_features_compute(const float* samples, int numSamples,
                                                int sampleRate, const float* params,
                                                int numParams) {
    auto p = [&](LibrosaParam index, double fallback) {
        return param(params, numParams, index, fallback);
    };
    const int nFft = static_cast<int>(p(LIBROSA_PARAM_N_FFT, 2048));
    const int hop = static_cast<int>(p(LIBROSA_PARAM_HOP_LENGTH, static_cast<double>(nFft / 4)));
    const int win = static_cast<int>(p(LIBROSA_PARAM_WIN_LENGTH, nFft));
    if (!samples || numSamples <= 0 || sampleRate <= 0 || nFft <= 0 || nFft % 2 != 0 ||
        hop <= 0 || win <= 0 || win > nFft) {
        return nullptr;
    }
    const bool mean = p(LIBROSA_PARAM_AGGREGATE_MEAN, 1) != 0;
    const double nyquist = sampleRate / 2.0;
    auto fmax = [&](LibrosaParam index) {
        const double v = p(index, -1);
        return v > 0 ? v : nyquist;
    };

    const Matrix mag = stftMagnitude(samples, static_cast<size_t>(numSamples),
                                     SpectrogramConfig{sampleRate, nFft, hop, win});
    if (mag.numFrames == 0) return nullptr;

    auto* result = new LibrosaFeaturesResult();
    result->stftFrames = mag.numFrames;
    auto store = [&](LibrosaFeature feature, Matrix m) {
        result->features[feature] = mean ? aggregateMean(m) : std::move(m);
    };

    const int nMfcc = static_cast<int>(p(LIBROSA_PARAM_MFCC_N_MFCC, 0));
    if (nMfcc > 0 && p(LIBROSA_PARAM_MFCC_N_MELS, 128) < 1) {
        delete result;
        return nullptr;
    }
    if (nMfcc > 0) {
        store(LIBROSA_FEATURE_MFCC,
              mfcc(mag, sampleRate, nFft, nMfcc, static_cast<int>(p(LIBROSA_PARAM_MFCC_N_MELS, 128)),
                   p(LIBROSA_PARAM_MFCC_FMIN, 0), fmax(LIBROSA_PARAM_MFCC_FMAX)));
    }
    const int nMels = static_cast<int>(p(LIBROSA_PARAM_MEL_N_MELS, 0));
    if (nMels > 0) {
        store(LIBROSA_FEATURE_MEL_SPECTROGRAM,
              melSpectrogram(mag, sampleRate, nFft, nMels, p(LIBROSA_PARAM_MEL_FMIN, 0),
                             fmax(LIBROSA_PARAM_MEL_FMAX)));
    }
    const int nChroma = static_cast<int>(p(LIBROSA_PARAM_CHROMA_N_CHROMA, 0));
    if (nChroma > 0) store(LIBROSA_FEATURE_CHROMA_STFT, chromaStft(mag, sampleRate, nFft, nChroma));

    const int nBands = static_cast<int>(p(LIBROSA_PARAM_CONTRAST_N_BANDS, 0));
    if (nBands > 0) {
        const double quantile = p(LIBROSA_PARAM_CONTRAST_QUANTILE, 0.02);
        const double cfmin = p(LIBROSA_PARAM_CONTRAST_FMIN, 200);
        // librosa: every band edge below the top one must stay under Nyquist.
        if (!(quantile > 0 && quantile < 1) || cfmin <= 0 ||
            cfmin * std::pow(2.0, nBands - 1) >= nyquist) {
            delete result;
            return nullptr;
        }
        Matrix contrast = spectralContrast(mag, sampleRate, nFft, nBands, cfmin, quantile);
        if (contrast.numFrames == 0) {  // a band has no frequency bins
            delete result;
            return nullptr;
        }
        store(LIBROSA_FEATURE_SPECTRAL_CONTRAST, std::move(contrast));
    }

    if (p(LIBROSA_PARAM_TONNETZ, 0) != 0) {
        const int cqtHop = static_cast<int>(p(LIBROSA_PARAM_TONNETZ_HOP_LENGTH, 512));
        const int nOctaves = static_cast<int>(p(LIBROSA_PARAM_TONNETZ_N_OCTAVES, 7));
        const int binsPerOctave = static_cast<int>(p(LIBROSA_PARAM_TONNETZ_BINS_PER_OCTAVE, 36));
        // librosa.chroma_cqt requires bins_per_octave to be a multiple of n_chroma (12).
        if (cqtHop <= 0 || nOctaves <= 0 || binsPerOctave < 12 || binsPerOctave % 12 != 0) {
            delete result;
            return nullptr;
        }
        const std::vector<float> y(samples, samples + numSamples);
        const Matrix chroma = chromaCqt(y, sampleRate, cqtHop, 12, nOctaves, binsPerOctave);
        if (chroma.numFrames == 0) {  // CQT basis would exceed Nyquist
            delete result;
            return nullptr;
        }
        store(LIBROSA_FEATURE_TONNETZ, tonnetzFromChroma(chroma));
    }
    return result;
}

int librosa_features_num_frames(const LibrosaFeaturesResult* result, int feature) {
    if (!result || feature < 0 || feature >= LIBROSA_FEATURE_COUNT) return 0;
    return result->features[feature].numFrames;
}

int librosa_features_num_bins(const LibrosaFeaturesResult* result, int feature) {
    if (!result || feature < 0 || feature >= LIBROSA_FEATURE_COUNT) return 0;
    return result->features[feature].numFrames > 0 ? result->features[feature].numBins : 0;
}

const float* librosa_features_data(const LibrosaFeaturesResult* result, int feature) {
    if (!result || feature < 0 || feature >= LIBROSA_FEATURE_COUNT) return nullptr;
    const Matrix& m = result->features[feature];
    return m.numFrames > 0 ? m.data.data() : nullptr;
}

int librosa_features_stft_frames(const LibrosaFeaturesResult* result) {
    return result ? result->stftFrames : 0;
}

void librosa_features_free(LibrosaFeaturesResult* result) { delete result; }

}  // extern "C"
