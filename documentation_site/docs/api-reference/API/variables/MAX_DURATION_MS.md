[**@siteed/audio-studio**](../README.md)

***

[@siteed/audio-studio](../README.md) / MAX\_DURATION\_MS

# Variable: MAX\_DURATION\_MS

> `const` **MAX\_DURATION\_MS**: `30000` = `30_000`

Defined in: src/AudioAnalysis/limits.ts:7

Maximum duration in milliseconds that extractMelSpectrogram and extractLibrosaFeatures process in a single call.
The C++ core requires the entire trimmed range as a contiguous float array in memory,
so this bound prevents OOM on all platforms. Callers needing longer ranges can iterate
in windows of this size using startTimeMs/endTimeMs.
