export interface ClusteringConfig {
  /** Number of speakers. Zero, negative or missing means automatic. */
  numClusters?: number;
  /** Missing means the caller did not choose one. */
  threshold?: number;
}

/** What is being processed, for the threshold nobody chose. */
export interface ClusteringInput {
  /** Length of the audio actually processed: the window, not its file. */
  minutes: number;
  /** Whether automaticThreshold() was measured with the embedding model. */
  hasLengthRule: boolean;
}

const DEFAULT_CLUSTERING_THRESHOLD = 0.5;

/**
 * Clustering threshold for automatic speaker count, by audio length. Long
 * recordings need a higher one or they split into too many speakers; short ones
 * need a lower one or they merge people.
 *
 * Measured with the English VoxCeleb CAM++ model only. DiarizationHandler.kt
 * and SherpaOnnxDiarizationHandler.swift have the same function.
 */
export function automaticThreshold(minutes: number): number {
  if (minutes <= 5) return 0.7;
  if (minutes <= 10) return 0.7 + (minutes - 5) * 0.044;
  if (minutes <= 15) return 0.92 + (minutes - 10) * 0.012;
  return 0.98;
}

/**
 * Settings for one diarization call. What the call passes wins over the init
 * config, so -1 goes back to automatic detection. A threshold from either is
 * used as given, including 0.5.
 */
export function resolveClustering(
  init: ClusteringConfig,
  call: ClusteringConfig,
  input: ClusteringInput
): { numClusters: number; threshold: number } {
  const count = Math.trunc(call.numClusters ?? init.numClusters ?? -1);
  const numClusters = count > 0 ? count : -1;
  const defaultThreshold =
    numClusters === -1 && input.hasLengthRule
      ? automaticThreshold(input.minutes)
      : DEFAULT_CLUSTERING_THRESHOLD;
  return {
    numClusters,
    threshold: call.threshold ?? init.threshold ?? defaultThreshold,
  };
}
