// Host-side parity test for LibrosaFeatures against librosa reference values.
//
// Build and run: packages/audio-studio/scripts/librosa-parity/run_parity_test.sh
// Regenerate fixtures: scripts/librosa-parity/generate_fixtures.py

#include <cmath>
#include <cstdint>
#include <cstdio>
#include <fstream>
#include <map>
#include <sstream>
#include <string>
#include <vector>

#include "../LibrosaFeatures.h"

using audiostudio::librosa::Matrix;
using audiostudio::librosa::SpectrogramConfig;

namespace {

// Same recipe as generate_fixtures.py.
constexpr int kSr = 16000;
constexpr int kNFft = 1024;
constexpr int kHop = 160;
constexpr int kWin = 400;
constexpr int kNMfcc = 40;
constexpr int kNMels = 128;

bool readWav16(const std::string& path, std::vector<float>& out, int& sampleRate) {
    std::ifstream f(path, std::ios::binary);
    if (!f) return false;
    char riff[12];
    f.read(riff, 12);
    if (std::string(riff, 4) != "RIFF" || std::string(riff + 8, 4) != "WAVE") return false;
    int channels = 0, bits = 0;
    while (f) {
        char id[4];
        uint32_t size = 0;
        f.read(id, 4);
        f.read(reinterpret_cast<char*>(&size), 4);
        if (!f) break;
        const std::string chunk(id, 4);
        if (chunk == "fmt ") {
            std::vector<char> fmt(size);
            f.read(fmt.data(), size);
            channels = *reinterpret_cast<uint16_t*>(&fmt[2]);
            sampleRate = static_cast<int>(*reinterpret_cast<uint32_t*>(&fmt[4]));
            bits = *reinterpret_cast<uint16_t*>(&fmt[14]);
        } else if (chunk == "data") {
            if (channels != 1 || bits != 16) return false;
            std::vector<int16_t> pcm(size / 2);
            f.read(reinterpret_cast<char*>(pcm.data()), size);
            out.resize(pcm.size());
            // Same scaling as librosa/soundfile for int16.
            for (size_t i = 0; i < pcm.size(); ++i) out[i] = pcm[i] / 32768.0f;
            return true;
        } else {
            f.seekg(size + (size & 1), std::ios::cur);
        }
    }
    return false;
}

std::map<std::string, std::vector<double>> readExpected(const std::string& path) {
    std::map<std::string, std::vector<double>> out;
    std::ifstream f(path);
    std::string line;
    while (std::getline(f, line)) {
        if (line.empty() || line[0] == '#') continue;
        std::istringstream ss(line);
        std::string key;
        size_t n = 0;
        ss >> key >> n;
        std::vector<double> v(n);
        for (size_t i = 0; i < n; ++i) ss >> v[i];
        out[key] = v;
    }
    return out;
}

struct Check {
    std::string key;
    double absTol;
    double relTol;
};

// Returns true when every element satisfies |a-e| <= absTol + relTol*|e|.
bool compare(const std::string& fixture, const Check& c, const std::vector<double>& actual,
             const std::vector<double>& expected) {
    if (actual.size() != expected.size()) {
        std::printf("  FAIL %-18s size %zu != expected %zu\n", c.key.c_str(), actual.size(),
                    expected.size());
        return false;
    }
    double maxAbs = 0.0, worstRatio = 0.0;
    size_t worstIdx = 0;
    for (size_t i = 0; i < actual.size(); ++i) {
        const double err = std::fabs(actual[i] - expected[i]);
        const double allowed = c.absTol + c.relTol * std::fabs(expected[i]);
        maxAbs = std::max(maxAbs, err);
        const double ratio = err / allowed;
        if (ratio > worstRatio) {
            worstRatio = ratio;
            worstIdx = i;
        }
    }
    const bool ok = worstRatio <= 1.0;
    std::printf("  %s %-18s maxAbsErr=%.3g worst[%zu] got=%.6g want=%.6g (%.2fx tol)\n",
                ok ? "ok  " : "FAIL", c.key.c_str(), maxAbs, worstIdx, actual[worstIdx],
                expected[worstIdx], worstRatio);
    (void)fixture;
    return ok;
}

}  // namespace

int main(int argc, char** argv) {
    const std::string dir = argc > 1 ? argv[1] : "librosa-fixtures";
    const std::string assets = argc > 2 ? argv[2] : "../../test-assets";
    const std::vector<std::pair<std::string, std::string>> fixtures = {
        {"jfk", assets + "/jfk.wav"},
        {"recorder_hello_world", assets + "/recorder_hello_world.wav"},
        {"synthetic_tones_16k", dir + "/synthetic_tones_16k.wav"},
    };

    bool allOk = true;
    for (const auto& [name, wavPath] : fixtures) {
        std::vector<float> y;
        int sr = 0;
        if (!readWav16(wavPath, y, sr) || sr != kSr) {
            std::printf("FAIL %s: cannot read 16 kHz mono int16 WAV %s\n", name.c_str(),
                        wavPath.c_str());
            allOk = false;
            continue;
        }
        auto expected = readExpected(dir + "/" + name + ".expected");
        std::printf("%s (%zu samples)\n", name.c_str(), y.size());

        SpectrogramConfig cfg{kSr, kNFft, kHop, kWin};
        const Matrix mag = audiostudio::librosa::stftMagnitude(y.data(), y.size(), cfg);
        const Matrix mel = audiostudio::librosa::melSpectrogram(mag, kSr, kNFft, kNMels);
        const Matrix mf = audiostudio::librosa::mfcc(mag, kSr, kNFft, kNMfcc);
        const Matrix chroma = audiostudio::librosa::chromaStft(mag, kSr, kNFft, 12);
        const Matrix contrast =
            audiostudio::librosa::spectralContrast(mag, kSr, kNFft, 7, 100.0);
        const Matrix chromaCqt = audiostudio::librosa::chromaCqt(y, kSr);
        const Matrix tonnetz = audiostudio::librosa::tonnetzFromChroma(chromaCqt);

        std::map<std::string, std::vector<double>> actual = {
            {"stft_frames", {static_cast<double>(mag.numFrames)}},
            {"stft_mag_mean", audiostudio::librosa::frameMean(mag)},
            {"mel_mean", audiostudio::librosa::frameMean(mel)},
            {"mfcc_mean", audiostudio::librosa::frameMean(mf)},
            {"tuning_stft", {audiostudio::librosa::estimateTuning(mag, kSr, kNFft, 12)}},
            {"chroma_stft_mean", audiostudio::librosa::frameMean(chroma)},
            {"contrast_mean", audiostudio::librosa::frameMean(contrast)},
            {"tuning_cqt",
             {audiostudio::librosa::estimateTuning(
                 audiostudio::librosa::stftMagnitude(y.data(), y.size(), {kSr, 2048, 512, 2048}),
                 kSr, 2048, 36)}},
            {"chroma_cqt_mean", audiostudio::librosa::frameMean(chromaCqt)},
            {"tonnetz_mean", audiostudio::librosa::frameMean(tonnetz)},
        };
        const std::vector<Check> checks = {
            {"stft_frames", 0.0, 0.0},
            {"stft_mag_mean", 1e-5, 1e-4},
            {"mel_mean", 1e-8, 1e-4},
            {"mfcc_mean", 1e-3, 1e-4},
            {"tuning_stft", 1e-9, 0.0},
            {"chroma_stft_mean", 1e-4, 1e-4},
            // dB of near-silent bands amplifies float32-vs-float64 FFT noise
            // (kiss_fft is float32, numpy uses float64); 0.01 dB is negligible.
            {"contrast_mean", 1e-2, 1e-4},
            {"tuning_cqt", 1e-9, 0.0},
            {"chroma_cqt_mean", 1e-3, 1e-3},
            {"tonnetz_mean", 1e-3, 1e-3},
        };
        for (const auto& c : checks) {
            allOk &= compare(name, c, actual[c.key], expected[c.key]);
        }
    }
    std::printf(allOk ? "\nALL PARITY CHECKS PASSED\n" : "\nPARITY CHECKS FAILED\n");
    return allOk ? 0 : 1;
}
