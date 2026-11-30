#include "LibrosaFeaturesBridge.h"

#include <vector>

#include "LibrosaFeatures.h"

using namespace audiostudio::librosa;

extern "C" {

int librosa_features_output_size(int nMfcc, int nMels, int nChroma, int contrastBands,
                                 int tonnetz) {
    return (nMfcc > 0 ? nMfcc : 0) + (nMels > 0 ? nMels : 0) + (nChroma > 0 ? nChroma : 0) +
           (contrastBands > 0 ? contrastBands + 1 : 0) + (tonnetz ? 6 : 0);
}

int librosa_features_compute_means(const float* samples, int numSamples, int sampleRate,
                                   int nFft, int hopLength, int winLength, int nMfcc,
                                   int mfccNMels, int nMels, int nChroma, int contrastBands,
                                   float contrastFmin, int tonnetz, float* out) {
    if (!samples || !out || numSamples <= 0 || sampleRate <= 0 || nFft <= 0 || nFft % 2 != 0 ||
        hopLength <= 0 || winLength <= 0 || winLength > nFft) {
        return -1;
    }
    const Matrix mag =
        stftMagnitude(samples, static_cast<size_t>(numSamples),
                      SpectrogramConfig{sampleRate, nFft, hopLength, winLength});
    if (mag.numFrames == 0) return -1;

    size_t pos = 0;
    auto append = [&](const std::vector<double>& v) {
        for (double x : v) out[pos++] = static_cast<float>(x);
    };
    if (nMfcc > 0) append(frameMean(mfcc(mag, sampleRate, nFft, nMfcc, mfccNMels > 0 ? mfccNMels : 128)));
    if (nMels > 0) append(frameMean(melSpectrogram(mag, sampleRate, nFft, nMels)));
    if (nChroma > 0) append(frameMean(chromaStft(mag, sampleRate, nFft, nChroma)));
    if (contrastBands > 0) {
        append(frameMean(spectralContrast(mag, sampleRate, nFft, contrastBands, contrastFmin)));
    }
    if (tonnetz) {
        const std::vector<float> y(samples, samples + numSamples);
        append(frameMean(tonnetzFromChroma(chromaCqt(y, sampleRate))));
    }
    return mag.numFrames;
}

}  // extern "C"
