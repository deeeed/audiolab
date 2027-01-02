// Runs the shared C++ core on this machine, for tests and benchmarks.
//
//   tinyasr-host transcribe <model> <vad> <paragraphs|-> <language> <threads> <beam> <wav>...
//   tinyasr-host stream     <model> <vad> <paragraphs|-> <language> <threads> <beam> <wav>...
//   tinyasr-host detect     <tinylid> <vad> <candidates|-> <threads> <wav>...
//
// Prints one JSON object per line: first the load result, then one per WAV file.

#include <sys/resource.h>

#include <chrono>
#include <cstdio>
#include <cstdlib>
#include <iostream>
#include <string>
#include <vector>

#include "tinyasr_core.h"
#include "wav_reader.h"

using siteed::tinyasr::Context;
using siteed::tinyasr::Engine;
using siteed::tinyasr::WavReader;

namespace {

constexpr size_t kFeedSamples = 1600;  // 100 ms

double now() {
  using namespace std::chrono;
  return duration<double, std::milli>(steady_clock::now().time_since_epoch()).count();
}

double cpuMs() {
  rusage usage{};
  getrusage(RUSAGE_SELF, &usage);
  const auto ms = [](const timeval &t) { return t.tv_sec * 1000.0 + t.tv_usec / 1000.0; };
  return ms(usage.ru_utime) + ms(usage.ru_stime);
}

double peakRssMib() {
  rusage usage{};
  getrusage(RUSAGE_SELF, &usage);
#if defined(__APPLE__)
  return usage.ru_maxrss / (1024.0 * 1024.0);
#else
  return usage.ru_maxrss / 1024.0;
#endif
}

// The value of a string field in the core's own JSON.
std::string field(const std::string &json, const std::string &name) {
  const std::string key = "\"" + name + "\":\"";
  const size_t start = json.find(key) + key.size();
  return json.substr(start, json.find('"', start) - start);
}

void print(const std::string &wav, double started, double cpu, const std::string &body) {
  std::printf("{\"file\":\"%s\",\"wallMs\":%.3f,\"cpuMs\":%.3f,%s}\n", wav.c_str(), now() - started,
              cpuMs() - cpu, body.c_str());
  std::fflush(stdout);
}

std::string optional(const char *value) { return std::string(value) == "-" ? "" : value; }

int run(int argc, char **argv) {
  if (argc < 7) {
    std::fprintf(stderr, "See the usage in tinyasr_host.cpp.\n");
    return 2;
  }
  const std::string mode = argv[1];
  Engine &engine = Engine::shared();
  if (mode == "detect") {
    const std::string loaded = engine.loadDetector(argv[2], argv[3], std::atoi(argv[5]));
    std::printf("{\"load\":%s}\n", loaded.c_str());
    for (int i = 6; i < argc; ++i) {
      const double started = now(), cpu = cpuMs();
      const std::string result =
          engine.detectLanguageInFile(field(loaded, "detectorId"), argv[i], optional(argv[4]));
      print(argv[i], started, cpu, "\"result\":" + result);
    }
    return 0;
  }
  if (argc < 9) {
    std::fprintf(stderr, "See the usage in tinyasr_host.cpp.\n");
    return 2;
  }
  const std::string language = argv[5];
  const double rssBefore = peakRssMib();
  const int beam = std::atoi(argv[7]);
  const std::string loaded = engine.loadModel(argv[2], argv[3], optional(argv[4]), std::atoi(argv[6]));
  std::printf("{\"engine\":%s,\"load\":%s,\"rssBeforeLoadMib\":%.1f,\"rssAfterLoadMib\":%.1f}\n",
              engine.info().c_str(), loaded.c_str(), rssBefore, peakRssMib());
  const std::string model = field(loaded, "modelId");
  for (int i = 8; i < argc; ++i) {
    const std::string wav = argv[i];
    if (mode == "transcribe") {
      const double started = now(), cpu = cpuMs();
      const std::string job = "job-" + std::to_string(i);
      engine.registerJob(job);
      const std::string result = engine.transcribeFile(model, job, wav, language, beam, Context{}, nullptr);
      print(wav, started, cpu, "\"result\":" + result);
    } else {
      WavReader reader(wav);
      std::vector<std::vector<float>> chunks;
      for (auto chunk = reader.read(kFeedSamples); !chunk.empty(); chunk = reader.read(kFeedSamples)) {
        chunks.push_back(std::move(chunk));
      }
      const double started = now(), cpu = cpuMs();
      const std::string session =
          field(engine.createSession(model, language, beam, false, Context{}), "sessionId");
      double slowest = 0;
      std::string batches;
      for (const auto &chunk : chunks) {
        const double fed = now();
        batches += engine.feedSession(session, chunk) + ",";
        slowest = std::max(slowest, now() - fed);
      }
      batches += engine.finishSession(session);
      engine.releaseSession(session);
      print(wav, started, cpu,
            "\"audioMs\":" + std::to_string(reader.durationSeconds() * 1000) +
                ",\"slowestFeedMs\":" + std::to_string(slowest) + ",\"batches\":[" + batches + "]");
    }
  }
  return 0;
}

}  // namespace

int main(int argc, char **argv) {
  try {
    return run(argc, argv);
  } catch (const siteed::tinyasr::Error &error) {
    std::fprintf(stderr, "%s: %s\n", error.code().c_str(), error.what());
    return 1;
  }
}
