/**
 * Maximum duration in milliseconds that extractMelSpectrogram and extractLibrosaFeatures process in a single call.
 * The C++ core requires the entire trimmed range as a contiguous float array in memory,
 * so this bound prevents OOM on all platforms. Callers needing longer ranges can iterate
 * in windows of this size using startTimeMs/endTimeMs.
 */
export const MAX_DURATION_MS = 30_000
