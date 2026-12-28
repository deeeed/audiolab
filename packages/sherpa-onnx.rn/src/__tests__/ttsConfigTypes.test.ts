import type {
  AnyTtsModelConfig,
  KittenTtsModelConfig,
  PocketTtsModelConfig,
  TtsModelConfig,
  TtsModelType,
} from '../types/interfaces';
import type { TtsService } from '../services/TtsService';

// Checked by `yarn typecheck`. The first part is code consumers of 3.0.0 can
// have today: if it stops compiling, the change is breaking.
interface AppTtsConfig extends TtsModelConfig {
  label: string;
}

const appConfig: AppTtsConfig = {
  label: 'Piper',
  modelDir: '/models/piper',
  ttsModelType: 'vits',
  modelFile: 'model.onnx',
  tokensFile: 'tokens.txt',
};

function describeModel(type: TtsModelType): string {
  switch (type) {
    case 'vits':
      return 'VITS';
    case 'kokoro':
      return 'Kokoro';
    case 'matcha':
      return 'Matcha';
    default: {
      const unhandled: never = type;
      return unhandled;
    }
  }
}

function readModelFile(config: Parameters<TtsService['initialize']>[0]): string {
  return config.modelFile;
}

const kitten: KittenTtsModelConfig = {
  ttsModelType: 'kitten',
  modelDir: '/models/kitten',
  modelFile: 'model.int8.onnx',
  voicesFile: 'voices.bin',
  tokensFile: 'tokens.txt',
};

const pocket: PocketTtsModelConfig = {
  ttsModelType: 'pocket',
  modelDir: '/models/pocket',
  lmFlowFile: 'lm_flow.int8.onnx',
  lmMainFile: 'lm_main.int8.onnx',
  encoderFile: 'encoder.onnx',
  decoderFile: 'decoder.int8.onnx',
  textConditionerFile: 'text_conditioner.onnx',
  vocabFile: 'vocab.json',
  tokenScoresFile: 'token_scores.json',
};

// @ts-expect-error A Kitten config without its voices is incomplete.
const incomplete: KittenTtsModelConfig = {
  ttsModelType: 'kitten',
  modelDir: '/models/kitten',
  modelFile: 'model.int8.onnx',
  tokensFile: 'tokens.txt',
};

describe('TTS config types', () => {
  it('keeps 3.0.0 consumer code compiling and tells the new configs apart', () => {
    expect(describeModel(appConfig.ttsModelType)).toBe('VITS');
    expect(readModelFile(appConfig)).toBe('model.onnx');
    const all: AnyTtsModelConfig[] = [appConfig, kitten, pocket, incomplete];
    expect(all.map((config) => config.ttsModelType)).toEqual([
      'vits',
      'kitten',
      'pocket',
      'kitten',
    ]);
  });
});
