import type { ModelDownloadProgress } from '../../types/interfaces';

// Shared mixin utility type used by all feature mixins.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Constructor<T = {}> = new (...args: any[]) => T;

let _progressId = 0;
const _progressCallbacks = new Map<number, (info: ModelDownloadProgress) => void>();

/**
 * Dispatch a download progress event to the callback registered for the
 * current (most-recent) withDownloadProgress scope.  Called from the global
 * onDownloadProgress hook.
 */
function _dispatchProgress(info: ModelDownloadProgress) {
  // Deliver to the most recently registered callback (LIFO) so nested
  // scopes work correctly.
  if (_progressCallbacks.size === 0) return;
  const lastKey = Array.from(_progressCallbacks.keys()).pop()!;
  _progressCallbacks.get(lastKey)!(info);
}

/**
 * Runs an async operation with a scoped download progress callback.
 * Uses a per-call registration so concurrent feature initializations
 * each receive their own progress events without clobbering each other.
 */
export async function withDownloadProgress<T>(
  onProgress: ((info: ModelDownloadProgress) => void) | undefined,
  fn: () => Promise<T>
): Promise<T> {
  if (!onProgress) return fn();

  const id = ++_progressId;
  _progressCallbacks.set(id, onProgress);

  // Install the global dispatcher if not yet set
  if (window.SherpaOnnx && !window.SherpaOnnx.onDownloadProgress) {
    window.SherpaOnnx.onDownloadProgress = _dispatchProgress;
  }
  try {
    return await fn();
  } finally {
    _progressCallbacks.delete(id);
    // Remove global hook when no callbacks remain
    if (_progressCallbacks.size === 0 && window.SherpaOnnx) {
      window.SherpaOnnx.onDownloadProgress = null;
    }
  }
}

/**
 * Delete the model files an engine was created from. The engine holds its own
 * copy, and every load writes to a new directory, so they would pile up.
 */
export function freeModelFiles(modelDir: string): void {
  window.SherpaOnnx.FileSystem.removePath(modelDir);
}

/** For a loader whose own error does not say which files it could not load. */
export function modelFilesError(kind: string, urls: string[]) {
  return (error: Error): never => {
    throw new Error(
      `Failed to load ${kind} model files: ${urls.join(', ')} (${error.message})`
    );
  };
}

/**
 * Throws when a file did not load. The loader reports success as long as one
 * did, and the engine stops the whole WASM module when it misses a file.
 * `files` maps the path of each file to its URL.
 */
export function checkModelFiles(
  kind: string,
  modelDir: string,
  files: Record<string, string>
): void {
  const missing = Object.keys(files).filter(
    (path) => !window.SherpaOnnx.FileSystem.fileExists(path)
  );
  if (missing.length === 0) return;
  freeModelFiles(modelDir);
  throw new Error(
    `Failed to load ${kind} model files: ${missing.map((path) => files[path]).join(', ')}`
  );
}

/**
 * Throws when a stream gets audio at another rate than before. The engine
 * stops the whole WASM module on it. Returns the rate the stream is bound to,
 * which is null until it gets audio that is not at the rate of the model.
 * Pass null as modelRate when that rate is not known.
 */
export function checkStreamRate(
  streamRate: number | null,
  sampleRate: number,
  sampleCount: number,
  modelRate: number | null = 16000
): number | null {
  if (sampleCount === 0) return streamRate;
  if (streamRate !== null && streamRate !== sampleRate) {
    throw new Error(
      `The sample rate changed from ${streamRate} to ${sampleRate} Hz. Reset the stream first.`
    );
  }
  return sampleRate === modelRate ? streamRate : sampleRate;
}
