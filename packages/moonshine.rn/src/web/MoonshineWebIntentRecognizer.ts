import { MoonshineWebBinTokenizer } from './MoonshineWebBinTokenizer';
import type { OrtInputTensor, OrtSession } from './ort-types';
import { createOrtSession } from './ortHost';

type LoadedIntentModel = {
  session: OrtSession;
  tokenizer: MoonshineWebBinTokenizer;
};

const BOS_TOKEN_ID = 2;
const EOS_TOKEN_ID = 1;
const MAX_SEQUENCE_LENGTH = 2048;

function createInt64Tensor(values: number[]): OrtInputTensor {
  return {
    data: BigInt64Array.from(values.map(BigInt)),
    dims: [1, values.length],
    type: 'int64',
  };
}

function normalizeEmbedding(values: Float32Array): Float32Array {
  let sumSquares = 0;
  for (const value of values) {
    sumSquares += value * value;
  }
  const norm = Math.sqrt(sumSquares);
  if (norm <= 0) {
    return values;
  }
  const normalized = new Float32Array(values.length);
  for (let index = 0; index < values.length; index += 1) {
    normalized[index] = values[index]! / norm;
  }
  return normalized;
}

function cosineSimilarity(
  left: Float32Array,
  right: Float32Array
): number {
  if (left.length === 0 || left.length !== right.length) {
    return 0;
  }
  let dotProduct = 0;
  for (let index = 0; index < left.length; index += 1) {
    dotProduct += (left[index] ?? 0) * (right[index] ?? 0);
  }
  return dotProduct;
}

function resolveIntentModelFileName(modelVariant?: string): string {
  const variant = modelVariant?.trim() || 'q4';
  switch (variant) {
    case 'fp32':
      return 'model.onnx';
    case 'fp16':
      return 'model_fp16.onnx';
    case 'q8':
    case 'quantized':
      return 'model_quantized.onnx';
    case 'q4':
      return 'model_q4.onnx';
    case 'q4f16':
      return 'model_q4f16.onnx';
    default:
      throw new Error(`Unsupported Moonshine web intent model variant: ${variant}`);
  }
}

function trimTrailingSlashes(value: string): string {
  let end = value.length;
  while (end > 0 && value[end - 1] === '/') {
    end -= 1;
  }
  return value.slice(0, end);
}

function joinPath(basePath: string, fileName: string): string {
  const trimmed = trimTrailingSlashes(basePath);
  return `${trimmed}/${fileName}`;
}

export class MoonshineWebIntentRecognizerModel {
  private loading: Promise<LoadedIntentModel> | null = null;

  public constructor(
    private readonly modelPath: string,
    private readonly modelVariant: string
  ) {}

  public async getEmbedding(text: string): Promise<Float32Array> {
    const { session, tokenizer } = await this.load();

    const tokenIds = this.tokenize(tokenizer, text);
    const output = await session.run(
      {
        attention_mask: createInt64Tensor(new Array(tokenIds.length).fill(1)),
        input_ids: createInt64Tensor(tokenIds),
      },
      ['sentence_embedding']
    );
    const { sentence_embedding: embedding, ...unused } = output;
    Object.values(unused).forEach((tensor) => tensor.dispose());
    if (!embedding) {
      throw new Error('Moonshine web intent model did not return sentence_embedding');
    }

    return normalizeEmbedding(await embedding.getData());
  }

  public async load(): Promise<LoadedIntentModel> {
    const previous = this.loading;
    const current = await previous;
    if (current?.session.isUsable()) return current;
    // Another caller may have started the load while this one waited.
    if (!this.loading || this.loading === previous) {
      this.loading = this.loadModel();
    }
    const loading = this.loading;
    try {
      return await loading;
    } catch (error) {
      if (this.loading === loading) this.loading = null;
      throw error;
    }
  }

  public release(): void {
    this.loading?.then(({ session }) => session.release()).catch(() => {});
    this.loading = null;
  }

  private async loadModel(): Promise<LoadedIntentModel> {
    const modelFileName = resolveIntentModelFileName(this.modelVariant);
    const externalDataFileName = `${modelFileName}_data`;
    const loadingSession = createOrtSession(
      joinPath(this.modelPath, modelFileName),
      [
        {
          path: externalDataFileName,
          url: joinPath(this.modelPath, externalDataFileName),
        },
      ]
    );
    try {
      const [tokenizer, session] = await Promise.all([
        MoonshineWebBinTokenizer.fromUrl(
          joinPath(this.modelPath, 'tokenizer.bin')
        ),
        loadingSession,
      ]);
      return { session, tokenizer };
    } catch (error) {
      // The session may still be loading when the tokenizer fails.
      loadingSession.then((session) => session.release()).catch(() => {});
      throw error;
    }
  }

  public similarity(
    left: Float32Array,
    right: Float32Array
  ): number {
    return cosineSimilarity(left, right);
  }

  private tokenize(
    tokenizer: MoonshineWebBinTokenizer,
    text: string
  ): number[] {
    const tokens = [BOS_TOKEN_ID, ...tokenizer.textToTokens(text), EOS_TOKEN_ID];
    if (tokens.length > MAX_SEQUENCE_LENGTH) {
      tokens.length = MAX_SEQUENCE_LENGTH;
      tokens[tokens.length - 1] = EOS_TOKEN_ID;
    }
    return tokens;
  }
}
