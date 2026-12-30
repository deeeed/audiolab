import llamaTokenizer from 'llama-tokenizer-js';
import type {
  OrtFeed,
  OrtInputTensor,
  OrtOutputTensor,
  OrtSession,
} from './ort-types';
import { createOrtSession } from './ortHost';
import type { MoonshineLineWordTiming } from '../types/interfaces';
import { alignWordsFromCrossAttention } from './wordAlignment';

type WebModelShape = {
  headDim: number;
  numKVHeads: number;
  numLayers: number;
};

type LoadedSessions = {
  decoderSession: OrtSession;
  encoderSession: OrtSession;
  wordTimestampsEnabled: boolean;
  wordTimestampsFailureReason?: string;
};

function decoderSupportsCrossAttention(
  decoderSession: OrtSession
): boolean | null {
  if (!Array.isArray(decoderSession.outputNames)) {
    return null;
  }
  return decoderSession.outputNames.some((name) =>
    name.startsWith('cross_attentions.')
  );
}

export type MoonshineWebTranscription = {
  text: string;
  words?: MoonshineLineWordTiming[];
  wordTimestampsEnabled?: boolean;
  wordTimestampsFailureReason?: string;
};

type ModelPathSource = {
  kind: 'path';
  modelBasePath: string;
};

type ModelUrlSource = {
  kind: 'urls';
  decoderUrl: string;
  encoderUrl: string;
};

type WebModelSource = ModelPathSource | ModelUrlSource;

const MODEL_SHAPES: Record<'tiny' | 'base', WebModelShape> = {
  tiny: {
    numLayers: 6,
    numKVHeads: 8,
    headDim: 36,
  },
  base: {
    numLayers: 8,
    numKVHeads: 8,
    headDim: 52,
  },
};

function argMax(values: Float32Array): number {
  let bestIndex = 0;
  let bestValue = values[0] ?? Number.NEGATIVE_INFINITY;
  for (let index = 1; index < values.length; index += 1) {
    const value = values[index] ?? Number.NEGATIVE_INFINITY;
    if (value > bestValue) {
      bestValue = value;
      bestIndex = index;
    }
  }
  return bestIndex;
}

function createInt64Tensor(values: number[]): OrtInputTensor {
  return {
    data: BigInt64Array.from(values.map(BigInt)),
    dims: [1, values.length],
    type: 'int64',
  };
}

function createAttentionMaskTensor(length: number): OrtInputTensor {
  return {
    data: new BigInt64Array(length).fill(1n),
    dims: [1, length],
    type: 'int64',
  };
}

const MOONSHINE_CDN = 'https://download.moonshine.ai/model/';

function getQuantizedBasePath(modelBasePath: string): string {
  return modelBasePath.endsWith('/quantized')
    ? modelBasePath
    : `${modelBasePath}/quantized`;
}

function resolveAttentionDecoderCandidates(
  modelArch: 'tiny' | 'base',
  modelBasePath: string
): string[] {
  const quantizedBasePath = getQuantizedBasePath(modelBasePath);
  const candidates = quantizedBasePath.startsWith(MOONSHINE_CDN)
    ? [] // The CDN has only the tiny-en one.
    : [
        `${quantizedBasePath}/decoder_with_attention.ort`,
        `${quantizedBasePath}/decoder_with_attention.onnx`,
      ];
  if (modelArch === 'tiny') {
    candidates.push(
      `${MOONSHINE_CDN}tiny-en/quantized/decoder_with_attention.ort`
    );
  }
  return candidates;
}

async function createSessionFromCandidates(
  candidates: string[],
  errorsOut: string[]
): Promise<OrtSession | null> {
  for (const candidate of candidates) {
    try {
      return await createOrtSession(candidate);
    } catch (error) {
      errorsOut.push(
        `${candidate}: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }
  return null;
}

export class MoonshineWebModel {
  private loading: Promise<LoadedSessions> | null = null;
  private released = false;
  private lastLatencyMs: number | undefined;
  private readonly wordTimestampsRequested: boolean;
  private wordTimestampsEnabled = false;
  private wordTimestampsFailureReason?: string;

  public constructor(
    private readonly modelArch: 'tiny' | 'base',
    private readonly source: WebModelSource,
    options: { wordTimestamps?: boolean } = {}
  ) {
    this.wordTimestampsRequested = options.wordTimestamps === true;
  }

  public getLatency(): number | undefined {
    return this.lastLatencyMs;
  }

  public getWordTimestampsFailureReason(): string | undefined {
    return this.wordTimestampsFailureReason;
  }

  public supportsWordTimestamps(): boolean {
    return this.wordTimestampsEnabled;
  }

  public async load(): Promise<LoadedSessions> {
    const previous = this.loading;
    const current = await previous;
    if (this.released) throw new Error('The Moonshine model was released');
    if (current?.decoderSession.isUsable()) return current;
    // Another caller may have started the load while this one waited.
    if (!this.loading || this.loading === previous) {
      this.loading = this.loadSessions();
    }
    const loading = this.loading;
    try {
      const loaded = await loading;
      this.wordTimestampsEnabled = loaded.wordTimestampsEnabled;
      this.wordTimestampsFailureReason = loaded.wordTimestampsFailureReason;
      return loaded;
    } catch (error) {
      if (this.loading === loading) this.loading = null;
      throw error;
    }
  }

  public release(): void {
    this.released = true;
    this.loading
      ?.then(({ decoderSession, encoderSession }) => {
        decoderSession.release();
        encoderSession.release();
      })
      .catch(() => {});
    this.loading = null;
  }

  private async loadSessions(): Promise<LoadedSessions> {
    if (this.source.kind === 'urls') {
      const decoderSession = await createOrtSession(this.source.decoderUrl);
      const encoderSession = await createOrtSession(
        this.source.encoderUrl
      ).catch((error) => {
        decoderSession.release();
        throw error;
      });
      const attentionSupport = decoderSupportsCrossAttention(decoderSession);
      return {
        decoderSession,
        encoderSession,
        // Older ORT-Web builds may not expose outputNames. In that case keep
        // the request optimistic and let transcribeDetailed() detect missing
        // cross-attention tensors at runtime instead of rejecting a potentially
        // valid decoder up front.
        wordTimestampsEnabled:
          this.wordTimestampsRequested && attentionSupport !== false,
        wordTimestampsFailureReason:
          this.wordTimestampsRequested && attentionSupport === false
            ? 'Word timestamps were requested, but the loaded decoder does not expose cross-attention outputs.'
            : undefined,
      };
    }

    const quantizedBasePath = getQuantizedBasePath(this.source.modelBasePath);
    const encoderSession = await createOrtSession(
      `${quantizedBasePath}/encoder_model.onnx`
    );
    const decoderErrors: string[] = [];
    const attentionDecoderSession = this.wordTimestampsRequested
      ? await createSessionFromCandidates(
          resolveAttentionDecoderCandidates(
            this.modelArch,
            this.source.modelBasePath
          ),
          decoderErrors
        )
      : null;
    const decoderSession =
      attentionDecoderSession ??
      (await createOrtSession(
        `${quantizedBasePath}/decoder_model_merged.onnx`
      ).catch((error) => {
        encoderSession.release();
        throw error;
      }));
    return {
      decoderSession,
      encoderSession,
      wordTimestampsEnabled: attentionDecoderSession != null,
      wordTimestampsFailureReason:
        this.wordTimestampsRequested && attentionDecoderSession == null
          ? decoderErrors.join(' | ') ||
            'No attention-enabled web decoder was available.'
          : undefined,
    };
  }

  public async transcribe(audio: Float32Array): Promise<string> {
    const result = await this.transcribeDetailed(audio);
    return result.text;
  }

  public async transcribeDetailed(
    audio: Float32Array,
    options: { wordTimestamps?: boolean } = {}
  ): Promise<MoonshineWebTranscription> {
    const heldTensors = new Set<OrtOutputTensor>();
    try {
      return await this.runModel(audio, options, heldTensors);
    } finally {
      heldTensors.forEach((tensor) => tensor.dispose());
    }
  }

  /** `heldTensors` collects the outputs that still have to be disposed. */
  private async runModel(
    audio: Float32Array,
    options: { wordTimestamps?: boolean },
    heldTensors: Set<OrtOutputTensor>
  ): Promise<MoonshineWebTranscription> {
    const { decoderSession, encoderSession } = await this.load();
    const shape = MODEL_SHAPES[this.modelArch];
    const startedAt = performance.now();
    const maxLength = Math.max(1, Math.trunc((audio.length / 16000) * 6));

    const encoderFeeds: Record<string, OrtFeed> = {
      input_values: { data: audio, dims: [1, audio.length], type: 'float32' },
    };
    if (encoderSession.inputNames?.includes('attention_mask')) {
      encoderFeeds.attention_mask = createAttentionMaskTensor(audio.length);
    }

    const encoderOutput = await encoderSession.run(encoderFeeds, []);
    Object.values(encoderOutput).forEach((tensor) => heldTensors.add(tensor));
    const encoderHiddenStates = encoderOutput.last_hidden_state!;
    const encoderFrameCount = encoderHiddenStates.dims[1] ?? 0;

    const pastKeyValues: Record<string, OrtFeed> = Object.fromEntries(
      Array.from({ length: shape.numLayers }, (_, layerIndex) =>
        ['decoder', 'encoder'].flatMap((branch) =>
          ['key', 'value'].map((kind) => [
            `past_key_values.${layerIndex}.${branch}.${kind}`,
            {
              data: new Float32Array(0),
              dims: [0, shape.numKVHeads, 1, shape.headDim],
              type: 'float32' as const,
            },
          ])
        )
      ).flat()
    );

    const tokens = [1];
    let nextInputIds = [1];
    const crossAttentionTensors: Float32Array[] = [];
    let crossAttentionHeads = 0;
    let crossAttentionEncoderFrames = 0;
    let collectCrossAttention =
      options.wordTimestamps && this.wordTimestampsEnabled;

    const crossAttentionNames = Array.from(
      { length: shape.numLayers },
      (_, layerIndex) => `cross_attentions.${layerIndex}`
    );

    for (let index = 0; index < maxLength; index += 1) {
      const decoderInput: Record<string, OrtFeed> = {
        input_ids: createInt64Tensor(nextInputIds),
        encoder_hidden_states: encoderHiddenStates,
        use_cache_branch: {
          data: new Uint8Array([index > 0 ? 1 : 0]),
          dims: [1],
          type: 'bool',
        },
        ...pastKeyValues,
      };
      if (
        encoderFrameCount > 0 &&
        decoderSession.inputNames?.includes('encoder_attention_mask')
      ) {
        decoderInput.encoder_attention_mask =
          createAttentionMaskTensor(encoderFrameCount);
      }

      const decoderOutput = await decoderSession.run(
        decoderInput,
        collectCrossAttention
          ? ['logits', ...crossAttentionNames]
          : ['logits']
      );
      Object.values(decoderOutput).forEach((tensor) => heldTensors.add(tensor));
      const logits = await decoderOutput.logits!.getData();
      const nextToken = argMax(logits);
      tokens.push(nextToken);

      if (nextToken === 2) {
        break;
      }

      nextInputIds = [nextToken];

      if (collectCrossAttention) {
        const stepAttentionTensors: Float32Array[] = [];
        let stepAttentionHeads = 0;
        let stepAttentionEncoderFrames = 0;

        for (
          let layerIndex = 0;
          layerIndex < shape.numLayers;
          layerIndex += 1
        ) {
          const attentionTensor =
            decoderOutput[`cross_attentions.${layerIndex}`];
          if (!attentionTensor) {
            collectCrossAttention = false;
            crossAttentionTensors.length = 0;
            break;
          }

          const attentionHeads = attentionTensor.dims[1] ?? shape.numKVHeads;
          const attentionEncoderFrames =
            attentionTensor.dims[3] ?? attentionTensor.dims[2] ?? 0;

          if (stepAttentionHeads === 0) {
            stepAttentionHeads = attentionHeads;
            stepAttentionEncoderFrames = attentionEncoderFrames;
          } else if (
            stepAttentionHeads !== attentionHeads ||
            stepAttentionEncoderFrames !== attentionEncoderFrames
          ) {
            collectCrossAttention = false;
            crossAttentionTensors.length = 0;
            break;
          }

          if (crossAttentionHeads === 0) {
            crossAttentionHeads = attentionHeads;
            crossAttentionEncoderFrames = attentionEncoderFrames;
          } else if (
            crossAttentionHeads !== attentionHeads ||
            crossAttentionEncoderFrames !== attentionEncoderFrames
          ) {
            collectCrossAttention = false;
            crossAttentionTensors.length = 0;
            break;
          }

          const attentionData = await attentionTensor.getData();
          stepAttentionTensors.push(attentionData);
        }

        if (collectCrossAttention) {
          crossAttentionTensors.push(...stepAttentionTensors);
        }
      }

      const presentKeyValues = Object.entries(decoderOutput)
        .filter(([key]) => key.includes('present'))
        .map(([, value]) => value);

      Object.keys(pastKeyValues).forEach((key, presentIndex) => {
        const tensor = presentKeyValues[presentIndex];
        if (!tensor) {
          return;
        }
        if (index === 0 || key.includes('decoder')) {
          pastKeyValues[key] = tensor;
        }
      });

      const nextFeeds = new Set<OrtFeed>(Object.values(pastKeyValues));
      nextFeeds.add(encoderHiddenStates);
      for (const tensor of heldTensors) {
        if (!nextFeeds.has(tensor)) {
          tensor.dispose();
          heldTensors.delete(tensor);
        }
      }
    }

    this.lastLatencyMs = performance.now() - startedAt;
    const text = llamaTokenizer.decode(tokens.slice(0, -1));

    if (
      !options.wordTimestamps ||
      !this.wordTimestampsEnabled ||
      crossAttentionTensors.length === 0 ||
      crossAttentionHeads <= 0 ||
      crossAttentionEncoderFrames <= 0
    ) {
      return {
        text,
        wordTimestampsEnabled: this.wordTimestampsEnabled,
        wordTimestampsFailureReason: this.wordTimestampsFailureReason,
      };
    }

    const crossAttentionBuffer = new Float32Array(
      crossAttentionTensors.reduce((total, tensor) => total + tensor.length, 0)
    );
    let offset = 0;
    for (const tensor of crossAttentionTensors) {
      crossAttentionBuffer.set(tensor, offset);
      offset += tensor.length;
    }

    const perLayerStep = crossAttentionHeads * crossAttentionEncoderFrames;
    const totalSteps = Math.floor(
      crossAttentionTensors.length / shape.numLayers
    );
    const rearranged = new Float32Array(
      shape.numLayers *
        crossAttentionHeads *
        totalSteps *
        crossAttentionEncoderFrames
    );

    for (let stepIndex = 0; stepIndex < totalSteps; stepIndex += 1) {
      for (let layerIndex = 0; layerIndex < shape.numLayers; layerIndex += 1) {
        const sourceOffset =
          (stepIndex * shape.numLayers + layerIndex) * perLayerStep;
        for (
          let headIndex = 0;
          headIndex < crossAttentionHeads;
          headIndex += 1
        ) {
          const destinationOffset =
            ((layerIndex * crossAttentionHeads + headIndex) * totalSteps +
              stepIndex) *
            crossAttentionEncoderFrames;
          const headOffset =
            sourceOffset + headIndex * crossAttentionEncoderFrames;
          rearranged.set(
            crossAttentionBuffer.subarray(
              headOffset,
              headOffset + crossAttentionEncoderFrames
            ),
            destinationOffset
          );
        }
      }
    }

    const words = alignWordsFromCrossAttention(
      rearranged,
      shape.numLayers,
      crossAttentionHeads,
      totalSteps,
      crossAttentionEncoderFrames,
      tokens,
      audio.length / 16000 / crossAttentionEncoderFrames,
      llamaTokenizer as {
        decode(
          tokenIds: number[],
          addBosToken?: boolean,
          addPrecedingSpace?: boolean
        ): string;
        vocabById: string[];
      }
    );

    return words.length > 0
      ? {
          text,
          words,
          wordTimestampsEnabled: this.wordTimestampsEnabled,
          wordTimestampsFailureReason: this.wordTimestampsFailureReason,
        }
      : {
          text,
          wordTimestampsEnabled: this.wordTimestampsEnabled,
          wordTimestampsFailureReason: this.wordTimestampsFailureReason,
        };
  }
}
