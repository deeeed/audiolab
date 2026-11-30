#include "LibrosaFeatures.h"

#include <algorithm>
#include <cmath>

#include "kiss_fft/kiss_fftr.h"

namespace audiostudio {
namespace librosa {

namespace {

constexpr double kPi = 3.14159265358979323846;

// scipy.signal.get_window("hann", n, fftbins=True): periodic Hann.
std::vector<double> periodicHann(int n) {
    std::vector<double> w(n);
    for (int i = 0; i < n; ++i) {
        w[i] = 0.5 - 0.5 * std::cos(2.0 * kPi * i / n);
    }
    return w;
}

// Slaney mel scale (librosa htk=False).
double hzToMel(double hz) {
    const double fSp = 200.0 / 3.0;
    const double minLogHz = 1000.0;
    const double minLogMel = minLogHz / fSp;
    const double logStep = std::log(6.4) / 27.0;
    if (hz >= minLogHz) {
        return minLogMel + std::log(hz / minLogHz) / logStep;
    }
    return hz / fSp;
}

double melToHz(double mel) {
    const double fSp = 200.0 / 3.0;
    const double minLogHz = 1000.0;
    const double minLogMel = minLogHz / fSp;
    const double logStep = std::log(6.4) / 27.0;
    if (mel >= minLogMel) {
        return minLogHz * std::exp(logStep * (mel - minLogMel));
    }
    return fSp * mel;
}

}  // namespace

Matrix stftMagnitude(const float* y, size_t numSamples, const SpectrogramConfig& config) {
    const int nFft = config.nFft;
    const int hop = config.hopLength;
    const int winLength = config.winLength;
    const int numBins = nFft / 2 + 1;

    // Window of winLength, centered inside nFft (librosa.util.pad_center).
    std::vector<double> window(nFft, 0.0);
    const std::vector<double> hann = periodicHann(winLength);
    const int lpad = (nFft - winLength) / 2;
    for (int i = 0; i < winLength; ++i) window[lpad + i] = hann[i];

    // center=True, pad_mode="constant": nFft/2 zeros on both sides.
    const size_t pad = static_cast<size_t>(nFft / 2);
    const size_t paddedLength = numSamples + 2 * pad;

    Matrix out;
    out.numBins = numBins;
    out.numFrames = paddedLength < static_cast<size_t>(nFft)
                        ? 0
                        : static_cast<int>(1 + (paddedLength - nFft) / hop);
    out.data.assign(static_cast<size_t>(out.numFrames) * numBins, 0.0f);

    kiss_fftr_cfg cfg = kiss_fftr_alloc(nFft, 0, nullptr, nullptr);
    std::vector<kiss_fft_scalar> frame(nFft);
    std::vector<kiss_fft_cpx> spectrum(numBins);

    for (int t = 0; t < out.numFrames; ++t) {
        const long start = static_cast<long>(t) * hop - static_cast<long>(pad);
        for (int i = 0; i < nFft; ++i) {
            const long idx = start + i;
            const double sample =
                (idx >= 0 && idx < static_cast<long>(numSamples)) ? y[idx] : 0.0;
            frame[i] = static_cast<kiss_fft_scalar>(sample * window[i]);
        }
        kiss_fftr(cfg, frame.data(), spectrum.data());
        float* row = &out.data[static_cast<size_t>(t) * numBins];
        for (int k = 0; k < numBins; ++k) {
            row[k] = static_cast<float>(
                std::hypot(static_cast<double>(spectrum[k].r), static_cast<double>(spectrum[k].i)));
        }
    }
    kiss_fftr_free(cfg);
    return out;
}

std::vector<double> melFilterbank(int sampleRate, int nFft, int nMels, double fmin, double fmax) {
    if (fmax < 0) fmax = sampleRate / 2.0;
    const int numBins = nFft / 2 + 1;

    std::vector<double> fftFreqs(numBins);
    for (int k = 0; k < numBins; ++k) fftFreqs[k] = static_cast<double>(k) * sampleRate / nFft;

    // mel_frequencies(n_mels + 2, fmin, fmax): linspace on the mel axis.
    const double minMel = hzToMel(fmin);
    const double maxMel = hzToMel(fmax);
    std::vector<double> melF(nMels + 2);
    for (int i = 0; i < nMels + 2; ++i) {
        const double mel = minMel + (maxMel - minMel) * i / (nMels + 1);
        melF[i] = melToHz(mel);
    }

    std::vector<double> weights(static_cast<size_t>(nMels) * numBins, 0.0);
    for (int m = 0; m < nMels; ++m) {
        const double fdiffLo = melF[m + 1] - melF[m];
        const double fdiffHi = melF[m + 2] - melF[m + 1];
        const double enorm = 2.0 / (melF[m + 2] - melF[m]);  // norm="slaney"
        for (int k = 0; k < numBins; ++k) {
            const double lower = -(melF[m] - fftFreqs[k]) / fdiffLo;
            const double upper = (melF[m + 2] - fftFreqs[k]) / fdiffHi;
            weights[static_cast<size_t>(m) * numBins + k] =
                std::max(0.0, std::min(lower, upper)) * enorm;
        }
    }
    return weights;
}

Matrix melSpectrogram(const Matrix& stftMag, int sampleRate, int nFft, int nMels,
                      double fmin, double fmax) {
    const int numBins = stftMag.numBins;
    const std::vector<double> basis = melFilterbank(sampleRate, nFft, nMels, fmin, fmax);

    Matrix out;
    out.numFrames = stftMag.numFrames;
    out.numBins = nMels;
    out.data.assign(static_cast<size_t>(out.numFrames) * nMels, 0.0f);

    std::vector<double> power(numBins);
    for (int t = 0; t < stftMag.numFrames; ++t) {
        const float* mag = &stftMag.data[static_cast<size_t>(t) * numBins];
        for (int k = 0; k < numBins; ++k) power[k] = static_cast<double>(mag[k]) * mag[k];
        float* row = &out.data[static_cast<size_t>(t) * nMels];
        for (int m = 0; m < nMels; ++m) {
            const double* w = &basis[static_cast<size_t>(m) * numBins];
            double acc = 0.0;
            for (int k = 0; k < numBins; ++k) acc += w[k] * power[k];
            row[m] = static_cast<float>(acc);
        }
    }
    return out;
}

void powerToDb(Matrix& power, double amin, double topDb) {
    double maxDb = -INFINITY;
    for (float& v : power.data) {
        const double db = 10.0 * std::log10(std::max(amin, static_cast<double>(v)));
        v = static_cast<float>(db);
        maxDb = std::max(maxDb, db);
    }
    if (topDb >= 0) {
        const float floorDb = static_cast<float>(maxDb - topDb);
        for (float& v : power.data) v = std::max(v, floorDb);
    }
}

Matrix mfcc(const Matrix& stftMag, int sampleRate, int nFft, int nMfcc, int nMels) {
    Matrix logMel = melSpectrogram(stftMag, sampleRate, nFft, nMels);
    powerToDb(logMel);

    // DCT-II with norm="ortho" along the mel axis, keep the first nMfcc.
    std::vector<double> dct(static_cast<size_t>(nMfcc) * nMels);
    for (int k = 0; k < nMfcc; ++k) {
        const double scale = k == 0 ? std::sqrt(1.0 / nMels) : std::sqrt(2.0 / nMels);
        for (int n = 0; n < nMels; ++n) {
            dct[static_cast<size_t>(k) * nMels + n] =
                scale * std::cos(kPi * k * (2.0 * n + 1.0) / (2.0 * nMels));
        }
    }

    Matrix out;
    out.numFrames = logMel.numFrames;
    out.numBins = nMfcc;
    out.data.assign(static_cast<size_t>(out.numFrames) * nMfcc, 0.0f);
    for (int t = 0; t < logMel.numFrames; ++t) {
        const float* x = &logMel.data[static_cast<size_t>(t) * nMels];
        float* row = &out.data[static_cast<size_t>(t) * nMfcc];
        for (int k = 0; k < nMfcc; ++k) {
            const double* d = &dct[static_cast<size_t>(k) * nMels];
            double acc = 0.0;
            for (int n = 0; n < nMels; ++n) acc += d[n] * x[n];
            row[k] = static_cast<float>(acc);
        }
    }
    return out;
}

double estimateTuning(const Matrix& stftMag, int sampleRate, int nFft, int binsPerOctave) {
    // piptrack defaults.
    const double fmin = 150.0;
    const double fmax = std::min(4000.0, sampleRate / 2.0);
    const float threshold = 0.1f;
    const int n = stftMag.numBins;

    std::vector<float> pitches;
    std::vector<float> mags;
    std::vector<float> masked(n);
    for (int t = 0; t < stftMag.numFrames; ++t) {
        const float* S = &stftMag.data[static_cast<size_t>(t) * n];
        float maxS = 0.0f;
        for (int k = 0; k < n; ++k) maxS = std::max(maxS, S[k]);
        const float ref = threshold * maxS;
        for (int k = 0; k < n; ++k) masked[k] = S[k] > ref ? S[k] : 0.0f;

        for (int k = 0; k < n; ++k) {
            const double freq = static_cast<double>(k) * sampleRate / nFft;
            if (!(fmin <= freq && freq < fmax)) continue;
            // util.localmax: first element False, last compares to its left neighbour.
            bool isMax;
            if (k == 0) {
                isMax = false;
            } else if (k == n - 1) {
                isMax = masked[k] > masked[k - 1];
            } else {
                isMax = masked[k] > masked[k - 1] && masked[k] >= masked[k + 1];
            }
            if (!isMax) continue;

            // _parabolic_interpolation (0 at the edges) and np.gradient.
            float shift = 0.0f;
            float avg;
            if (k > 0 && k < n - 1) {
                const float a = S[k + 1] + S[k - 1] - 2.0f * S[k];
                const float b = (S[k + 1] - S[k - 1]) / 2.0f;
                shift = std::fabs(b) >= std::fabs(a) ? 0.0f : -b / a;
                avg = (S[k + 1] - S[k - 1]) / 2.0f;
            } else {
                avg = k == 0 ? S[1] - S[0] : S[n - 1] - S[n - 2];
            }
            const float dskew = 0.5f * avg * shift;
            pitches.push_back(static_cast<float>((k + static_cast<double>(shift)) * sampleRate / nFft));
            mags.push_back(S[k] + dskew);
        }
    }

    // estimate_tuning: keep pitches whose magnitude is >= the median.
    std::vector<float> positive;
    std::vector<float> positiveMags;
    for (size_t i = 0; i < pitches.size(); ++i) {
        if (pitches[i] > 0) {
            positive.push_back(pitches[i]);
            positiveMags.push_back(mags[i]);
        }
    }
    float medianMag = 0.0f;
    if (!positiveMags.empty()) {
        std::vector<float> sorted = positiveMags;
        std::sort(sorted.begin(), sorted.end());
        const size_t m = sorted.size();
        medianMag = m % 2 ? sorted[m / 2] : (sorted[m / 2 - 1] + sorted[m / 2]) / 2.0f;
    }

    // pitch_tuning(resolution=0.01): histogram of the residual to the nearest bin.
    const int nHist = 100;
    std::vector<double> edges(nHist + 1);
    for (int i = 0; i <= nHist; ++i) edges[i] = -0.5 + i * (1.0 / nHist);
    edges[nHist] = 0.5;
    std::vector<int> counts(nHist, 0);
    bool any = false;
    for (size_t i = 0; i < positive.size(); ++i) {
        if (!(positiveMags[i] >= medianMag)) continue;
        // hz_to_octs in float32, as librosa does for a float32 spectrogram.
        const float octs = std::log2(positive[i] / 27.5f);
        float residual = std::fmod(binsPerOctave * octs, 1.0f);
        if (residual < 0) residual += 1.0f;
        if (residual >= 0.5f) residual -= 1.0f;
        const double x = residual;
        if (x < edges[0] || x > edges[nHist]) continue;
        // numpy.histogram index computation for uniform bins.
        int idx = static_cast<int>((x - edges[0]) * nHist / (edges[nHist] - edges[0]));
        if (idx == nHist) idx -= 1;
        if (x < edges[idx]) idx -= 1;
        if (idx != nHist - 1 && x >= edges[idx + 1]) idx += 1;
        counts[idx] += 1;
        any = true;
    }
    if (!any) return 0.0;
    int best = 0;
    for (int i = 1; i < nHist; ++i) {
        if (counts[i] > counts[best]) best = i;
    }
    return edges[best];
}

std::vector<double> chromaFilterbank(int sampleRate, int nFft, int nChroma, double tuning) {
    const double ctroct = 5.0;
    const double octwidth = 2.0;

    // frequencies = linspace(0, sr, n_fft, endpoint=False)[1:], in chroma bins.
    std::vector<double> frqbins(nFft);
    const double a440 = 440.0 * std::pow(2.0, tuning / nChroma);
    for (int k = 1; k < nFft; ++k) {
        const double freq = static_cast<double>(k) * sampleRate / nFft;
        frqbins[k] = nChroma * std::log2(freq / (a440 / 16.0));
    }
    frqbins[0] = frqbins[1] - 1.5 * nChroma;

    std::vector<double> binwidth(nFft);
    for (int k = 0; k < nFft - 1; ++k) binwidth[k] = std::max(frqbins[k + 1] - frqbins[k], 1.0);
    binwidth[nFft - 1] = 1.0;

    const double nChroma2 = std::round(nChroma / 2.0);
    std::vector<double> wts(static_cast<size_t>(nChroma) * nFft);
    for (int c = 0; c < nChroma; ++c) {
        for (int k = 0; k < nFft; ++k) {
            double d = frqbins[k] - c + nChroma2 + 10.0 * nChroma;
            d = d - nChroma * std::floor(d / nChroma) - nChroma2;  // np.remainder
            const double z = 2.0 * d / binwidth[k];
            wts[static_cast<size_t>(c) * nFft + k] = std::exp(-0.5 * z * z);
        }
    }
    // normalize(norm=2, axis=0): unit L2 norm per frequency column.
    const double tiny = 2.2250738585072014e-308;
    for (int k = 0; k < nFft; ++k) {
        double sumSq = 0.0;
        for (int c = 0; c < nChroma; ++c) {
            const double v = wts[static_cast<size_t>(c) * nFft + k];
            sumSq += v * v;
        }
        double length = std::sqrt(sumSq);
        if (length < tiny) length = 1.0;
        const double octWeight =
            std::exp(-0.5 * std::pow((frqbins[k] / nChroma - ctroct) / octwidth, 2.0));
        for (int c = 0; c < nChroma; ++c) {
            double& v = wts[static_cast<size_t>(c) * nFft + k];
            v = v / length * octWeight;
        }
    }

    // base_c: roll by -3 so row 0 is C; keep the first nFft/2 + 1 columns (float32).
    const int numBins = nFft / 2 + 1;
    const int roll = 3 * (nChroma / 12);
    std::vector<double> out(static_cast<size_t>(nChroma) * numBins);
    for (int c = 0; c < nChroma; ++c) {
        const int src = (c + roll) % nChroma;
        for (int k = 0; k < numBins; ++k) {
            out[static_cast<size_t>(c) * numBins + k] =
                static_cast<float>(wts[static_cast<size_t>(src) * nFft + k]);
        }
    }
    return out;
}

Matrix chromaStft(const Matrix& stftMag, int sampleRate, int nFft, int nChroma) {
    const double tuning = estimateTuning(stftMag, sampleRate, nFft, nChroma);
    const std::vector<double> fb = chromaFilterbank(sampleRate, nFft, nChroma, tuning);
    const int numBins = stftMag.numBins;
    const float tiny = 1.17549435e-38f;  // np.finfo(np.float32).tiny

    Matrix out;
    out.numFrames = stftMag.numFrames;
    out.numBins = nChroma;
    out.data.assign(static_cast<size_t>(out.numFrames) * nChroma, 0.0f);
    for (int t = 0; t < stftMag.numFrames; ++t) {
        const float* S = &stftMag.data[static_cast<size_t>(t) * numBins];
        float* row = &out.data[static_cast<size_t>(t) * nChroma];
        float maxAbs = 0.0f;
        for (int c = 0; c < nChroma; ++c) {
            const double* w = &fb[static_cast<size_t>(c) * numBins];
            double acc = 0.0;
            for (int k = 0; k < numBins; ++k) acc += w[k] * S[k];
            row[c] = static_cast<float>(acc);
            maxAbs = std::max(maxAbs, std::fabs(row[c]));
        }
        // normalize(norm=inf) per frame.
        const float length = maxAbs < tiny ? 1.0f : maxAbs;
        for (int c = 0; c < nChroma; ++c) row[c] /= length;
    }
    return out;
}

Matrix spectralContrast(const Matrix& stftMag, int sampleRate, int nFft, int nBands,
                        double fmin, double quantile) {
    const int numBins = stftMag.numBins;
    const int numFrames = stftMag.numFrames;
    std::vector<double> freq(numBins);
    for (int k = 0; k < numBins; ++k) freq[k] = static_cast<double>(k) * sampleRate / nFft;

    std::vector<double> octa(nBands + 2, 0.0);
    for (int i = 1; i < nBands + 2; ++i) octa[i] = fmin * std::pow(2.0, i - 1);

    const int nOut = nBands + 1;
    std::vector<double> peak(static_cast<size_t>(numFrames) * nOut, 0.0);
    std::vector<double> valley(static_cast<size_t>(numFrames) * nOut, 0.0);
    std::vector<float> sub;
    for (int b = 0; b < nOut; ++b) {
        const double fLow = octa[b];
        const double fHigh = octa[b + 1];
        int first = -1, last = -1;
        for (int k = 0; k < numBins; ++k) {
            if (freq[k] >= fLow && freq[k] <= fHigh) {
                if (first < 0) first = k;
                last = k;
            }
        }
        if (first < 0) continue;
        int lo = first, hi = last;    // inclusive selection
        if (b > 0) lo = first - 1;
        if (b == nBands) hi = numBins - 1;
        const int count = hi - lo + 1;  // np.sum(current_band)
        int used = count;
        if (b < nBands) used -= 1;      // sub_band[..., :-1, :]
        const int q = std::max(1, static_cast<int>(std::nearbyint(quantile * count)));

        sub.resize(used);
        for (int t = 0; t < numFrames; ++t) {
            const float* S = &stftMag.data[static_cast<size_t>(t) * numBins];
            for (int i = 0; i < used; ++i) sub[i] = S[lo + i];
            std::sort(sub.begin(), sub.end());
            double v = 0.0, p = 0.0;
            for (int i = 0; i < q; ++i) {
                v += sub[i];
                p += sub[used - q + i];
            }
            valley[static_cast<size_t>(t) * nOut + b] = static_cast<float>(v / q);
            peak[static_cast<size_t>(t) * nOut + b] = static_cast<float>(p / q);
        }
    }

    // power_to_db(peak) - power_to_db(valley), each with its own top_db clamp.
    auto toDb = [](std::vector<double>& x) {
        double maxDb = -INFINITY;
        for (double& v : x) {
            v = 10.0 * std::log10(std::max(1e-10, v));
            maxDb = std::max(maxDb, v);
        }
        for (double& v : x) v = std::max(v, maxDb - 80.0);
    };
    toDb(peak);
    toDb(valley);

    Matrix out;
    out.numFrames = numFrames;
    out.numBins = nOut;
    out.data.resize(static_cast<size_t>(numFrames) * nOut);
    for (size_t i = 0; i < out.data.size(); ++i) out.data[i] = static_cast<float>(peak[i] - valley[i]);
    return out;
}

std::vector<double> frameMean(const Matrix& m) {
    std::vector<double> mean(m.numBins, 0.0);
    if (m.numFrames == 0) return mean;
    for (int t = 0; t < m.numFrames; ++t) {
        const float* row = &m.data[static_cast<size_t>(t) * m.numBins];
        for (int k = 0; k < m.numBins; ++k) mean[k] += row[k];
    }
    for (double& v : mean) v /= m.numFrames;
    return mean;
}

}  // namespace librosa
}  // namespace audiostudio
