jest.mock('react-native', () => ({ Platform: { OS: 'web' } }));
jest.mock('llama-tokenizer-js', () => ({
  __esModule: true,
  default: {
    decode: (tokens: number[]) =>
      tokens
        .filter((token) => token > 2)
        .map(() => 'word')
        .join(' '),
    vocabById: [],
  },
}));

import { MoonshineService } from '../services/MoonshineService.web';
import type {
  MoonshineLoadConfigBase,
  MoonshineTranscriptEvent,
} from '../types/interfaces';

const EOS = 2;
const WORD = 5;

/** Stands in for the ONNX Runtime worker: every run decodes three words. */
class FakeWorker {
  public static live = 0;
  public static created: string[] = [];
  public static runError: string | null = null;
  public onmessage: ((event: { data: unknown }) => void) | null = null;
  private readonly tensors = new Set<number>();
  private readonly sessions = new Map<number, string>();
  private queue = Promise.resolve();
  private nextId = 1;
  private steps = 0;
  private audioLength = 0;
  private stopped = false;

  public constructor() {
    FakeWorker.live += 1;
  }

  public terminate() {
    if (!this.stopped) FakeWorker.live -= 1;
    this.stopped = true;
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  public postMessage({ id, operation, args }: any) {
    this.queue = this.queue.then(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
      if (this.stopped) return;
      try {
        const result =
          operation === 'create'
            ? this.create(args.url)
            : operation === 'run'
              ? this.run(args)
              : undefined;
        this.onmessage?.({ data: { id, result } });
      } catch (error) {
        this.onmessage?.({ data: { id, error: (error as Error).message } });
      }
    });
  }

  private create(url: string) {
    FakeWorker.created.push(url);
    if (url.includes('missing') || url.includes('download.moonshine.ai')) {
      throw new Error(`Failed to fetch ${url}: HTTP 404`);
    }
    const id = this.nextId++;
    this.sessions.set(id, url);
    return { id, inputNames: [], outputNames: ['cross_attentions.0'] };
  }

  private run({
    session,
    feeds,
  }: {
    session: number;
    feeds: Record<string, { handle?: number; data?: Float32Array }>;
  }) {
    if (FakeWorker.runError) throw new Error(FakeWorker.runError);
    for (const { handle } of Object.values(feeds)) {
      if (handle && !this.tensors.has(handle)) {
        throw new Error('This tensor is in another worker');
      }
    }
    if (this.sessions.get(session)?.includes('intent')) {
      return { sentence_embedding: { data: new Float32Array([1]), dims: [1] } };
    }
    if (feeds.input_ids) {
      const url = this.sessions.get(session);
      if (url?.includes('attention') && this.audioLength > 9 * 16000) {
        throw new Error('The audio is too long for word timings');
      }
      // A decode starts without the cache.
      this.steps = feeds.use_cache_branch?.data?.[0] ? this.steps + 1 : 1;
      const data = new Float32Array(10);
      data[this.steps % 4 === 0 ? EOS : WORD] = 1;
      return { logits: { data, dims: [1, 1, 10] } };
    }
    this.audioLength = feeds.input_values?.data?.length ?? 0;
    const handle = this.nextId++;
    this.tensors.add(handle);
    return { last_hidden_state: { dims: [1, 10, 8], handle } };
  }
}

const globals = globalThis as unknown as Record<string, unknown>;
let blobCount = 0;

function speech(seconds: number): Float32Array {
  return Float32Array.from(
    { length: seconds * 16000 },
    (_, index) => 0.1 * Math.sin(index / 5)
  );
}

function createTranscriber(
  service: MoonshineService,
  config: Partial<MoonshineLoadConfigBase> & { modelPath?: string } = {}
) {
  return service.createTranscriberFromFiles({
    modelArch: 'tiny',
    modelPath: 'http://localhost/tiny',
    ...config,
  });
}

describe('MoonshineService on web', () => {
  let service: MoonshineService;

  beforeAll(() => {
    globals.document = { baseURI: 'http://localhost/' };
    globals.Worker = FakeWorker;
    URL.createObjectURL = () => `blob:http://localhost/${(blobCount += 1)}`;
    URL.revokeObjectURL = () => undefined;
  });

  beforeEach(() => {
    service = new MoonshineService();
    FakeWorker.created = [];
    FakeWorker.runError = null;
  });

  // Every test releases what it loads, so no worker may be left.
  afterEach(() => {
    expect(FakeWorker.live).toBe(0);
  });

  it('rejects transcribe() when the model fails', async () => {
    const transcriber = await createTranscriber(service);
    FakeWorker.runError = 'out of memory';
    await expect(
      transcriber.transcribe({ input: speech(2), sampleRate: 16000 })
    ).rejects.toMatchObject({
      code: 'MOONSHINE_TRANSCRIBE_ERROR',
      message: 'out of memory',
    });
    await transcriber.release();
  });

  it('ignores vadThreshold', async () => {
    const transcriber = await createTranscriber(service, {
      options: { vadThreshold: 0.5 },
    });
    const result = await transcriber.transcribe({
      input: speech(2),
      sampleRate: 16000,
    });
    expect(result.text).toBe('word word word');
    await transcriber.release();
  });

  it('transcribes quiet speech when vadThreshold is 0', async () => {
    const quiet = Array.from(speech(2), (sample) => sample * 0.001);
    for (const [options, text] of [
      [undefined, ''],
      [{ vadThreshold: 0 }, 'word word word'],
    ] as const) {
      const transcriber = await createTranscriber(service, { options });
      const result = await transcriber.transcribe({
        input: quiet,
        sampleRate: 16000,
      });
      expect(result.text).toBe(text);
      await transcriber.release();
    }
  });

  it('joins lines with a space', async () => {
    const transcriber = await createTranscriber(service);
    const result = await transcriber.transcribe({
      input: [...speech(1), ...new Float32Array(16000), ...speech(1)],
      sampleRate: 16000,
    });
    expect(result.lines).toHaveLength(2);
    expect(result.text).toBe('word word word word word word');
    await transcriber.release();
  });

  it('accepts long chunks', async () => {
    const transcriber = await createTranscriber(service);
    const result = await transcriber.transcribe({
      chunkDurationMs: 10000,
      input: speech(31),
      sampleRate: 16000,
    });
    expect(result.text).not.toBe('');
    await transcriber.release();
  });

  it('keeps each model in one worker when two load after a release', async () => {
    await (await createTranscriber(service)).release();
    const transcribers = await Promise.all([
      createTranscriber(service),
      createTranscriber(service, { modelPath: 'http://localhost/other' }),
    ]);
    expect(FakeWorker.live).toBe(1);
    for (const transcriber of transcribers) {
      const result = await transcriber.transcribe({
        input: speech(1),
        sampleRate: 16000,
      });
      expect(result.text).toBe('word word word');
      await transcriber.release();
    }
  });

  it('transcribes with word timestamps from memory while something listens', async () => {
    const transcriber = await service.createTranscriberFromMemory({
      includeAudioData: true,
      modelArch: 'tiny',
      modelData: [[1], [2], [3]],
      options: { wordTimestamps: true },
    });
    const events: string[] = [];
    transcriber.addListener((event) => events.push(event.type));
    const result = await transcriber.transcribe({
      input: speech(1),
      sampleRate: 16000,
    });
    expect(result.text).toBe('word word word');
    expect(result.lines[0]?.audioData).toHaveLength(16000);
    expect(events).toContain('lineStarted');
    await transcriber.release();
  });

  it('finishes when the drafts fail on long audio', async () => {
    const transcriber = await createTranscriber(service, {
      options: { wordTimestamps: true },
      webDecoderUrl: 'http://localhost/decoder_with_attention.ort',
      webEncoderUrl: 'http://localhost/encoder_model.onnx',
    });
    transcriber.addListener(() => undefined);
    const result = await transcriber.transcribe({
      chunkDurationMs: 5000,
      input: speech(10),
      sampleRate: 16000,
    });
    expect(result.text).toBe('word word word word word word');
    await transcriber.release();
  });

  it('keeps the speech model when the progress model is missing', async () => {
    const transcriber = await createTranscriber(service, {
      options: { wordTimestamps: true },
      webProgressModelBasePath: 'http://localhost/missing',
    });
    const removeListener = transcriber.addListener(() => undefined);
    await expect(
      transcriber.transcribe({ input: speech(1), sampleRate: 16000 })
    ).rejects.toThrow('HTTP 404');
    removeListener();
    FakeWorker.created = [];
    await transcriber.transcribe({ input: speech(1), sampleRate: 16000 });
    expect(FakeWorker.created).toEqual([]);
    await transcriber.release();
  });

  it('leaves no worker when released while the draft model loads', async () => {
    const transcriber = await createTranscriber(service, {
      options: { wordTimestamps: true },
    });
    transcriber.addListener(() => undefined);
    FakeWorker.created = [];
    const result = transcriber.transcribe({
      input: speech(1),
      sampleRate: 16000,
    });
    result.catch(() => undefined);
    while (FakeWorker.created.length === 0) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    await transcriber.release();
    await expect(result).rejects.toMatchObject({
      code: 'MOONSHINE_TRANSCRIPTION_CANCELLED',
    });
    await new Promise((resolve) => setTimeout(resolve, 50));
  });

  it('rejects with the cancelled code when released during transcribe()', async () => {
    const transcriber = await createTranscriber(service);
    const result = transcriber.transcribe({
      input: speech(3),
      sampleRate: 16000,
    });
    result.catch(() => undefined);
    await new Promise((resolve) => setTimeout(resolve, 5));
    await transcriber.release();
    await expect(result).rejects.toMatchObject({
      code: 'MOONSHINE_TRANSCRIPTION_CANCELLED',
    });
  });

  it.each([false, true])(
    'rejects with the cancelled code when released right after transcribe() (word timestamps: %s)',
    async (wordTimestamps) => {
      const transcriber = await createTranscriber(service, {
        options: { wordTimestamps },
      });
      const result = transcriber.transcribe({
        input: speech(1),
        sampleRate: 16000,
      });
      result.catch(() => undefined);
      await transcriber.release();
      await expect(result).rejects.toMatchObject({
        code: 'MOONSHINE_TRANSCRIPTION_CANCELLED',
      });
    }
  );

  it('rejects with a code when the pass with word timestamps fails', async () => {
    const transcriber = await createTranscriber(service, {
      options: { wordTimestamps: true },
    });
    FakeWorker.runError = 'out of memory';
    await expect(
      transcriber.transcribe({ input: speech(1), sampleRate: 16000 })
    ).rejects.toMatchObject({ code: 'MOONSHINE_TRANSCRIBE_ERROR' });
    await transcriber.release();
  });

  it('starts every live session at 0', async () => {
    const transcriber = await createTranscriber(service);
    const starts: Array<number | undefined> = [];
    transcriber.addListener((event) => {
      if (event.type === 'lineStarted') starts.push(event.line?.startedAtMs);
    });
    for (let session = 0; session < 2; session += 1) {
      await transcriber.start();
      await transcriber.addAudio(Array.from(speech(1)), 16000);
      // The second start() does not wait for this stop().
      const stopped = transcriber.stop();
      if (session === 1) await stopped;
    }
    expect(starts).toEqual([0, 0]);
    await transcriber.release();
  });

  it('rejects calls on a released transcriber instead of throwing', async () => {
    const transcriber = await createTranscriber(service);
    await transcriber.release();
    await expect(
      transcriber.addAudio([0.1], 16000).catch((error) => error.code)
    ).resolves.toBe('MOONSHINE_NOT_INITIALIZED');
  });

  it('sends no progress for a live session after an aborted transcribe()', async () => {
    const transcriber = await createTranscriber(service);
    const events: MoonshineTranscriptEvent[] = [];
    transcriber.addListener((event) => events.push(event));
    await expect(
      transcriber.transcribe({
        input: speech(1),
        progress: {},
        sampleRate: 16000,
        signal: { aborted: true },
      })
    ).rejects.toThrow('cancelled');
    await transcriber.start();
    await transcriber.addAudio(Array.from(speech(1)), 16000);
    await transcriber.stop();
    expect(events.map(({ type }) => type)).toContain('lineCompleted');
    expect(events.map(({ type }) => type)).not.toContain(
      'transcriptionProgress'
    );
    await transcriber.release();
  });

  it('unregisters an intent phrase with spaces around it', async () => {
    globals.fetch = async () => ({
      arrayBuffer: async () => new Uint8Array([1, 65]).buffer,
      ok: true,
    });
    const recognizer = await service.createIntentRecognizer({
      modelPath: 'http://localhost/intent',
    });
    await recognizer.registerIntent(' A ');
    const { match } = await recognizer.processUtterance('A');
    expect(match?.triggerPhrase).toBe(' A ');
    await recognizer.unregisterIntent(' A ');
    await expect(recognizer.getIntentCount()).resolves.toBe(0);
    await recognizer.release();
  });
});
