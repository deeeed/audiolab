import { loadCombinedWasm } from '../wasmLoader';
import { fetchAndDecodeAudio } from '../audioUtils';
import type { SpokenLanguageIdInstance } from '../wasmTypes';
import type { WaveformInput } from '../../types/api';
import {
  type Constructor,
  withDownloadProgress,
  freeModelFiles,
  checkModelFiles,
  modelFilesError,
} from './mixinUtils';

export function LanguageIdMixin<TBase extends Constructor>(Base: TBase) {
  return class extends Base {
    public languageId: SpokenLanguageIdInstance | null = null;

    async initLanguageId(config: any): Promise<{
      success: boolean;
      error?: string;
    }> {
      try {
        await loadCombinedWasm();

        if (!window.SherpaOnnx.LanguageId) {
          return { success: false, error: 'LanguageId module not loaded' };
        }

        const debug = config?.debug ? 1 : 0;
        const numThreads = 1; // WASM is single-threaded

        console.log(
          `[LanguageId] Loading model (threads=${numThreads}, debug=${debug})...`
        );
        // Web-only: config.modelDir is set to '/wasm/language-id' by ModelManagement
        // (createWebLanguageIdModelState in constants.ts), pointing to model files
        // pre-served by download-web-models.sh. Native LanguageId uses the TurboModule.
        const modelDir = config?.modelDir || '/wasm/language-id';
        const fetchBase = config?.modelBaseUrl || modelDir;

        const encoder = `${fetchBase}/tiny-encoder.onnx`;
        const decoder = `${fetchBase}/tiny-decoder.onnx`;

        const loadedModel = await withDownloadProgress(config?.onProgress, () =>
          window.SherpaOnnx.LanguageId!.loadModel({
            encoder,
            decoder,
            modelDir,
            debug,
          })
        ).catch(modelFilesError('language ID', [encoder, decoder]));

        checkModelFiles('language ID', loadedModel.modelDir, {
          [loadedModel.encoderPath]: encoder,
          [loadedModel.decoderPath]: decoder,
        });
        await this.releaseLanguageId();
        this.languageId = window.SherpaOnnx.LanguageId.createLanguageId(
          loadedModel,
          { numThreads, debug }
        );
        freeModelFiles(loadedModel.modelDir);
        console.log('[LanguageId] Initialized successfully');
        return { success: true };
      } catch (error) {
        console.error('[LanguageId] initLanguageId failed:', error);
        return { success: false, error: (error as Error).message };
      }
    }

    async detectLanguage({
      sampleRate,
      samples: rawSamples,
    }: WaveformInput): Promise<{
      success: boolean;
      language: string;
      durationMs: number;
      error?: string;
    }> {
      if (!this.languageId) {
        return {
          success: false,
          language: '',
          durationMs: 0,
          error: 'Language ID not initialized',
        };
      }
      try {
        const startMs = performance.now();
        const samples = new Float32Array(rawSamples);
        const stream = this.languageId.createStream();
        this.languageId.acceptWaveform(stream, sampleRate, samples);
        const lang = this.languageId.compute(stream);
        this.languageId.destroyStream?.(stream);
        const durationMs = performance.now() - startMs;
        return { success: true, language: lang, durationMs };
      } catch (error) {
        return {
          success: false,
          language: '',
          durationMs: 0,
          error: (error as Error).message,
        };
      }
    }

    async detectLanguageFromFile(filePath: string): Promise<{
      success: boolean;
      language: string;
      durationMs: number;
      error?: string;
    }> {
      if (!this.languageId) {
        return {
          success: false,
          language: '',
          durationMs: 0,
          error: 'Language ID not initialized',
        };
      }
      try {
        const startMs = performance.now();
        const { samples, sampleRate } = await fetchAndDecodeAudio(filePath);
        const stream = this.languageId.createStream();
        this.languageId.acceptWaveform(stream, sampleRate, samples);
        const lang = this.languageId.compute(stream);
        this.languageId.destroyStream?.(stream);
        const durationMs = performance.now() - startMs;
        return { success: true, language: lang, durationMs };
      } catch (error) {
        return {
          success: false,
          language: '',
          durationMs: 0,
          error: (error as Error).message,
        };
      }
    }

    async releaseLanguageId(): Promise<{ released: boolean }> {
      if (this.languageId) {
        try {
          this.languageId.free();
        } catch (_) {
          console.error('[LanguageId] releaseLanguageId failed:', _);
        }
        this.languageId = null;
      }
      return { released: true };
    }
  };
}
