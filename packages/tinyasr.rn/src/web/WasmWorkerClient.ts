import type { RawProgress } from '../types/backend';
import { TinyAsrError } from '../utils/errors';
import { WASM_WORKER_SOURCE } from './wasmHostSource';

interface WorkerReply {
  id?: number;
  result?: unknown;
  error?: { code: string; message: string };
  progress?: RawProgress & { jobId: string };
}

interface Pending {
  resolve: (result: unknown) => void;
  reject: (error: unknown) => void;
}

/** Calls the methods of the WebAssembly host in its worker. */
export class WasmWorkerClient {
  private worker: Worker | null = null;
  private nextId = 1;
  private readonly pending = new Map<number, Pending>();
  private readonly progress = new Map<
    string,
    (progress: RawProgress) => void
  >();

  onProgress(
    jobId: string,
    listener: (progress: RawProgress) => void
  ): () => void {
    this.progress.set(jobId, listener);
    return () => {
      this.progress.delete(jobId);
    };
  }

  call<T>(
    method: string,
    params: object,
    transfer: Transferable[] = []
  ): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const worker = this.getWorker();
      const id = this.nextId;
      this.nextId += 1;
      this.pending.set(id, {
        resolve: resolve as (result: unknown) => void,
        reject,
      });
      try {
        worker.postMessage({ id, method, params }, transfer);
      } catch (error) {
        this.pending.delete(id);
        reject(error);
      }
    });
  }

  private getWorker(): Worker {
    if (this.worker) return this.worker;
    if (typeof Worker === 'undefined' || typeof WebAssembly === 'undefined') {
      throw new TinyAsrError(
        'UNAVAILABLE',
        'TinyASR needs Web Workers and WebAssembly.'
      );
    }
    const url = URL.createObjectURL(
      new Blob([WASM_WORKER_SOURCE], { type: 'text/javascript' })
    );
    const worker = new Worker(url);
    worker.onmessage = ({ data }: MessageEvent<WorkerReply>) => {
      // WebKit reads the Blob after the constructor returns, so free it on the first answer.
      URL.revokeObjectURL(url);
      this.receive(data);
    };
    worker.onerror = (event) => {
      this.fail(
        new TinyAsrError(
          'UNAVAILABLE',
          `The TinyASR worker failed: ${event.message || 'it could not start. Check that the content security policy allows blob: workers.'}`
        )
      );
    };
    this.worker = worker;
    return worker;
  }

  private receive(reply: WorkerReply): void {
    if (reply.progress) {
      this.progress.get(reply.progress.jobId)?.(reply.progress);
      return;
    }
    const pending = this.pending.get(reply.id!);
    if (!pending) return;
    this.pending.delete(reply.id!);
    if (reply.error) pending.reject(reply.error);
    else pending.resolve(reply.result);
  }

  /** A worker that failed has lost its models: reject what waits and start a new one next time. */
  private fail(error: TinyAsrError): void {
    this.worker?.terminate();
    this.worker = null;
    const waiting = [...this.pending.values()];
    this.pending.clear();
    for (const { reject } of waiting) reject(error);
  }
}
