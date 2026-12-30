import type { AsrModelConfig } from '../types/interfaces';
import { toEngineAsrConfig } from '../utils/asrConfig';
import { cleanFilePath } from '../utils/fileUtils';
import { buildOfflineAsrPlan } from '../web/features/asr';

const config = (values: Partial<AsrModelConfig>) =>
  ({ modelDir: '/m', modelType: 'transducer', ...values }) as AsrModelConfig;

describe('toEngineAsrConfig', () => {
  it('uses the name the engine has for beam search', () => {
    const { decodingMethod } = toEngineAsrConfig(
      config({ modelType: 'nemo_transducer', decodingMethod: 'beam_search' })
    );
    expect(decodingMethod).toBe('modified_beam_search');
    expect(toEngineAsrConfig(config({})).decodingMethod).toBeUndefined();
    const empty = { decodingMethod: '' } as unknown as Partial<AsrModelConfig>;
    expect(toEngineAsrConfig(config(empty)).decodingMethod).toBeUndefined();
  });

  it('refuses what would end the app', () => {
    for (const values of [
      { modelType: 'nemo_ctc', decodingMethod: 'beam_search' },
      { decodingMethod: 'nope' },
      { modelType: 'whisper', language: 'auto' },
      { modelType: 'cohere_transcribe' },
      { modelType: 'cohere_transcribe', language: 'sv' },
    ]) {
      expect(() =>
        toEngineAsrConfig(config(values as Partial<AsrModelConfig>))
      ).toThrow();
    }
  });

  it('takes locale codes for a language', () => {
    const language = (value?: string) =>
      toEngineAsrConfig(config({ modelType: 'whisper', language: value }))
        .language;
    expect(language('en-US')).toBe('en');
    expect(language('')).toBe('');
    expect(language()).toBeUndefined();
  });
});

describe('cleanFilePath', () => {
  it.each([
    ['/a/b c.wav', '/a/b c.wav'],
    ['/a/100%25.wav', '/a/100%25.wav'],
    ['file:/data/x.wav', '/data/x.wav'],
    ['file:///data/x.wav', '/data/x.wav'],
    ['file://localhost/data/x.wav', '/data/x.wav'],
    ['file://data/x.wav', '/data/x.wav'],
    ['file:///a/My%20Caf%C3%A9.wav', '/a/My Café.wav'],
    ['file:///a/100%.wav', '/a/100%.wav'],
    ['file:///a/%FF%20.wav', '/a/%FF%20.wav'],
    ['https://x/a%20b', 'https://x/a%20b'],
    [undefined, ''],
  ])('%s', (uri, path) => {
    expect(cleanFilePath(uri)).toBe(path);
  });
});

describe('buildOfflineAsrPlan', () => {
  const plan = (modelType: AsrModelConfig['modelType']) =>
    buildOfflineAsrPlan('https://x', '/m', modelType, config({ modelType }), undefined, {
      debug: 0,
      numThreads: 1,
      sampleRate: 16000,
      decodingMethod: 'greedy_search',
      maxActivePaths: 4,
    });

  it('loads the three files of a NeMo transducer', () => {
    expect(plan('nemo_transducer').files.map((file) => file.fsPath)).toEqual([
      '/m/tokens.txt',
      '/m/encoder.onnx',
      '/m/decoder.onnx',
      '/m/joiner.onnx',
    ]);
  });

  // The names that wasm-src/sherpa-onnx-asr.js reads.
  it.each([
    ['nemo_ctc', 'nemoCtc', { model: '/m/model.onnx' }],
    ['zipformer2_ctc', 'zipformerCtc', { model: '/m/model.onnx' }],
    ['wenet_ctc', 'wenetCtc', { model: '/m/model.onnx' }],
    ['telespeech_ctc', 'teleSpeechCtc', '/m/model.onnx'],
  ] as const)('%s', (modelType, field, value) => {
    expect(plan(modelType).recognizerConfig.modelConfig[field]).toEqual(value);
  });
});
