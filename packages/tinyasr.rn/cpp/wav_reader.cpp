#include "wav_reader.h"

#include <algorithm>
#include <cstring>

#include "tinyasr_core.h"

namespace siteed::tinyasr {

namespace {

constexpr uint32_t kSampleRate = 16000;

uint16_t readU16(const uint8_t *p) { return static_cast<uint16_t>(p[0] | (p[1] << 8)); }
uint32_t readU32(const uint8_t *p) {
  return static_cast<uint32_t>(p[0]) | (static_cast<uint32_t>(p[1]) << 8) |
         (static_cast<uint32_t>(p[2]) << 16) | (static_cast<uint32_t>(p[3]) << 24);
}

[[noreturn]] void unsupported(const std::string &reason) {
  throw Error("UNSUPPORTED_AUDIO", reason);
}

}  // namespace

WavReader::WavReader(const std::string &path) : file_(path, std::ios::binary) {
  if (!file_) throw Error("AUDIO_NOT_FOUND", "Cannot open audio file: " + path);
  file_.seekg(0, std::ios::end);
  const uint64_t fileSize = static_cast<uint64_t>(file_.tellg());
  file_.seekg(0);

  uint8_t riff[12];
  if (!file_.read(reinterpret_cast<char *>(riff), sizeof riff) ||
      std::memcmp(riff, "RIFF", 4) != 0 || std::memcmp(riff + 8, "WAVE", 4) != 0) {
    unsupported("Audio files must be WAV. Convert other formats first.");
  }

  uint32_t sampleRate = 0;
  uint64_t position = sizeof riff;
  uint8_t header[8];
  while (file_.read(reinterpret_cast<char *>(header), sizeof header)) {
    position += sizeof header;
    const uint32_t size = readU32(header + 4);
    if (std::memcmp(header, "fmt ", 4) == 0) {
      uint8_t format[40] = {};
      const size_t wanted = std::min<size_t>(size, sizeof format);
      if (size < 16 || !file_.read(reinterpret_cast<char *>(format), static_cast<std::streamsize>(wanted))) {
        unsupported("The WAV file has a broken format header.");
      }
      uint16_t tag = readU16(format);
      if (tag == 0xFFFE && wanted >= 26) tag = readU16(format + 24);  // WAVE_FORMAT_EXTENSIBLE
      const uint16_t bits = readU16(format + 14);
      channels_ = readU16(format + 2);
      sampleRate = readU32(format + 4);
      isFloat_ = tag == 3;
      bytesPerSample_ = static_cast<uint16_t>(bits / 8);
      const bool pcm = tag == 1 && (bits == 16 || bits == 24 || bits == 32);
      if (!pcm && !(isFloat_ && bits == 32)) {
        unsupported("WAV files must hold 16, 24 or 32-bit PCM, or 32-bit float samples.");
      }
    } else if (std::memcmp(header, "data", 4) == 0) {
      if (channels_ == 0) unsupported("The WAV file has no format header.");
      if (sampleRate != kSampleRate) {
        unsupported("WAV files must be 16000 Hz, got " + std::to_string(sampleRate) +
                    " Hz. Resample the audio first.");
      }
      // A recorder that was cut off leaves 0 or 0xFFFFFFFF here: read to the end of the file.
      const uint64_t available = fileSize - position;
      uint64_t bytes = size == 0 ? available : std::min<uint64_t>(size, available);
      const uint64_t frameBytes = static_cast<uint64_t>(channels_) * bytesPerSample_;
      frames_ = bytes / frameBytes;
      remaining_ = frames_ * frameBytes;
      return;
    }
    // Chunks are padded to an even size.
    position += static_cast<uint64_t>(size) + (size & 1);
    if (position > fileSize) break;
    file_.seekg(static_cast<std::streamoff>(position));
  }
  unsupported("The WAV file has no audio data.");
}

double WavReader::durationSeconds() const { return static_cast<double>(frames_) / kSampleRate; }

std::vector<float> WavReader::read(size_t maxFrames) {
  const uint64_t frameBytes = static_cast<uint64_t>(channels_) * bytesPerSample_;
  const uint64_t wanted = std::min<uint64_t>(remaining_, maxFrames * frameBytes);
  if (wanted == 0) return {};
  std::vector<uint8_t> bytes(static_cast<size_t>(wanted));
  file_.read(reinterpret_cast<char *>(bytes.data()), static_cast<std::streamsize>(wanted));
  if (static_cast<uint64_t>(file_.gcount()) != wanted) {
    throw Error("AUDIO_READ_FAILED", "The audio file could not be read to its end.");
  }
  remaining_ -= wanted;

  std::vector<float> samples(static_cast<size_t>(wanted / frameBytes));
  const uint8_t *p = bytes.data();
  for (float &sample : samples) {
    float sum = 0.0f;
    for (uint16_t channel = 0; channel < channels_; ++channel, p += bytesPerSample_) {
      if (isFloat_) {
        float value;
        std::memcpy(&value, p, sizeof value);
        sum += value;
      } else if (bytesPerSample_ == 2) {
        sum += static_cast<float>(static_cast<int16_t>(readU16(p))) / 32768.0f;
      } else {
        // Left-align 24-bit samples in 32 bits, so the sign comes along.
        const uint32_t raw = bytesPerSample_ == 4
                                 ? readU32(p)
                                 : (static_cast<uint32_t>(p[0]) << 8) |
                                       (static_cast<uint32_t>(p[1]) << 16) |
                                       (static_cast<uint32_t>(p[2]) << 24);
        sum += static_cast<float>(static_cast<int32_t>(raw)) / 2147483648.0f;
      }
    }
    sample = sum / static_cast<float>(channels_);
  }
  return samples;
}

}  // namespace siteed::tinyasr
