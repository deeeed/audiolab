#pragma once

#include <cstdint>
#include <fstream>
#include <string>
#include <vector>

namespace siteed::tinyasr {

// Reads 16 kHz WAV audio (PCM 16/24/32 bit or 32-bit float) in pieces, mixed down to mono.
class WavReader {
 public:
  explicit WavReader(const std::string &path);

  double durationSeconds() const;
  // Up to maxFrames samples; empty at the end of the audio.
  std::vector<float> read(size_t maxFrames);

 private:
  std::ifstream file_;
  bool isFloat_ = false;
  uint16_t channels_ = 0;
  uint16_t bytesPerSample_ = 0;
  uint64_t remaining_ = 0;  // bytes of whole frames left
  uint64_t frames_ = 0;
};

}  // namespace siteed::tinyasr
