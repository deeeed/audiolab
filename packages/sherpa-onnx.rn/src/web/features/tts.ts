import { loadCombinedWasm } from '../wasmLoader';
import { checkRuleFile } from '../ruleFile';
import { samplesToWav, playAudioSamples, stopAudioPlayback } from '../audioUtils';
import type { OfflineTtsInstance } from '../wasmTypes';
import type {
  TtsGenerateConfig,
  TtsGenerateResult,
  TtsInitResult,
  AnyTtsModelConfig,
  TtsModelConfig,
} from '../../types/interfaces';
import { type Constructor, withDownloadProgress, freeModelFiles } from './mixinUtils';

type RuleKey = 'ruleFstsFile' | 'ruleFarsFile';

/** Downloads the rule files the config names. A damaged one would stop the whole WASM module. */
async function fetchRules(config: TtsModelConfig, key: RuleKey, base: string): Promise<Uint8Array[]> {
  const names = (config[key] ?? '').split(',').map((name) => name.trim()).filter(Boolean);
  const { Cache, fetchWithProgress } = window.SherpaOnnx;
  const files: Uint8Array[] = [];
  for (const name of names) {
    const url = `${base}/${name}`;
    const cached = await Cache?.get(url).catch(() => null);
    let data = cached;
    if (!data) {
      try {
        data = await fetchWithProgress(url);
      } catch (error) {
        throw new Error(`Failed to load TTS model files: ${url} (${(error as Error).message})`);
      }
    }
    try {
      checkRuleFile(data, key === 'ruleFarsFile');
    } catch (error) {
      throw new Error(`${key} '${name}' ${(error as Error).message}`);
    }
    // Only after the check, or a damaged download would come back on every load.
    if (!cached) Cache?.put(url, data).catch(() => {});
    files.push(data);
  }
  return files;
}

/** Writes the rule files for the engine, which splits their paths at commas, so modelDir is not in them. */
function writeRules(files: Uint8Array[], key: RuleKey): string[] {
  return files.map((data, index) => {
    const path = `/${key}-${index}`;
    window.Module.FS.writeFile(path, data);
    return path;
  });
}

/** Sentences per engine run, -1 for all. The engine crashes on a very large number. */
function checkedMaxNumSentences(value: number = 1): number {
  if (value !== -1 && !(Number.isInteger(value) && value >= 1 && value <= 10000)) {
    throw new Error('maxNumSentences must be -1 or a whole number from 1 to 10000');
  }
  return value;
}

/** How much of each pause is kept, in the range the engine accepts. */
function checkedSilenceScale(value: number = 0.2): number {
  if (!(typeof value === 'number' && value >= 0.01 && value <= 10)) {
    throw new Error('silenceScale must be from 0.01 to 10');
  }
  return value;
}

/** The engine reads 0 as "not set" and uses its default, so 0 becomes a value too small to hear. */
const engineNoise = (value?: number) => (value === 0 ? 1e-6 : value);

export function TtsMixin<TBase extends Constructor>(Base: TBase) {
  return class extends Base {
    public tts: OfflineTtsInstance | null = null;
    public ttsSampleRate = 0;
    public ttsNumSpeakers = 0;
    public ttsSilenceScale = 0.2;

    async initTts(config: AnyTtsModelConfig): Promise<TtsInitResult> {
      try {
        // The WASM glue builds an engine config for VITS only; its matcha and
        // kokoro branches are empty, so createOfflineTts would crash on them.
        if (config.ttsModelType && config.ttsModelType !== 'vits') {
          throw new Error(
            `Web TTS supports VITS models only, not ${config.ttsModelType}`
          );
        }

        const maxNumSentences = checkedMaxNumSentences(config.maxNumSentences);
        const silenceScale = checkedSilenceScale(config.silenceScale);

        await loadCombinedWasm();

        const debug = config.debug ? 1 : 0;
        const numThreads = 1; // WASM is single-threaded

        console.log(
          `[TTS] Loading vits model (threads=${numThreads}, debug=${debug})...`
        );
        // Web-only: config.modelDir is set to '/wasm/tts' by ModelManagement
        // (createWebTtsModelState in constants.ts), pointing to model files
        // pre-served by download-web-models.sh. Native TTS uses the TurboModule.
        const modelDir = config.modelDir || '/wasm/tts';
        const fetchBase = config.modelBaseUrl || modelDir;
        const model = `${fetchBase}/model.onnx`;
        const tokens = `${fetchBase}/tokens.txt`;
        // sherpa-onnx v2.0 removed espeak-ng; the lexicon replaces espeak-ng-data.zip.
        const lexicon = config.lexiconFile
          ? `${fetchBase}/${config.lexiconFile}`
          : undefined;

        const { fsts, fars } = await withDownloadProgress(config.onProgress, async () => ({
          fsts: await fetchRules(config, 'ruleFstsFile', fetchBase),
          fars: await fetchRules(config, 'ruleFarsFile', fetchBase),
        }));

        let loadedModel;
        try {
          loadedModel = await withDownloadProgress(config.onProgress, () =>
            window.SherpaOnnx.TTS.loadModel({
              type: 'vits',
              model,
              tokens,
              lexicon,
              modelDir,
              debug,
            })
          );
        } catch (error) {
          // The loader rejects with a generic message when no file loaded.
          const requested = [model, tokens, lexicon].filter(Boolean);
          throw new Error(
            `Failed to load TTS model files: ${requested.join(', ')} (${(error as Error).message})`
          );
        }

        // The WASM loader drops files it fails to fetch and still reports
        // success. Creating the engine without them aborts inside WASM with
        // "memory access out of bounds", so name the missing files instead.
        const missing = [
          !loadedModel.files.model && model,
          !loadedModel.files.tokens && tokens,
          lexicon && !loadedModel.files.lexicon && lexicon,
        ].filter(Boolean);
        if (missing.length > 0) {
          freeModelFiles(loadedModel.modelDir);
          throw new Error(`Failed to load TTS model files: ${missing.join(', ')}`);
        }

        const ruleFsts = writeRules(fsts, 'ruleFstsFile');
        const ruleFars = writeRules(fars, 'ruleFarsFile');
        try {
          this.tts = window.SherpaOnnx.TTS.createOfflineTts(loadedModel, {
            numThreads,
            debug,
            ruleFsts: ruleFsts.join(','),
            ruleFars: ruleFars.join(','),
            maxNumSentences,
            noiseScale: engineNoise(config.noiseScale),
            noiseScaleW: engineNoise(config.noiseScaleW),
            lengthScale: config.lengthScale,
          });
        } finally {
          for (const path of [...ruleFsts, ...ruleFars]) freeModelFiles(path);
        }
        this.ttsSilenceScale = silenceScale;
        this.ttsSampleRate = this.tts.sampleRate;
        this.ttsNumSpeakers = this.tts.numSpeakers;

        console.log(
          `[TTS] Initialized: sampleRate=${this.ttsSampleRate}, numSpeakers=${this.ttsNumSpeakers}`
        );
        freeModelFiles(loadedModel.modelDir);

        return {
          success: true,
          sampleRate: this.ttsSampleRate,
          numSpeakers: this.ttsNumSpeakers,
        };
      } catch (error) {
        console.error('[TTS] initTts failed:', error);
        return {
          success: false,
          sampleRate: 0,
          numSpeakers: 0,
          error: (error as Error).message,
        };
      }
    }

    async generateTts(config: TtsGenerateConfig): Promise<TtsGenerateResult> {
      if (!this.tts) {
        return { success: false, error: 'TTS not initialized' };
      }
      try {
        const audio = this.tts.generate({
          text: config.text,
          sid: config.speakerId,
          speed: config.speakingRate,
          phonemeCodepoints: config.phonemeCodepoints,
          silenceScale: this.ttsSilenceScale,
        });
        const samples = new Float32Array(audio.samples);
        if (samples.length === 0) throw new Error('The engine generated no audio');
        const result: TtsGenerateResult = { success: true };

        if (config.playAudio) {
          await playAudioSamples(samples, audio.sampleRate);
        }
        if (config.fileNamePrefix) {
          const wav = samplesToWav(samples, audio.sampleRate);
          result.filePath = URL.createObjectURL(wav);
        }
        return result;
      } catch (error) {
        console.error('[TTS] generateTts failed:', error);
        return {
          success: false,
          error: error instanceof Error ? error.message : String(error),
        };
      }
    }

    async stopTts(): Promise<{ stopped: boolean; message?: string }> {
      stopAudioPlayback();
      return { stopped: true };
    }

    async releaseTts(): Promise<{ released: boolean }> {
      if (this.tts) {
        try {
          this.tts.free();
        } catch (_) {
          console.error('[TTS] releaseTts failed:', _);
        }
        this.tts = null;
      }
      return { released: true };
    }
  };
}
