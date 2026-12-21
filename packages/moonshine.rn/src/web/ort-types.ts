/** The parts of onnxruntime-web this package uses. */
export type WebOrtTensor = {
  data: unknown;
  dims: readonly number[];
};

export type WebOrtSession = {
  inputNames?: readonly string[];
  outputNames?: readonly string[];
  release?(): Promise<void>;
  run(
    feeds: Record<string, WebOrtTensor>
  ): Promise<Record<string, WebOrtTensor>>;
};

export type WebOrtRuntime = {
  env: {
    versions?: { common?: string };
    wasm: {
      numThreads?: number;
      wasmPaths?: unknown;
    };
  };
  InferenceSession: {
    create(
      path: string,
      options?: {
        executionProviders?: string[];
        externalData?: Array<{ data: string; path: string }>;
      }
    ): Promise<WebOrtSession>;
  };
  Tensor: new (
    type: string,
    data: OrtTensorData,
    dims: readonly number[]
  ) => WebOrtTensor;
};

export type OrtTensorData = Float32Array | Uint8Array | BigInt64Array;

/** A tensor built on this thread. */
export type OrtInputTensor = {
  data: OrtTensorData;
  dims: readonly number[];
  type: 'bool' | 'float32' | 'int64';
};

/**
 * A model output. Inside the worker it stays there until `dispose`, so feeding
 * it into the next run copies nothing.
 */
export type OrtOutputTensor = {
  dims: readonly number[];
  dispose(): void;
  getData(): Promise<Float32Array>;
};

export type OrtFeed = OrtInputTensor | OrtOutputTensor;

export type OrtSession = {
  inputNames?: readonly string[];
  /** False once the worker running it is gone. */
  isUsable(): boolean;
  outputNames?: readonly string[];
  release(): void;
  /** `read` names the outputs whose data the caller reads right away. */
  run(
    feeds: Record<string, OrtFeed>,
    read: string[]
  ): Promise<Record<string, OrtOutputTensor>>;
};

export type OrtExternalData = { path: string; url: string };
