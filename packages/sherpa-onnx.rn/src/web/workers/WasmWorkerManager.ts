/**
 * WasmWorkerManager — runs one feature's WASM inference in its own Web Worker.
 *
 * Each manager owns one Worker and one WASM instance. WASM calls block their
 * thread until they return, so the only way to cancel one is to terminate its
 * worker. With a worker per feature, that never stops another feature, and
 * releasing a feature gives all of its memory back to the browser.
 *
 * Requests are sent one at a time, so terminating the worker only ends the
 * request that was cancelled. Streaming ASR is the exception: its worker also
 * holds the live stream, so it gets all requests at once and checks for a
 * cancel between two seconds of audio.
 */

import type { ModelDownloadProgress } from '../../types/interfaces';
import { getSherpaOnnxConfig, toAbsoluteUrl } from '../wasmLoader';

/** How long sherpa-worker.js may take to load. Model downloads have no limit. */
const WORKER_START_TIMEOUT_MS = 30_000;

/** The worker could not start. Callers fall back to the main thread. */
export class WorkerStartError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'WorkerStartError';
  }
}

/** The caller cancelled the work. */
export class WorkerCancelledError extends Error {
  constructor(feature: string) {
    super(`${feature} was cancelled`);
    this.name = 'AbortError';
  }
}

export interface WorkerProcessOptions {
  transfer?: Transferable[];
  signal?: AbortSignal;
  /** Called with the completed fraction, from 0 to 1. */
  onProgress?: (progress: number) => void;
}

/** Wait for `work`, but reject as soon as the caller cancels. */
function abortable<T>(
  work: Promise<T>,
  signal: AbortSignal | undefined,
  feature: string
): Promise<T> {
  if (!signal) return work;
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(new WorkerCancelledError(feature));
    if (signal.aborted) onAbort();
    signal.addEventListener('abort', onAbort);
    work
      .then(resolve, reject)
      .finally(() => signal.removeEventListener('abort', onAbort));
  });
}

interface WorkerMessage {
  type: string;
  requestId?: number;
  // Results differ per feature and are typed by the caller of process().
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  result?: any;
  error?: string;
  /** True when the WASM runtime itself failed to load. */
  startFailed?: boolean;
  /** True when the WASM runtime crashed and cannot be used again. */
  fatal?: boolean;
  progress?: number;
  info?: ModelDownloadProgress;
}

interface PendingRequest {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  resolve: (value: any) => void;
  reject: (reason: Error) => void;
  onProgress?: (progress: number) => void;
}

interface InitArgs {
  wasmBasePath: string;
  config: Record<string, unknown>;
  onDownloadProgress?: (info: ModelDownloadProgress) => void;
}

export class WasmWorkerManager {
  private worker: Worker | null = null;
  private initArgs: InitArgs | null = null;
  private starting: Promise<unknown> | null = null;
  private pending = new Map<number, PendingRequest>();
  private lastRequest: Promise<unknown> = Promise.resolve();
  private nextId = 0;
  private failStart: ((error: Error) => void) | null = null;

  constructor(private readonly feature: string) {}

  /** True if workers are available AND not disabled via config. */
  static shouldUse(): boolean {
    return (
      getSherpaOnnxConfig().useWorker !== false &&
      typeof Worker !== 'undefined'
    );
  }

  /** Start the worker and load the models. */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  async init(
    wasmBasePath: string,
    config: Record<string, unknown>,
    onDownloadProgress?: (info: ModelDownloadProgress) => void
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  ): Promise<any> {
    // The worker runs from a blob: URL, which cannot resolve relative URLs.
    this.initArgs = {
      wasmBasePath: toAbsoluteUrl(wasmBasePath),
      config,
      onDownloadProgress,
    };
    return this.start();
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  process(
    payload: Record<string, unknown>,
    options: WorkerProcessOptions = {}
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  ): Promise<any> {
    if (this.holdsLiveStream) return this.send(payload, options);
    const previous = this.lastRequest;
    const request = abortable(previous, options.signal, this.feature).then(() =>
      this.send(payload, options)
    );
    // A request cancelled while it waits must not let the next one overtake.
    // The empty then() keeps the results from piling up in this chain.
    this.lastRequest = Promise.allSettled([previous, request]).then(() => {});
    return request;
  }

  private async send(
    payload: Record<string, unknown>,
    { transfer = [], signal, onProgress }: WorkerProcessOptions
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  ): Promise<any> {
    if (signal?.aborted) throw new WorkerCancelledError(this.feature);
    // A cancelled or crashed worker is restarted by the next request. Its
    // models come from the browser cache.
    if (!this.worker) this.start().catch(() => {});
    await abortable(Promise.resolve(this.starting), signal, this.feature);
    const worker = this.worker;
    if (!worker || signal?.aborted) throw new WorkerCancelledError(this.feature);

    const requestId = this.nextId++;
    const onAbort = () => this.cancel(requestId);
    signal?.addEventListener('abort', onAbort);
    try {
      return await new Promise((resolve, reject) => {
        this.pending.set(requestId, { resolve, reject, onProgress });
        worker.postMessage({ type: 'process', requestId, payload }, transfer);
      });
    } finally {
      signal?.removeEventListener('abort', onAbort);
    }
  }

  private get holdsLiveStream(): boolean {
    return this.feature === 'asr-online';
  }

  private cancel(requestId: number): void {
    const reason = new WorkerCancelledError(this.feature);
    if (!this.holdsLiveStream) {
      // The next request restarts the worker.
      this.stop(reason);
      return;
    }
    this.worker?.postMessage({ type: 'cancel', requestId });
    this.pending.get(requestId)?.reject(reason);
    this.pending.delete(requestId);
  }

  /** Stop the worker and free its memory. */
  release(): void {
    this.stop(new Error(`${this.feature} was released`));
    this.initArgs = null;
  }

  private start(): Promise<unknown> {
    const args = this.initArgs;
    if (!args) {
      return Promise.reject(new Error(`${this.feature} is not initialized`));
    }
    const starting = this.launch(args).catch((error: Error) => {
      // After a cancel, a newer start may already have replaced this one.
      if (this.starting === starting) this.stop(error);
      throw error;
    });
    this.starting = starting;
    return starting;
  }

  private launch({
    wasmBasePath,
    config,
    onDownloadProgress,
  }: InitArgs): Promise<unknown> {
    const scriptUrl = `${wasmBasePath}sherpa-worker.js`;
    return new Promise((resolve, reject) => {
      const failStart = (reason: string) =>
        reject(
          new WorkerStartError(
            `Web Worker for ${this.feature} could not start from ${scriptUrl}: ${reason}`
          )
        );
      // A blob: worker is same-origin, and importScripts() may load from any
      // origin, so this also works when the runtime is served by a CDN.
      const bootstrap =
        `try { importScripts(${JSON.stringify(scriptUrl)}); postMessage({ type: 'worker-started' }); }` +
        ` catch (e) { postMessage({ type: 'init-error', startFailed: true, error: String(e && e.message || e) }); }`;
      const blobUrl = URL.createObjectURL(
        new Blob([bootstrap], { type: 'application/javascript' })
      );
      const timer = setTimeout(
        () => failStart(`no answer after ${WORKER_START_TIMEOUT_MS / 1000} s`),
        WORKER_START_TIMEOUT_MS
      );
      const startEnded = () => {
        clearTimeout(timer);
        URL.revokeObjectURL(blobUrl);
      };
      this.failStart = (error) => {
        startEnded();
        reject(error);
      };

      let worker: Worker;
      try {
        worker = new Worker(blobUrl);
      } catch (error) {
        // A Content-Security-Policy without worker-src blob: throws here.
        startEnded();
        failStart((error as Error).message);
        return;
      }
      this.worker = worker;

      worker.onerror = (event: ErrorEvent) => {
        startEnded();
        const reason = event.message || 'the browser blocked the worker';
        failStart(reason);
        this.stop(new Error(`Web Worker for ${this.feature} failed: ${reason}`));
      };
      worker.onmessage = ({ data }: MessageEvent<WorkerMessage>) => {
        switch (data.type) {
          case 'worker-started':
            startEnded();
            worker.postMessage({
              type: 'init',
              feature: this.feature,
              wasmBasePath,
              config,
            });
            break;
          case 'download-progress':
            if (data.info) onDownloadProgress?.(data.info);
            break;
          case 'init-complete':
            this.failStart = null;
            resolve(data.result);
            break;
          case 'init-error':
            startEnded();
            if (data.startFailed) failStart(data.error ?? 'unknown error');
            else reject(new Error(data.error));
            break;
          default:
            this.onProcessMessage(data);
        }
      };
    });
  }

  private onProcessMessage(data: WorkerMessage): void {
    if (data.fatal) {
      this.stop(new Error(data.error));
      return;
    }
    const request =
      data.requestId === undefined
        ? undefined
        : this.pending.get(data.requestId);
    if (!request || data.requestId === undefined) return;
    if (data.type === 'progress') {
      request.onProgress?.(data.progress ?? 0);
      return;
    }
    this.pending.delete(data.requestId);
    if (data.type === 'result') {
      request.resolve(data.result);
      return;
    }
    request.reject(new Error(data.error));
  }

  private stop(reason: Error): void {
    this.worker?.terminate();
    this.worker = null;
    this.failStart?.(reason);
    this.failStart = null;
    const requests = [...this.pending.values()];
    this.pending.clear();
    for (const request of requests) request.reject(reason);
  }
}

/**
 * The worker a feature uses, and the one that is loading to replace it. Loading
 * takes seconds, so a release or another init can arrive in the meantime.
 */
export class WorkerSlot {
  current: WasmWorkerManager | null = null;
  private loading: WasmWorkerManager | null = null;
  private generation = 0;

  /**
   * Start an init. It replaces one that is still loading. Call the returned
   * function after loading: it throws if this init was itself replaced or
   * released.
   */
  beginInit(feature: string): () => void {
    this.loading?.release();
    const generation = ++this.generation;
    return () => {
      if (generation !== this.generation) {
        throw new Error(`${feature} was released while it was loading`);
      }
    };
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  load(feature: string, ...args: Parameters<WasmWorkerManager['init']>): Promise<any> {
    this.loading = new WasmWorkerManager(feature);
    return this.loading.init(...args);
  }

  /** Switch to the loaded worker. */
  useLoaded(): void {
    this.current?.release();
    this.current = this.loading;
    this.loading = null;
  }

  useMainThread(): void {
    this.loading = null;
    this.useLoaded();
  }

  release(): void {
    this.generation++;
    this.loading?.release();
    this.useMainThread();
  }
}

/**
 * Tell the developer why a feature runs on the main thread. Any other error
 * (a missing model file, a bad config) would fail there too, so it is rethrown.
 */
export function warnWorkerFallback(feature: string, error: unknown): void {
  if (!(error instanceof WorkerStartError)) throw error;
  console.warn(
    `[${feature}] ${error.message}. Running on the main thread instead: the page will freeze while audio is processed.`
  );
}
