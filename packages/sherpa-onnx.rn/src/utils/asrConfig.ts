import type { AsrModelConfig } from '../types/interfaces';

const TRANSDUCER_TYPES: ReadonlySet<string> = new Set([
  'transducer',
  'nemo_transducer',
  'zipformer',
  'zipformer2',
]);

const WHISPER_LANGUAGES: ReadonlySet<string> = new Set(
  (
    'en zh de es ru ko fr ja pt tr pl ca nl ar sv it id hi fi vi he uk el ms cs ro da hu ta no th ur hr bg lt ' +
    'la mi ml cy sk te fa lv bn sr az sl kn et mk br eu is hy ne mn bs kk sq sw gl mr pa si km sn yo so af oc ' +
    'ka be tg sd gu am yi lo uz fo ht ps tk nn mt sa lb my bo tl mg as tt haw ln ha ba jw su yue'
  ).split(' ')
);

const COHERE_LANGUAGES: ReadonlySet<string> = new Set(
  'ar de el en es fr it ja ko nl pl pt vi zh'.split(' ')
);

/**
 * Turns the public config into values the engine takes, and throws on the ones
 * it does not: the engine ends the app on an unknown decoding method or Whisper
 * language, and returns no text for an unknown Cohere language.
 */
export function toEngineAsrConfig(config: AsrModelConfig): AsrModelConfig {
  const { modelType } = config;
  let decodingMethod: string | undefined =
    config.decodingMethod || undefined;
  if (decodingMethod && decodingMethod !== 'greedy_search') {
    if (
      decodingMethod !== 'beam_search' &&
      decodingMethod !== 'modified_beam_search'
    ) {
      throw new Error(`Unknown decodingMethod: ${decodingMethod}`);
    }
    if (!TRANSDUCER_TYPES.has(modelType ?? 'transducer')) {
      throw new Error(
        `${modelType} models only support decodingMethod 'greedy_search'`
      );
    }
    // The engine's own name for it.
    decodingMethod = 'modified_beam_search';
  }

  let { language } = config;
  if (modelType === 'whisper' || modelType === 'cohere_transcribe') {
    // 'en-US' and 'EN' both mean 'en'.
    language = language?.trim().toLowerCase().split(/[-_]/)[0];
    const isWhisper = modelType === 'whisper';
    if (!language && !isWhisper) {
      throw new Error('cohere_transcribe models need a language');
    }
    if (
      language &&
      !(isWhisper ? WHISPER_LANGUAGES : COHERE_LANGUAGES).has(language)
    ) {
      throw new Error(
        `${modelType} does not support the language '${config.language}'${isWhisper ? '. Leave it empty to detect it.' : ''}`
      );
    }
  }

  return {
    ...config,
    decodingMethod: decodingMethod as AsrModelConfig['decodingMethod'],
    language,
  };
}
