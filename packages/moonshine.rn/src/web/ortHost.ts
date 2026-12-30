import {
  detectMoonshineOnnxRuntimeWasmBasePath,
  getOnnxRuntimeWasmBasePath,
} from './config';
import type {
  OrtExternalData,
  OrtFeed,
  OrtInputTensor,
  OrtOutputTensor,
  OrtSession,
  WebOrtRuntime,
  WebOrtTensor,
} from './ort-types';
import { ORT_WORKER_SOURCE } from './ortWorkerSource';

// Covers loading onnxruntime-web's script. Downloading and running a model has
// no limit.
const WORKER_START_TIMEOUT_MS = 30_000;

type PendingCall = {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  resolve: (result: any) => void;
  reject: (error: Error) => void;
};

class OrtWorker {
  private readonly worker: Worker;
  private readonly pending = new Map<number, PendingCall>();
  private nextCallId = 1;
  private sessionCount = 0;
  private droppedHandles: number[] = [];
  public stopped = false;

  private constructor(url: string) {
    this.worker = new Worker(url);
    this.worker.onmessage = ({ data }) => {
      const call = this.pending.get(data.id);
      this.pending.delete(data.id);
      if (data.error === undefined) call?.resolve(data.result);
      else call?.reject(new Error(data.error));
    };
    this.worker.onerror = (event) => {
      this.stop(new Error(event.message || 'The worker script was blocked'));
    };
  }

  public static async start(): Promise<OrtWorker> {
    const url = URL.createObjectURL(
      new Blob([ORT_WORKER_SOURCE], { type: 'text/javascript' })
    );
    let worker: OrtWorker;
    try {
      worker = new OrtWorker(url);
    } catch (error) {
      URL.revokeObjectURL(url);
      throw error;
    }
    const timer = setTimeout(
      () => worker.stop(new Error('The worker did not start in time')),
      WORKER_START_TIMEOUT_MS
    );
    try {
      await worker.call('start', {
        // A blob worker cannot resolve relative URLs.
        wasmBasePath: toAbsoluteUrl(detectMoonshineOnnxRuntimeWasmBasePath()),
      });
      clearTimeout(timer);
      await worker.call('probe', {});
      return worker;
    } catch (error) {
      worker.stop(new Error('The worker did not start'));
      throw error;
    } finally {
      clearTimeout(timer);
      // Not earlier: Safari reads the blob after the constructor returns.
      URL.revokeObjectURL(url);
    }
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private call(operation: string, args: object): Promise<any> {
    if (this.stopped) {
      return Promise.reject(new Error('The Moonshine web worker was stopped'));
    }
    return new Promise((resolve, reject) => {
      const id = this.nextCallId++;
      this.pending.set(id, { resolve, reject });
      this.worker.postMessage({ id, operation, args });
    });
  }

  public stop(reason: Error): void {
    this.stopped = true;
    this.worker.terminate();
    for (const call of this.pending.values()) call.reject(reason);
    this.pending.clear();
  }

  public async createSession(
    url: string,
    externalData: OrtExternalData[]
  ): Promise<OrtSession> {
    this.sessionCount += 1;
    let created: { id: number; inputNames: string[]; outputNames: string[] };
    try {
      created = await this.call('create', {
        url: toAbsoluteUrl(url),
        externalData: externalData.map((file) => ({
          ...file,
          url: toAbsoluteUrl(file.url),
        })),
      });
    } catch (error) {
      this.sessionGone();
      throw error;
    }

    let released = false;
    return {
      inputNames: created.inputNames,
      isUsable: () => !this.stopped,
      outputNames: created.outputNames,
      release: () => {
        if (released) return;
        released = true;
        // Stopping the worker is what gives its memory back, so the last
        // session does not need to be released first.
        if (this.sessionCount > 1) {
          this.call('release', { session: created.id }).catch(() => {});
        }
        this.sessionGone();
      },
      run: (feeds, read) => this.run(created.id, feeds, read),
    };
  }

  private sessionGone(): void {
    this.sessionCount -= 1;
    if (this.sessionCount === 0 && !this.stopped) {
      this.stop(new Error('The Moonshine model was released'));
    }
  }

  private async run(
    session: number,
    feeds: Record<string, OrtFeed>,
    read: string[]
  ): Promise<Record<string, OrtOutputTensor>> {
    if (this.droppedHandles.length > 0) {
      this.call('drop', { handles: this.droppedHandles }).catch(() => {});
      this.droppedHandles = [];
    }
    const outputs: Record<
      string,
      { data?: Float32Array; dims: number[]; handle?: number }
    > = await this.call('run', { session, feeds: mapValues(feeds, toMessage), read });
    return mapValues(outputs, ({ data, dims, handle }) =>
      handle === undefined
        ? { dims, dispose: () => {}, getData: async () => data! }
        : new WorkerTensor(dims, handle, {
            drop: () => this.droppedHandles.push(handle),
            read: () => this.call('read', { handle }),
          })
    );
  }
}

class WorkerTensor implements OrtOutputTensor {
  public constructor(
    public readonly dims: readonly number[],
    public readonly handle: number,
    private readonly owner: {
      drop: () => void;
      read: () => Promise<Float32Array>;
    }
  ) {}

  public dispose(): void {
    this.owner.drop();
  }

  public getData(): Promise<Float32Array> {
    return this.owner.read();
  }
}

/** An output of the main-thread runtime. */
class LocalTensor implements OrtOutputTensor {
  public constructor(public readonly tensor: WebOrtTensor) {}

  public get dims(): readonly number[] {
    return this.tensor.dims;
  }

  public dispose(): void {
    // Nothing refers to it after this, so it is garbage collected.
  }

  public async getData(): Promise<Float32Array> {
    return this.tensor.data as Float32Array;
  }
}

function toMessage(feed: OrtFeed): OrtInputTensor | { handle: number } {
  if (feed instanceof WorkerTensor) return { handle: feed.handle };
  if ('type' in feed) return feed;
  throw new Error('This tensor belongs to another Moonshine runtime');
}

function mapValues<T, R>(
  record: Record<string, T>,
  map: (value: T) => R
): Record<string, R> {
  return Object.fromEntries(
    Object.entries(record).map(([key, value]) => [key, map(value)])
  );
}

function toAbsoluteUrl(url: string): string {
  return new URL(url, document.baseURI).href;
}

function getGlobalRuntime(): WebOrtRuntime | null {
  const runtime = (globalThis as { ort?: WebOrtRuntime }).ort;
  return runtime?.InferenceSession && runtime.Tensor && runtime.env?.wasm
    ? runtime
    : null;
}

async function loadMainThreadRuntime(): Promise<WebOrtRuntime> {
  let runtime = getGlobalRuntime();
  if (!runtime) {
    const src = `${detectMoonshineOnnxRuntimeWasmBasePath()}ort.wasm.min.js`;
    await new Promise<void>((resolve, reject) => {
      const script = document.createElement('script');
      script.src = src;
      script.onload = () => resolve();
      script.onerror = () => reject(new Error(`Failed to load ${src}`));
      document.head.appendChild(script);
    });
    runtime = getGlobalRuntime();
    if (!runtime) throw new Error(`${src} did not define window.ort`);
  }
  runtime.env.wasm.numThreads = 1; // As in the worker.
  // The WASM files have to come from the same version as the script.
  runtime.env.wasm.wasmPaths = getOnnxRuntimeWasmBasePath(
    runtime.env.versions?.common
  );
  return runtime;
}

async function createMainThreadSession(
  url: string,
  externalData: OrtExternalData[]
): Promise<OrtSession> {
  const runtime = await loadMainThreadRuntime();
  const session = await runtime.InferenceSession.create(url, {
    executionProviders: ['wasm'],
    externalData: externalData.map((file) => ({
      data: file.url,
      path: file.path,
    })),
  });
  return {
    inputNames: session.inputNames,
    isUsable: () => true,
    outputNames: session.outputNames,
    release: () => {
      session.release?.().catch((error) => {
        console.warn('[moonshine] Could not release a session:', error);
      });
    },
    run: async (feeds) => {
      const inputs = mapValues(feeds, (feed) => {
        if (feed instanceof LocalTensor) return feed.tensor;
        if ('type' in feed) {
          return new runtime.Tensor(feed.type, feed.data, feed.dims);
        }
        throw new Error('This tensor belongs to another Moonshine runtime');
      });
      const outputs = await session.run(inputs);
      return mapValues(outputs, (tensor) => new LocalTensor(tensor));
    },
  };
}

let sharedWorker: Promise<OrtWorker> | null = null;
let workerFailed = false;

async function getWorker(): Promise<OrtWorker | null> {
  if (workerFailed) return null;
  const previous = sharedWorker;
  if (
    (await previous?.catch(() => null))?.stopped &&
    // Another caller may have started a new worker while this one waited.
    sharedWorker === previous
  ) {
    sharedWorker = null;
  }
  sharedWorker ??= OrtWorker.start();
  try {
    return await sharedWorker;
  } catch (error) {
    workerFailed = true;
    console.warn(
      '[moonshine] Could not start a web worker. Moonshine will run on the ' +
        'main thread and block the page while it works. Reason: ' +
        (error instanceof Error ? error.message : String(error))
    );
    return null;
  }
}

/**
 * Load a model in the shared worker, or on the main thread when the browser
 * cannot start one.
 */
export async function createOrtSession(
  url: string,
  externalData: OrtExternalData[] = []
): Promise<OrtSession> {
  const worker = await getWorker();
  return worker
    ? worker.createSession(url, externalData)
    : createMainThreadSession(url, externalData);
}
