import { playAudioSamples } from '../web/audioUtils';
import { TtsMixin } from '../web/features/tts';
import type { AnyTtsModelConfig, TtsModelConfig } from '../types/interfaces';

jest.mock('../web/wasmLoader', () => ({
  loadCombinedWasm: jest.fn().mockResolvedValue(undefined),
}));
jest.mock('../web/audioUtils', () => ({
  samplesToWav: jest.fn(),
  playAudioSamples: jest.fn(),
  stopAudioPlayback: jest.fn(),
}));

const BASE = 'https://models.example/tts';

// MEMFS stand-in with the real removePath semantics: a directory goes with
// everything in it.
function memfs(files: Record<string, string>) {
  const entries = new Set(['/m', ...Object.values(files)]);
  const removePath = jest.fn((path: string) => {
    for (const entry of [...entries]) {
      if (entry === path || entry.startsWith(`${path}/`)) entries.delete(entry);
    }
    return true;
  });
  return { entries, removePath };
}

function installSherpa(files: Record<string, string>, loadError?: Error) {
  const engine = {
    sampleRate: 22050,
    numSpeakers: 1,
    generate: () => ({ samples: [0], sampleRate: 22050 }),
  };
  const TTS = {
    loadModel: loadError
      ? jest.fn().mockRejectedValue(loadError)
      : jest.fn().mockResolvedValue({ modelDir: '/m', type: 'vits', files }),
    createOfflineTts: jest.fn().mockReturnValue(engine),
  };
  const FileSystem = memfs(files);
  (globalThis as unknown as { window: Record<string, unknown> }).window.SherpaOnnx = { TTS, FileSystem };
  return { TTS, FileSystem };
}

const Tts = TtsMixin(class {});

function config(extra: Partial<TtsModelConfig> = {}): TtsModelConfig {
  return {
    modelDir: '/wasm/tts',
    modelBaseUrl: BASE,
    ttsModelType: 'vits',
    modelFile: 'model.onnx',
    tokensFile: 'tokens.txt',
    ...extra,
  };
}

describe('web initTts', () => {
  it('fails with the lexicon URL instead of creating the engine when the lexicon did not load', async () => {
    // The WASM loader reports success while dropping the 404 lexicon.
    const { TTS, FileSystem } = installSherpa({ model: '/m/model.onnx', tokens: '/m/tokens.txt' });

    const result = await new Tts().initTts(config({ lexiconFile: 'lexicon-en-us.txt' }));

    expect(result.success).toBe(false);
    expect(result.error).toBe(
      `Failed to load TTS model files: ${BASE}/lexicon-en-us.txt`
    );
    expect(TTS.createOfflineTts).not.toHaveBeenCalled();
    // The downloaded model and tokens are gone, then their directory.
    expect([...FileSystem.entries]).toEqual([]);
  });

  it('names every file that did not load when only some loaded', async () => {
    const { TTS, FileSystem } = installSherpa({ tokens: '/m/tokens.txt' });

    const result = await new Tts().initTts(config({ lexiconFile: 'lexicon-en-us.txt' }));

    expect(result).toMatchObject({
      success: false,
      error: `Failed to load TTS model files: ${BASE}/model.onnx, ${BASE}/lexicon-en-us.txt`,
    });
    expect(TTS.createOfflineTts).not.toHaveBeenCalled();
    expect([...FileSystem.entries]).toEqual([]);
  });

  it('names the requested URLs when no file loaded', async () => {
    // TTS.loadModel rejects with this generic message when every fetch fails.
    const { TTS } = installSherpa({}, new Error('Failed to load TTS model files'));

    const result = await new Tts().initTts(config({ lexiconFile: 'lexicon-en-us.txt' }));

    expect(result).toMatchObject({
      success: false,
      error:
        `Failed to load TTS model files: ${BASE}/model.onnx, ${BASE}/tokens.txt, ` +
        `${BASE}/lexicon-en-us.txt (Failed to load TTS model files)`,
    });
    expect(TTS.createOfflineTts).not.toHaveBeenCalled();
  });

  it('creates the engine when every requested file loaded', async () => {
    const { TTS, FileSystem } = installSherpa({
      model: '/m/model.onnx',
      tokens: '/m/tokens.txt',
      lexicon: '/m/lexicon.txt',
    });

    const result = await new Tts().initTts(config({ lexiconFile: 'lexicon-en-us.txt' }));

    expect(TTS.loadModel).toHaveBeenCalledWith(
      expect.objectContaining({ lexicon: `${BASE}/lexicon-en-us.txt` })
    );
    expect(result).toEqual({ success: true, sampleRate: 22050, numSpeakers: 1 });
    // The engine has its own copy of the model, so the files are freed.
    expect([...FileSystem.entries]).toEqual([]);
  });

  it('does not require a lexicon the config does not name', async () => {
    const { TTS } = installSherpa({ model: '/m/model.onnx', tokens: '/m/tokens.txt' });

    const result = await new Tts().initTts(config());

    expect(TTS.loadModel).toHaveBeenCalledWith(
      expect.objectContaining({ lexicon: undefined })
    );
    expect(result.success).toBe(true);
  });

  it.each<AnyTtsModelConfig>([
    config({ ttsModelType: 'kokoro', lexiconFile: 'lexicon-us-en.txt' }),
    {
      ttsModelType: 'kitten',
      modelDir: '/m',
      modelFile: 'model.int8.onnx',
      voicesFile: 'voices.bin',
      tokensFile: 'tokens.txt',
    },
    {
      ttsModelType: 'pocket',
      modelDir: '/m',
      lmFlowFile: 'lm_flow.int8.onnx',
      lmMainFile: 'lm_main.int8.onnx',
      encoderFile: 'encoder.onnx',
      decoderFile: 'decoder.int8.onnx',
      textConditionerFile: 'text_conditioner.onnx',
      vocabFile: 'vocab.json',
      tokenScoresFile: 'token_scores.json',
    },
  ])('rejects $ttsModelType, which the web engine cannot build', async (unsupported) => {
    const { TTS } = installSherpa({});

    const result = await new Tts().initTts(unsupported);

    expect(result).toMatchObject({
      success: false,
      error: `Web TTS supports VITS models only, not ${unsupported.ttsModelType}`,
    });
    expect(TTS.loadModel).not.toHaveBeenCalled();
  });
});

describe('web TTS engine options', () => {
  it('passes the noise and length scales', async () => {
    const { TTS } = installSherpa({ model: '/m/model.onnx', tokens: '/m/tokens.txt' });
    const scales = { noiseScale: 0.3, noiseScaleW: 0.4, lengthScale: 1.5 };
    await new Tts().initTts(config(scales));
    expect(TTS.createOfflineTts).toHaveBeenCalledWith(expect.anything(), expect.objectContaining(scales));
  });

  it('turns the noise off with 0, which the engine reads as not set', async () => {
    const { TTS } = installSherpa({ model: '/m/model.onnx', tokens: '/m/tokens.txt' });
    await new Tts().initTts(config({ noiseScale: 0, noiseScaleW: 0 }));
    const options = jest.mocked(TTS.createOfflineTts).mock.calls[0]![1];
    expect(options.noiseScale).toBe(1e-6);
    expect(options.noiseScaleW).toBe(1e-6);
  });
});

describe('web generateTts', () => {
  const speak = { text: 'Hello', speakerId: 0, speakingRate: 1, playAudio: true };

  it('says why playback was refused', async () => {
    installSherpa({ model: '/m/model.onnx', tokens: '/m/tokens.txt' });
    jest.mocked(playAudioSamples).mockRejectedValueOnce(new Error('play() was blocked'));
    const tts = new Tts();
    await tts.initTts(config());

    expect(await tts.generateTts(speak)).toEqual({ success: false, error: 'play() was blocked' });
  });

  it('fails when the engine generated no audio', async () => {
    const { TTS } = installSherpa({ model: '/m/model.onnx', tokens: '/m/tokens.txt' });
    TTS.createOfflineTts.mockReturnValue({ generate: () => ({ samples: [], sampleRate: 22050 }) });
    const tts = new Tts();
    await tts.initTts(config());

    expect(await tts.generateTts(speak)).toEqual({
      success: false,
      error: 'The engine generated no audio',
    });
  });

  it('says when no model is loaded', async () => {
    expect(await new Tts().generateTts(speak)).toEqual({
      success: false,
      error: 'TTS not initialized',
    });
  });
});
