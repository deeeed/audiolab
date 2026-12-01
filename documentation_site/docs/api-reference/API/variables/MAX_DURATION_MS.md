[**@siteed/audio-studio**](../README.md)

***

[@siteed/audio-studio](../README.md) / MAX\_DURATION\_MS

# Variable: MAX\_DURATION\_MS

> `const` **MAX\_DURATION\_MS**: `30000` = `30_000`

Defined in: [src/AudioAnalysis/limits.ts:7](https://github.com/deeeed/audiolab/blob/%40siteed%2Faudio-studio%404.0.0/packages/audio-studio/src/AudioAnalysis/limits.ts#L7)

Maximum duration in milliseconds that extractMelSpectrogram and extractLibrosaFeatures process in a single call.
The C++ core requires the entire trimmed range as a contiguous float array in memory,
so this bound prevents OOM on all platforms. Callers needing longer ranges can iterate
in windows of this size using startTimeMs/endTimeMs.
