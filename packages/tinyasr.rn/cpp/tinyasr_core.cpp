#include "tinyasr_core.h"

#include <sys/stat.h>
#include <unistd.h>
#include <zlib.h>

#include <algorithm>
#include <chrono>
#include <cstdio>
#include <cstring>
#include <fstream>
#include <thread>

#if defined(__APPLE__)
#include <sys/sysctl.h>
#elif defined(__ANDROID__)
#include <sched.h>
#endif

#include "tinyasr.h"
#include "tinylid.h"
#include "wav_reader.h"

namespace siteed::tinyasr {

namespace {

constexpr size_t kSampleRate = 16000;
constexpr int kMaxThreads = 4;
// tinylid hears the first 30 s of speech, so a minute is enough even with pauses.
constexpr size_t kDetectionSamples = 60 * kSampleRate;

double monotonicSeconds() {
  using namespace std::chrono;
  return duration<double>(steady_clock::now().time_since_epoch()).count();
}

std::string number(double value) {
  char buffer[32];
  std::snprintf(buffer, sizeof buffer, "%.3f", value);
  // The decimal separator follows the C locale, which a host app can change.
  std::replace(buffer, buffer + std::strlen(buffer), ',', '.');
  return buffer;
}

std::string quote(const std::string &text) {
  std::string out = "\"";
  for (const char c : text) {
    if (c == '"' || c == '\\') {
      out += '\\';
      out += c;
    } else if (static_cast<unsigned char>(c) < 0x20) {
      char buffer[8];
      std::snprintf(buffer, sizeof buffer, "\\u%04x", c);
      out += buffer;
    } else {
      out += c;
    }
  }
  return out + '"';
}

const char *orNull(const std::string &text) { return text.empty() ? nullptr : text.c_str(); }

std::vector<uint8_t> readFile(const std::string &path) {
  std::ifstream file(path, std::ios::binary);
  if (!file) throw Error("MODEL_NOT_FOUND", "Cannot read model file: " + path);
  return {std::istreambuf_iterator<char>(file), std::istreambuf_iterator<char>()};
}

#if defined(__ANDROID__)
// Cores whose capacity is close to the largest one. Empty when the kernel does not say.
std::vector<int> bigCores() {
  std::vector<int> capacity;
  int largest = 0;
  for (int cpu = 0; cpu < CPU_SETSIZE; ++cpu) {
    std::ifstream file("/sys/devices/system/cpu/cpu" + std::to_string(cpu) + "/cpu_capacity");
    if (!file) break;
    int value = 0;
    file >> value;
    capacity.push_back(value);
    largest = std::max(largest, value);
  }
  std::vector<int> cores;
  for (size_t cpu = 0; cpu < capacity.size(); ++cpu) {
    if (largest > 0 && capacity[cpu] * 10 >= largest * 9) cores.push_back(static_cast<int>(cpu));
  }
  return cores;
}
#endif

// The engine's helper threads inherit the affinity of the thread that starts them.
void preferBigCores() {
#if defined(__ANDROID__)
  thread_local bool pinned = false;
  if (pinned) return;
  pinned = true;
  const std::vector<int> cores = bigCores();
  if (cores.empty()) return;
  cpu_set_t set;
  CPU_ZERO(&set);
  for (const int cpu : cores) CPU_SET(cpu, &set);
  sched_setaffinity(0, sizeof set, &set);
#endif
}

int resolveThreads(int requested) {
  if (requested > 0) return requested;
  int fast = 0;
#if defined(__APPLE__)
  int cores = 0;
  size_t size = sizeof cores;
  if (sysctlbyname("hw.perflevel0.physicalcpu", &cores, &size, nullptr, 0) == 0) fast = cores;
#elif defined(__ANDROID__)
  fast = static_cast<int>(bigCores().size());
#endif
  if (fast <= 0) fast = static_cast<int>(std::thread::hardware_concurrency() / 2);
  return std::clamp(fast, 1, kMaxThreads);
}

bool endsWith(const std::string &text, const std::string &suffix) {
  return text.size() >= suffix.size() &&
         text.compare(text.size() - suffix.size(), suffix.size(), suffix) == 0;
}

}  // namespace

struct Model {
  explicit Model(tinyasr_models *value) : handle(value) {}
  ~Model() { tinyasr_free(handle); }
  Model(const Model &) = delete;
  Model &operator=(const Model &) = delete;
  tinyasr_models *handle;
};

struct Session {
  Session(std::shared_ptr<Model> owner, tinyasr_session *value)
      : model(std::move(owner)), handle(value) {}
  ~Session() { tinyasr_session_free(handle); }
  Session(const Session &) = delete;
  Session &operator=(const Session &) = delete;
  std::shared_ptr<Model> model;  // freed after the session
  tinyasr_session *handle;
  std::mutex mutex;
  bool finished = false;
};

struct Detector {
  explicit Detector(TinylidModel *value) : handle(value) {}
  ~Detector() { tinylid_free(handle); }
  Detector(const Detector &) = delete;
  Detector &operator=(const Detector &) = delete;
  TinylidModel *handle;
};

std::vector<float> decodePcm(const uint8_t *bytes, size_t length, const std::string &format) {
  if (format == "pcm_f32le") {
    if (length % 4 != 0) throw Error("INVALID_AUDIO", "pcm_f32le data must be a multiple of 4 bytes.");
    std::vector<float> samples(length / 4);
    if (length > 0) std::memcpy(samples.data(), bytes, length);
    return samples;
  }
  if (format == "pcm_s16le") {
    if (length % 2 != 0) throw Error("INVALID_AUDIO", "pcm_s16le data must be a multiple of 2 bytes.");
    std::vector<float> samples(length / 2);
    for (size_t i = 0; i < samples.size(); ++i) {
      const auto raw = static_cast<int16_t>(static_cast<uint16_t>(bytes[2 * i] | (bytes[2 * i + 1] << 8)));
      samples[i] = static_cast<float>(raw) / 32768.0f;
    }
    return samples;
  }
  throw Error("INVALID_AUDIO", "Unknown PCM format: " + format);
}

std::string resolveModelFile(const std::string &path) {
  struct stat packed {};
  if (stat(path.c_str(), &packed) != 0) {
    throw Error("MODEL_NOT_FOUND", "Cannot read model file: " + path);
  }
  if (!endsWith(path, ".gz")) return path;

  uint8_t trailer[4];
  std::ifstream file(path, std::ios::binary);
  if (packed.st_size < 18 || !file.seekg(-4, std::ios::end) ||
      !file.read(reinterpret_cast<char *>(trailer), 4)) {
    throw Error("MODEL_UNPACK_FAILED", "Not a complete gzip file: " + path);
  }
  const uint32_t size = static_cast<uint32_t>(trailer[0]) | (static_cast<uint32_t>(trailer[1]) << 8) |
                        (static_cast<uint32_t>(trailer[2]) << 16) |
                        (static_cast<uint32_t>(trailer[3]) << 24);

  const std::string target = path.substr(0, path.size() - 3);
  struct stat unpacked {};
  if (stat(target.c_str(), &unpacked) == 0 && static_cast<uint64_t>(unpacked.st_size) == size &&
      unpacked.st_mtime >= packed.st_mtime) {
    return target;
  }

  static std::atomic<uint32_t> counter{0};
  const std::string temporary =
      target + "." + std::to_string(getpid()) + "-" + std::to_string(++counter) + ".tmp";
  const auto fail = [&](const std::string &reason) {
    std::remove(temporary.c_str());
    throw Error("MODEL_UNPACK_FAILED", reason);
  };
  gzFile input = gzopen(path.c_str(), "rb");
  if (input == nullptr) fail("Cannot open " + path);
  std::ofstream output(temporary, std::ios::binary);
  if (!output) {
    gzclose(input);
    fail("Cannot write beside " + path + ". Put model files in a writable directory, or unpack them.");
  }
  std::vector<char> buffer(1 << 18);
  uint64_t total = 0;
  int count = 0;
  while ((count = gzread(input, buffer.data(), static_cast<unsigned>(buffer.size()))) > 0) {
    output.write(buffer.data(), count);
    total += static_cast<uint64_t>(count);
  }
  const bool closed = gzclose(input) == Z_OK;
  output.close();
  if (count < 0 || !closed || total != size) fail("The gzip file is damaged: " + path);
  if (!output) fail("Not enough space to unpack " + path);
  if (std::rename(temporary.c_str(), target.c_str()) != 0) fail("Cannot create " + target);
  return target;
}

Engine &Engine::shared() {
  static Engine engine;
  return engine;
}

std::string Engine::info() const {
  return "{\"engineVersion\":" + std::to_string(tinyasr_version()) + "}";
}

std::string Engine::nextId(const char *prefix) { return prefix + std::to_string(nextId_++); }

std::shared_ptr<Model> Engine::findModel(const std::string &id) {
  std::lock_guard<std::mutex> lock(mutex_);
  const auto found = models_.find(id);
  if (found == models_.end()) throw Error("MODEL_RELEASED", "The TinyASR model is not loaded: " + id);
  return found->second;
}

std::shared_ptr<Session> Engine::findSession(const std::string &id) {
  std::lock_guard<std::mutex> lock(mutex_);
  const auto found = sessions_.find(id);
  if (found == sessions_.end()) throw Error("SESSION_RELEASED", "The TinyASR session was released: " + id);
  return found->second;
}

std::shared_ptr<Detector> Engine::findDetector(const std::string &id) {
  std::lock_guard<std::mutex> lock(mutex_);
  const auto found = detectors_.find(id);
  if (found == detectors_.end()) {
    throw Error("DETECTOR_RELEASED", "The language detector is not loaded: " + id);
  }
  return found->second;
}

std::string Engine::loadModel(const std::string &modelPath, const std::string &vadPath,
                              const std::string &paragraphPath, int threads) {
  const double started = monotonicSeconds();
  const std::string modelFile = resolveModelFile(modelPath);
  const std::string vadFile = resolveModelFile(vadPath);
  const std::string paragraphFile = paragraphPath.empty() ? "" : resolveModelFile(paragraphPath);
  const double unpacked = monotonicSeconds();

  char error[512] = "";
  tinyasr_models *handle = tinyasr_load_file(modelFile.c_str(), vadFile.c_str(), error, sizeof error);
  if (handle == nullptr) throw Error("MODEL_LOAD_FAILED", std::string("TinyASR: ") + error);
  auto model = std::make_shared<Model>(handle);
  if (!paragraphFile.empty() &&
      tinyasr_set_para_file(handle, paragraphFile.c_str(), error, sizeof error) != 1) {
    throw Error("MODEL_LOAD_FAILED", std::string("TinyASR paragraph model: ") + error);
  }
  const int threadCount = resolveThreads(threads);
  tinyasr_set_threads(handle, static_cast<uint32_t>(threadCount));

  std::string languages;
  for (uint32_t i = 0; i < tinyasr_lang_count(handle); ++i) {
    languages += (i > 0 ? "," : "") + quote(tinyasr_lang(handle, i));
  }
  const double loaded = monotonicSeconds();
  std::string id;
  {
    std::lock_guard<std::mutex> lock(mutex_);
    id = nextId("model-");
    models_[id] = std::move(model);
  }
  return "{\"modelId\":" + quote(id) + ",\"languages\":[" + languages +
         "],\"chunkMs\":" + std::to_string(tinyasr_chunk_ms(handle)) +
         ",\"threads\":" + std::to_string(threadCount) +
         ",\"unpackMs\":" + number((unpacked - started) * 1000) +
         ",\"loadMs\":" + number((loaded - unpacked) * 1000) + "}";
}

bool Engine::unloadModel(const std::string &modelId) {
  std::shared_ptr<Model> removed;  // freed outside the lock
  std::lock_guard<std::mutex> lock(mutex_);
  const auto found = models_.find(modelId);
  if (found == models_.end()) return false;
  removed = std::move(found->second);
  models_.erase(found);
  return true;
}

std::string Engine::createSession(const std::string &modelId, const std::string &language, int beam,
                                  bool lowCpu, const Context &context) {
  const auto model = findModel(modelId);
  char error[512] = "";
  tinyasr_session *handle =
      tinyasr_session_new(model->handle, language.c_str(), monotonicSeconds,
                          static_cast<uint32_t>(std::max(beam, 0)), lowCpu ? 1 : 0, error, sizeof error);
  if (handle == nullptr) throw Error("INVALID_LANGUAGE", error);
  auto session = std::make_shared<Session>(model, handle);
  tinyasr_session_set_context(handle, orNull(context.title), orNull(context.description),
                              orNull(context.caption), context.score);
  const std::string code = tinyasr_session_lang(handle);
  std::string id;
  {
    std::lock_guard<std::mutex> lock(mutex_);
    id = nextId("session-");
    sessions_[id] = std::move(session);
  }
  return "{\"sessionId\":" + quote(id) + ",\"language\":" + quote(code) + "}";
}

std::string Engine::feedSession(const std::string &sessionId, const std::vector<float> &samples) {
  const auto session = findSession(sessionId);
  std::lock_guard<std::mutex> lock(session->mutex);
  if (session->finished) throw Error("SESSION_FINISHED", "The TinyASR session is finished.");
  preferBigCores();
  const double started = monotonicSeconds();
  const std::string events = tinyasr_session_push(session->handle, samples.data(), samples.size());
  return "{\"events\":" + events + ",\"processingMs\":" + number((monotonicSeconds() - started) * 1000) + "}";
}

std::string Engine::finishSession(const std::string &sessionId) {
  const auto session = findSession(sessionId);
  std::lock_guard<std::mutex> lock(session->mutex);
  if (session->finished) throw Error("SESSION_FINISHED", "The TinyASR session is finished.");
  session->finished = true;
  preferBigCores();
  const double started = monotonicSeconds();
  const std::string events = tinyasr_session_finish(session->handle);
  return "{\"events\":" + events + ",\"processingMs\":" + number((monotonicSeconds() - started) * 1000) + "}";
}

bool Engine::releaseSession(const std::string &sessionId) {
  std::shared_ptr<Session> removed;
  std::lock_guard<std::mutex> lock(mutex_);
  const auto found = sessions_.find(sessionId);
  if (found == sessions_.end()) return false;
  removed = std::move(found->second);
  sessions_.erase(found);
  return true;
}

void Engine::registerJob(const std::string &jobId) {
  std::lock_guard<std::mutex> lock(mutex_);
  jobs_[jobId] = std::make_shared<std::atomic<bool>>(false);
}

bool Engine::cancelJob(const std::string &jobId) {
  std::lock_guard<std::mutex> lock(mutex_);
  const auto found = jobs_.find(jobId);
  if (found == jobs_.end()) return false;
  *found->second = true;
  return true;
}

Engine::Cancelled Engine::takeJob(const std::string &jobId) {
  std::lock_guard<std::mutex> lock(mutex_);
  const auto found = jobs_.find(jobId);
  // reset() ran between registerJob and the start of the work.
  if (found == jobs_.end()) return std::make_shared<std::atomic<bool>>(true);
  return found->second;
}

void Engine::endJob(const std::string &jobId) {
  std::lock_guard<std::mutex> lock(mutex_);
  jobs_.erase(jobId);
}

std::string Engine::transcribe(const std::string &modelId, const std::string &jobId,
                               const std::string &language, int beam, const Context &context,
                               double duration, const Source &source,
                               const ProgressCallback &onProgress) {
  const Cancelled cancelled = takeJob(jobId);
  const auto model = findModel(modelId);
  preferBigCores();
  const double started = monotonicSeconds();
  char error[512] = "";
  const std::unique_ptr<tinyasr_file, decltype(&tinyasr_file_free)> file(
      tinyasr_file_new(model->handle, language.c_str(), static_cast<uint32_t>(std::max(beam, 0)), error,
                       sizeof error),
      tinyasr_file_free);
  if (!file) throw Error("INVALID_LANGUAGE", error);
  tinyasr_file_set_context(file.get(), orNull(context.title), orNull(context.description),
                           orNull(context.caption), context.score);
  const std::string code = tinyasr_file_lang(file.get());

  const auto checkCancelled = [&] {
    if (*cancelled) throw Error("CANCELLED", "The transcription was cancelled.");
  };
  std::string pieces;
  const auto drain = [&] {
    for (;;) {
      checkCancelled();
      const char *words = tinyasr_file_next(file.get());
      if (words == nullptr) return;
      if (!pieces.empty()) pieces += ',';
      pieces += words;
      if (onProgress) {
        onProgress(std::min<double>(tinyasr_file_position(file.get()), duration), duration, words);
      }
    }
  };
  for (;;) {
    checkCancelled();
    const std::vector<float> samples = source();
    if (samples.empty()) break;
    tinyasr_file_push(file.get(), samples.data(), samples.size());
    drain();
  }
  tinyasr_file_finish(file.get());
  drain();
  return "{\"language\":" + quote(code) + ",\"pieces\":[" + pieces +
         "],\"audioMs\":" + number(duration * 1000) +
         ",\"processingMs\":" + number((monotonicSeconds() - started) * 1000) + "}";
}

namespace {

// Forgets a job however its work ends.
struct JobGuard {
  std::function<void()> end;
  ~JobGuard() noexcept {
    try {
      end();
    } catch (...) {
      // Only locking the mutex can fail. Losing the cleanup is better than ending the app,
      // and this also runs while the error of the work itself is on its way to the caller.
    }
  }
};

}  // namespace

std::string Engine::transcribeFile(const std::string &modelId, const std::string &jobId,
                                   const std::string &path, const std::string &language, int beam,
                                   const Context &context, const ProgressCallback &onProgress) {
  const JobGuard guard{[&] { endJob(jobId); }};
  WavReader reader(path);
  return transcribe(modelId, jobId, language, beam, context, reader.durationSeconds(),
                    [&] { return reader.read(kSampleRate); }, onProgress);
}

std::string Engine::transcribeSamples(const std::string &modelId, const std::string &jobId,
                                      const std::vector<float> &samples, const std::string &language,
                                      int beam, const Context &context,
                                      const ProgressCallback &onProgress) {
  const JobGuard guard{[&] { endJob(jobId); }};
  size_t offset = 0;
  const Source source = [&] {
    const size_t count = std::min(kSampleRate, samples.size() - offset);
    const auto begin = samples.begin() + static_cast<std::ptrdiff_t>(offset);
    offset += count;
    return std::vector<float>(begin, begin + static_cast<std::ptrdiff_t>(count));
  };
  return transcribe(modelId, jobId, language, beam, context,
                    static_cast<double>(samples.size()) / kSampleRate, source, onProgress);
}

std::string Engine::loadDetector(const std::string &modelPath, const std::string &vadPath, int threads) {
  const double started = monotonicSeconds();
  const std::vector<uint8_t> modelBytes = readFile(resolveModelFile(modelPath));
  const std::vector<uint8_t> vadBytes = readFile(resolveModelFile(vadPath));
  TinylidModel *handle = tinylid_load(modelBytes.data(), modelBytes.size());
  if (handle == nullptr) throw Error("MODEL_LOAD_FAILED", "Not a tinylid model: " + modelPath);
  auto detector = std::make_shared<Detector>(handle);
  if (tinylid_set_vad(handle, vadBytes.data(), vadBytes.size()) != 0) {
    throw Error("MODEL_LOAD_FAILED", "Not a Silero VAD model: " + vadPath);
  }
  tinylid_set_threads(handle, static_cast<uint32_t>(resolveThreads(threads)));

  std::string languages;
  for (uint32_t i = 0; i < tinylid_num_languages(handle); ++i) {
    languages += (i > 0 ? "," : "") + quote(tinylid_language(handle, i));
  }
  std::string id;
  {
    std::lock_guard<std::mutex> lock(mutex_);
    id = nextId("detector-");
    detectors_[id] = std::move(detector);
  }
  return "{\"detectorId\":" + quote(id) + ",\"languages\":[" + languages +
         "],\"loadMs\":" + number((monotonicSeconds() - started) * 1000) + "}";
}

bool Engine::unloadDetector(const std::string &detectorId) {
  std::shared_ptr<Detector> removed;
  std::lock_guard<std::mutex> lock(mutex_);
  const auto found = detectors_.find(detectorId);
  if (found == detectors_.end()) return false;
  removed = std::move(found->second);
  detectors_.erase(found);
  return true;
}

std::string Engine::detectLanguage(const std::string &detectorId, const std::vector<float> &samples,
                                   const std::string &candidates) {
  const auto detector = findDetector(detectorId);
  preferBigCores();
  const double started = monotonicSeconds();
  const size_t count = std::min(samples.size(), kDetectionSamples);
  char language[64] = "";
  float probability = 0.0f;
  double speechSeconds = 0.0;
  if (count > 0) {
    std::vector<float> speech(count);
    const int64_t kept = tinylid_speech(detector->handle, samples.data(), count, speech.data());
    speechSeconds = static_cast<double>(std::max<int64_t>(kept, 0)) / kSampleRate;
    if (tinylid_detect(detector->handle, samples.data(), count, orNull(candidates), language,
                       sizeof language, &probability) < 0) {
      throw Error("DETECTION_FAILED", "TinyASR could not run language detection.");
    }
  }
  return "{\"language\":" + (language[0] == '\0' ? std::string("null") : quote(language)) +
         ",\"probability\":" + number(probability) + ",\"speechMs\":" + number(speechSeconds * 1000) +
         ",\"processingMs\":" + number((monotonicSeconds() - started) * 1000) + "}";
}

std::string Engine::detectLanguageInFile(const std::string &detectorId, const std::string &path,
                                         const std::string &candidates) {
  return detectLanguage(detectorId, WavReader(path).read(kDetectionSamples), candidates);
}

void Engine::reset() {
  std::unordered_map<std::string, std::shared_ptr<Session>> sessions;
  std::unordered_map<std::string, std::shared_ptr<Model>> models;
  std::unordered_map<std::string, std::shared_ptr<Detector>> detectors;
  std::lock_guard<std::mutex> lock(mutex_);
  for (auto &job : jobs_) *job.second = true;
  jobs_.clear();
  sessions.swap(sessions_);
  models.swap(models_);
  detectors.swap(detectors_);
}

}  // namespace siteed::tinyasr
