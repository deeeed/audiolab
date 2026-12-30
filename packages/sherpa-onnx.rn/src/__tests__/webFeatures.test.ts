import { AudioTaggingMixin } from '../web/features/audioTagging';
import { DiarizationMixin } from '../web/features/diarization';
import { KwsMixin } from '../web/features/kws';
import { LanguageIdMixin } from '../web/features/languageId';
import { PunctuationMixin } from '../web/features/punctuation';
import { SpeakerIdMixin } from '../web/features/speakerId';
import { VadMixin } from '../web/features/vad';

jest.mock('../web/wasmLoader', () => ({
  loadCombinedWasm: jest.fn().mockResolvedValue(undefined),
  getSherpaOnnxConfig: () => ({ useWorker: false }),
  detectWasmBasePath: () => '/wasm/',
  toAbsoluteUrl: (url: string) => url,
}));

const BASE = 'https://models.example';
const files = new Map<string, Uint8Array>();
const win: Record<string, any> = {};
(globalThis as any).window = win;

beforeEach(() => {
  jest.spyOn(console, 'log').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
  files.clear();
  win.Module = {
    FS: {
      mkdir: jest.fn(),
      writeFile: (path: string, data: Uint8Array) => files.set(path, data),
      readFile: (path: string) => files.get(path),
      analyzePath: (path: string) => ({ exists: files.has(path) }),
    },
  };
  win.SherpaOnnx = {
    FileSystem: { fileExists: (path: string) => files.has(path), removePath: jest.fn() },
  };
});
afterEach(() => jest.restoreAllMocks());

/** A stream or an engine whose free() is counted. */
const engine = (extra: object = {}) => ({ handle: 1, free: jest.fn(), ...extra });

describe('a model with a file that did not load', () => {
  const put = (path: string) => files.set(path, new Uint8Array(1));

  it('names the file instead of creating the engine', async () => {
    const createAudioTagging = jest.fn();
    const createLanguageId = jest.fn();
    const createPunctuation = jest.fn();
    const createDiarization = jest.fn();
    Object.assign(win.SherpaOnnx, {
      AudioTagging: { loadModel: async () => ({ modelDir: '/m', modelPath: '/m/model.onnx', labelsPath: '/m/labels.txt' }), createAudioTagging },
      LanguageId: { loadModel: async () => ({ modelDir: '/m', encoderPath: '/m/e', decoderPath: '/m/d' }), createLanguageId },
      Punctuation: { loadModel: async () => ({ modelDir: '/m', modelPath: '/m/model.onnx', vocabPath: '/m/bpe.vocab' }), createPunctuation },
      SpeakerDiarization: { loadModel: async () => ({ modelDir: '/m', segmentationPath: '/m/s', embeddingPath: '/m/emb' }), createDiarization },
    });
    ['/m/model.onnx', '/m/e', '/m/emb'].forEach(put);
    const config = { modelDir: '/m', modelBaseUrl: BASE, bpeVocab: 'my.vocab' } as any;

    expect(await new (AudioTaggingMixin(class {}))().initAudioTagging(config)).toEqual({
      success: false, error: `Failed to load audio tagging model files: ${BASE}/labels.txt`,
    });
    expect(await new (LanguageIdMixin(class {}))().initLanguageId(config)).toEqual({
      success: false, error: `Failed to load language ID model files: ${BASE}/tiny-decoder.onnx`,
    });
    expect(await new (PunctuationMixin(class {}))().initPunctuation(config)).toEqual({
      success: false, error: `Failed to load punctuation model files: ${BASE}/my.vocab`,
    });
    expect(await new (DiarizationMixin(class {}))().initDiarization(config)).toEqual({
      success: false, sampleRate: 0, error: `Failed to load diarization model files: ${BASE}/segmentation.onnx`,
    });
    for (const create of [createAudioTagging, createLanguageId, createPunctuation, createDiarization]) {
      expect(create).not.toHaveBeenCalled();
    }
    expect(win.SherpaOnnx.FileSystem.removePath).toHaveBeenCalledTimes(4);
  });
});

describe('web audio tagging', () => {
  it('refuses empty audio', async () => {
    const tagging = new (AudioTaggingMixin(class {}))();
    const createStream = jest.fn();
    tagging.audioTagger = engine({ createStream }) as any;
    expect(await tagging.processAndComputeAudioSamples({ sampleRate: 16000, samples: [] })).toMatchObject({
      success: false, error: 'The audio is empty',
    });
    expect(createStream).not.toHaveBeenCalled();
  });
});

describe('web KWS', () => {
  const config = { modelDir: '/kws', modelBaseUrl: BASE } as any;
  const spotters: Array<ReturnType<typeof engine>> = [];
  let served: Record<string, string>;

  beforeEach(() => {
    spotters.length = 0;
    served = { 'tokens.txt': 'HEY 0\nYOU 1\n', 'keywords.txt': 'HEY\n', 'other.txt': 'YOU\n' };
    win.SherpaOnnx.fetchWithProgress = async (url: string) =>
      new TextEncoder().encode(served[url.slice(BASE.length + 1)] ?? '');
    win.createKws = jest.fn(() => {
      const spotter = engine({ createStream: () => engine({ acceptWaveform: jest.fn() }), isReady: () => false });
      spotters.push(spotter);
      return spotter;
    });
  });

  it('loads the new keywords on a second init and frees the first engine', async () => {
    const kws = new (KwsMixin(class {}))();
    expect(await kws.initKws(config)).toEqual({ success: true });
    expect(await kws.initKws({ ...config, keywordsFile: 'other.txt' })).toEqual({ success: true });
    expect(new TextDecoder().decode(files.get('/kws/keywords.txt'))).toBe('YOU\n');
    expect(spotters[0]!.free).toHaveBeenCalledTimes(1);
    expect(spotters[1]!.free).not.toHaveBeenCalled();
  });

  it('refuses a keyword that is not in the tokens file and keeps the engine', async () => {
    const kws = new (KwsMixin(class {}))();
    await kws.initKws(config);
    served['keywords.txt'] = 'HELLO\n';
    expect((await kws.initKws(config)).error).toContain("has 'HELLO'");
    expect(spotters).toHaveLength(1);
    expect(spotters[0]!.free).not.toHaveBeenCalled();
  });

  it('refuses another rate until the stream is reset', async () => {
    const kws = new (KwsMixin(class {}))();
    await kws.initKws(config);
    const accept = (sampleRate: number) => kws.acceptKwsWaveform({ sampleRate, samples: [0] });
    expect((await accept(16000)).success).toBe(true);
    expect((await accept(48000)).success).toBe(true);
    expect(await accept(16000)).toMatchObject({
      success: false, error: 'The sample rate changed from 48000 to 16000 Hz. Reset the stream first.',
    });
    expect((await accept(48000)).success).toBe(true);
    await kws.resetKwsStream();
    expect((await accept(44100)).success).toBe(true);
  });
});

describe('web VAD', () => {
  it('refuses window sizes and rates that the model does not take', async () => {
    const vad = new (VadMixin(class {}))();
    expect((await vad.initVad({ modelDir: '/vad', windowSize: 256 })).error).toBe(
      'windowSize must be 512, 1024 or 1536, not 256'
    );
    const acceptWaveform = jest.fn();
    vad.vad = engine({ acceptWaveform }) as any;
    expect((await vad.acceptVadWaveform({ sampleRate: 48000, samples: [0] })).error).toBe(
      'VAD needs 16000 Hz audio, not 48000 Hz'
    );
    expect(acceptWaveform).not.toHaveBeenCalled();
  });

  it('returns start and duration in samples', async () => {
    const queue = [{ start: 16000, n: 8000, samples: new Float32Array(1) }];
    const vad = new (VadMixin(class {}))();
    vad.vad = engine({
      acceptWaveform: jest.fn(), detected: () => false,
      isEmpty: () => queue.length === 0, front: () => queue[0], pop: () => queue.shift(),
    }) as any;
    const { segments } = await vad.acceptVadWaveform({ sampleRate: 16000, samples: [0] });
    expect(segments).toMatchObject([{ start: 16000, duration: 8000, startTime: 1, endTime: 1.5 }]);
  });
});

describe('web speaker ID', () => {
  function speakerId(isReady = true) {
    const id = new (SpeakerIdMixin(class {}))();
    const extractor = engine({
      dim: () => 3, createStream: jest.fn(() => 7), destroyStream: jest.fn(), acceptWaveform: jest.fn(),
      inputFinished: jest.fn(), isReady: () => isReady, computeEmbedding: () => new Float32Array(3),
    });
    const manager = engine({ add: jest.fn(() => true), search: jest.fn(() => 'Ann'), verify: jest.fn(() => true) });
    id.speakerExtractor = extractor as any;
    id.speakerManager = manager as any;
    return { id, extractor: extractor as any, manager: manager as any };
  }

  it('refuses an embedding with another number of values', async () => {
    const { id, manager } = speakerId();
    const error = 'The embedding has 2 values, but the model needs 3';
    const input = { name: 'Ann', embedding: [1, 2], threshold: 0.5 };
    expect(await id.registerSpeaker(input)).toEqual({ success: false, error });
    expect(await id.identifySpeaker(input)).toMatchObject({ success: false, error });
    expect(await id.verifySpeaker(input)).toMatchObject({ success: false, error });
    for (const name of ['add', 'search', 'verify']) expect(manager[name]).not.toHaveBeenCalled();
    expect((await id.registerSpeaker({ ...input, embedding: [1, 2, 3] })).success).toBe(true);
  });

  it('counts the samples of each call and keeps the stream when the audio is too short', async () => {
    const { id, extractor } = speakerId(false);
    const samples = [0, 0];
    await id.processSpeakerIdSamples({ sampleRate: 16000, samples });
    expect(await id.processSpeakerIdSamples({ sampleRate: 16000, samples })).toEqual({ success: true, samplesProcessed: 2 });
    expect((await id.computeSpeakerEmbedding()).error).toBe('Not enough audio for embedding');
    expect(extractor.inputFinished).not.toHaveBeenCalled();
    expect((await id.processSpeakerIdSamples({ sampleRate: 16000, samples })).success).toBe(true);
    expect(extractor.createStream).toHaveBeenCalledTimes(1);
  });

  it('refuses another rate, keeps the stream, and takes the rate after a computed embedding', async () => {
    const { id, extractor } = speakerId();
    const accept = (sampleRate: number) => id.processSpeakerIdSamples({ sampleRate, samples: [0] });
    await accept(48000);
    expect((await accept(44100)).error).toContain('from 48000 to 44100 Hz');
    expect(extractor.destroyStream).not.toHaveBeenCalled();
    await id.computeSpeakerEmbedding();
    expect((await accept(44100)).success).toBe(true);
  });
});
