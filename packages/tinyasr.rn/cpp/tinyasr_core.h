#pragma once

// The part of the native bridge that iOS and Android share: object lifetimes, model files, WAV
// reading and cancellation around the TinyASR C API. Results are JSON strings; src/services
// parses the same JSON on every platform.

#include <atomic>
#include <cstddef>
#include <cstdint>
#include <functional>
#include <memory>
#include <mutex>
#include <stdexcept>
#include <string>
#include <unordered_map>
#include <vector>

namespace siteed::tinyasr {

class Error : public std::runtime_error {
 public:
  Error(std::string code, const std::string &message)
      : std::runtime_error(message), code_(std::move(code)) {}
  const std::string &code() const { return code_; }

 private:
  std::string code_;
};

// Raw text that biases the full-context passes. Empty strings are ignored.
struct Context {
  std::string title;
  std::string description;
  std::string caption;
  float score = 0.0f;
};

// position and duration are seconds; words is a JSON array of the words decoded since the last call.
using ProgressCallback =
    std::function<void(double position, double duration, const std::string &words)>;

struct Model;
struct Session;
struct Detector;

class Engine {
 public:
  static Engine &shared();

  std::string info() const;

  std::string loadModel(const std::string &modelPath, const std::string &vadPath,
                        const std::string &paragraphPath, int threads);
  bool unloadModel(const std::string &modelId);

  std::string createSession(const std::string &modelId, const std::string &language, int beam,
                            bool lowCpu, const Context &context);
  std::string feedSession(const std::string &sessionId, const std::vector<float> &samples);
  std::string finishSession(const std::string &sessionId);
  bool releaseSession(const std::string &sessionId);

  // Call registerJob before the work is queued, so a cancel that arrives first still counts.
  void registerJob(const std::string &jobId);
  bool cancelJob(const std::string &jobId);
  std::string transcribeFile(const std::string &modelId, const std::string &jobId,
                             const std::string &path, const std::string &language, int beam,
                             const Context &context, const ProgressCallback &onProgress);
  std::string transcribeSamples(const std::string &modelId, const std::string &jobId,
                                const std::vector<float> &samples, const std::string &language,
                                int beam, const Context &context,
                                const ProgressCallback &onProgress);

  std::string loadDetector(const std::string &modelPath, const std::string &vadPath, int threads);
  bool unloadDetector(const std::string &detectorId);
  std::string detectLanguage(const std::string &detectorId, const std::vector<float> &samples,
                             const std::string &candidates);
  std::string detectLanguageInFile(const std::string &detectorId, const std::string &path,
                                   const std::string &candidates);

  // Cancels every job and drops every object. Work in flight keeps what it uses until it returns.
  void reset();

 private:
  using Cancelled = std::shared_ptr<std::atomic<bool>>;
  // Returns the next samples; an empty vector ends the audio.
  using Source = std::function<std::vector<float>()>;

  std::string nextId(const char *prefix);
  std::shared_ptr<Model> findModel(const std::string &id);
  std::shared_ptr<Session> findSession(const std::string &id);
  std::shared_ptr<Detector> findDetector(const std::string &id);
  Cancelled takeJob(const std::string &jobId);
  void endJob(const std::string &jobId);
  std::string transcribe(const std::string &modelId, const std::string &jobId,
                         const std::string &language, int beam, const Context &context,
                         double duration, const Source &source,
                         const ProgressCallback &onProgress);

  std::mutex mutex_;
  uint64_t nextId_ = 1;
  std::unordered_map<std::string, std::shared_ptr<Model>> models_;
  std::unordered_map<std::string, std::shared_ptr<Session>> sessions_;
  std::unordered_map<std::string, std::shared_ptr<Detector>> detectors_;
  std::unordered_map<std::string, Cancelled> jobs_;
};

// format: "pcm_s16le" or "pcm_f32le".
std::vector<float> decodePcm(const uint8_t *bytes, size_t length, const std::string &format);

// Returns a path to the uncompressed file. "x.tzf.gz" is unpacked once to "x.tzf" beside it.
std::string resolveModelFile(const std::string &path);

}  // namespace siteed::tinyasr
