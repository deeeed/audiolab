import {
  loadCombinedWasm,
  detectWasmBasePath,
  toAbsoluteUrl,
} from '../wasmLoader';
import { fetchAndDecodeAudio, resampleAudio } from '../audioUtils';
import type { OfflineSpeakerDiarizationInstance } from '../wasmTypes';
import type {
  DiarizationFileInput,
  DiarizationFileWindowInput,
} from '../../types/api';
import {
  type Constructor,
  withDownloadProgress,
  freeModelFiles,
  checkModelFiles,
  modelFilesError,
} from './mixinUtils';
import {
  WasmWorkerManager,
  WorkerCancelledError,
  WorkerSlot,
  warnWorkerFallback,
} from '../workers/WasmWorkerManager';
import {
  resolveClustering,
  type ClusteringConfig,
} from '../../utils/clustering';

export function DiarizationMixin<TBase extends Constructor>(Base: TBase) {
  return class extends Base {
    public diarization: OfflineSpeakerDiarizationInstance | null = null;
    public diarizationWorkers = new WorkerSlot();
    public diarizationSampleRate = 16000;
    public diarizationClustering: ClusteringConfig = {};
    public diarizationHasLengthRule = false;

    async initDiarization(config: any): Promise<{
      success: boolean;
      sampleRate: number;
      error?: string;
    }> {
      const workers = this.diarizationWorkers;
      const checkCurrent = workers.beginInit('Diarization');
      try {
        const debug = config?.debug ? 1 : 0;
        const modelDir =
          config?.modelDir || config?.segmentationModelDir || '/wasm/speakers';
        const fetchBase = config?.modelBaseUrl || modelDir;
        const clustering = {
          numClusters: config?.numClusters,
          threshold: config?.threshold,
        };
        const segmentationFile = `${fetchBase}/segmentation.onnx`;
        const embeddingFile = /^https?:/.test(config?.embeddingModelFile ?? '')
          ? config.embeddingModelFile
          : `${fetchBase}/embedding.onnx`;
        const engineConfig = {
          minDurationOn: config?.minDurationOn,
          minDurationOff: config?.minDurationOff,
          numThreads: 1, // sherpa-worker.js uses more if it can
          debug,
        };

        // Try worker path first for non-blocking inference
        if (WasmWorkerManager.shouldUse()) {
          try {
            const result = await workers.load(
              'diarization',
              detectWasmBasePath(),
              {
                ...engineConfig,
                modelDir,
                segmentationFile: toAbsoluteUrl(segmentationFile),
                embeddingFile: toAbsoluteUrl(embeddingFile),
              },
              config?.onProgress
            );
            checkCurrent();
            workers.useLoaded();
            this.diarizationClustering = clustering;
            this.diarizationSampleRate = result.sampleRate;
            this.diarizationHasLengthRule = result.hasLengthRule;
            console.log(
              `[Diarization] Worker initialized: sampleRate=${result.sampleRate}`
            );
            return { success: true, sampleRate: result.sampleRate };
          } catch (e) {
            warnWorkerFallback('Diarization', e);
          }
        }

        await loadCombinedWasm();

        if (!window.SherpaOnnx.SpeakerDiarization) {
          return {
            success: false,
            sampleRate: 0,
            error: 'SpeakerDiarization module not loaded',
          };
        }

        console.log('[Diarization] Loading models...');

        const loadedModel = await withDownloadProgress(config?.onProgress, () =>
          window.SherpaOnnx.SpeakerDiarization!.loadModel({
            segmentation: segmentationFile,
            embedding: embeddingFile,
            modelDir,
            debug,
          })
        ).catch(modelFilesError('diarization', [segmentationFile, embeddingFile]));

        checkModelFiles('diarization', loadedModel.modelDir, {
          [loadedModel.segmentationPath]: segmentationFile,
          [loadedModel.embeddingPath]: embeddingFile,
        });
        try {
          checkCurrent();
          this.diarization?.free();
          this.diarization = null;
          this.diarization =
            window.SherpaOnnx.SpeakerDiarization.createDiarization(
              loadedModel,
              engineConfig
            );
        } finally {
          freeModelFiles(loadedModel.modelDir);
        }
        workers.useMainThread();
        this.diarizationClustering = clustering;
        this.diarizationSampleRate = this.diarization.sampleRate;
        this.diarizationHasLengthRule = loadedModel.hasLengthRule;

        console.log(
          `[Diarization] Initialized: sampleRate=${this.diarization.sampleRate}`
        );

        return {
          success: true,
          sampleRate: this.diarization.sampleRate,
        };
      } catch (error) {
        console.error('[Diarization] initDiarization failed:', error);
        return {
          success: false,
          sampleRate: 0,
          error: (error as Error).message,
        };
      }
    }

    /** `sampleRate` is the engine's. */
    async _runDiarization(
      samples: Float32Array,
      sampleRate: number,
      { numClusters, threshold, signal, onProgress }: DiarizationFileInput
    ): Promise<Array<{ start: number; end: number; speaker: number }>> {
      if (sampleRate !== this.diarizationSampleRate) {
        throw new Error('Diarization was initialized again during this call');
      }
      const clustering = resolveClustering(
        this.diarizationClustering,
        { numClusters, threshold },
        {
          minutes: samples.length / sampleRate / 60,
          hasLengthRule: this.diarizationHasLengthRule,
        }
      );
      const worker = this.diarizationWorkers.current;
      if (worker) {
        const result = await worker.process(
          { samples, clustering },
          { transfer: [samples.buffer], signal, onProgress }
        );
        return result.segments;
      }
      // On the main thread this blocks the page and cannot be cancelled.
      if (signal?.aborted) throw new WorkerCancelledError('diarization');
      this.diarization!.setConfig({ clustering });
      return this.diarization!.process(samples, onProgress);
    }

    async processDiarizationFile(input: DiarizationFileInput): Promise<{
      success: boolean;
      segments: Array<{ start: number; end: number; speaker: number }>;
      numSpeakers: number;
      durationMs: number;
      error?: string;
    }> {
      if (!this.diarization && !this.diarizationWorkers.current) {
        return {
          success: false,
          segments: [],
          numSpeakers: 0,
          durationMs: 0,
          error: 'Diarization not initialized',
        };
      }
      try {
        const startMs = performance.now();

        // On web, filePath is a URL — fetch and decode
        const decoded = await fetchAndDecodeAudio(input.filePath, input.signal);
        const sampleRate = this.diarizationSampleRate;
        const samples = await resampleAudio(
          decoded.samples,
          decoded.sampleRate,
          sampleRate
        );

        const segments = await this._runDiarization(samples, sampleRate, input);
        const durationMs = performance.now() - startMs;

        // Count unique speakers
        const speakerSet = new Set(segments.map((s) => s.speaker));

        return {
          success: true,
          segments,
          numSpeakers: speakerSet.size,
          durationMs,
        };
      } catch (error) {
        if (!input.signal?.aborted) {
          console.error('[Diarization] processDiarizationFile failed:', error);
        }
        return {
          success: false,
          segments: [],
          numSpeakers: 0,
          durationMs: 0,
          error: (error as Error).message,
        };
      }
    }

    async processDiarizationFileWindow(
      input: DiarizationFileWindowInput
    ): Promise<{
      success: boolean;
      segments: Array<{ start: number; end: number; speaker: number }>;
      numSpeakers: number;
      durationMs: number;
      startTimeMs?: number;
      windowDurationMs?: number;
      sampleRate?: number;
      samples?: number;
      error?: string;
    }> {
      if (!this.diarization && !this.diarizationWorkers.current) {
        return {
          success: false,
          segments: [],
          numSpeakers: 0,
          durationMs: 0,
          error: 'Diarization not initialized',
        };
      }
      try {
        const startedAt = performance.now();
        const { filePath, startTimeMs, durationMs } = input;
        const decoded = await fetchAndDecodeAudio(filePath, input.signal);
        const sampleRate = this.diarizationSampleRate;
        const startSample = Math.max(
          0,
          Math.floor((startTimeMs / 1000) * decoded.sampleRate)
        );
        const sampleCount = Math.max(
          0,
          Math.floor((durationMs / 1000) * decoded.sampleRate)
        );
        const samples = await resampleAudio(
          decoded.samples.slice(startSample, startSample + sampleCount),
          decoded.sampleRate,
          sampleRate
        );
        const offsetSeconds = startTimeMs / 1000;

        const sampleTotal = samples.length;
        const segments = await this._runDiarization(samples, sampleRate, input);

        const offsetSegments = segments.map((segment) => ({
          ...segment,
          start: segment.start + offsetSeconds,
          end: segment.end + offsetSeconds,
        }));
        const speakerSet = new Set(offsetSegments.map((s) => s.speaker));

        return {
          success: true,
          segments: offsetSegments,
          numSpeakers: speakerSet.size,
          durationMs: performance.now() - startedAt,
          startTimeMs,
          windowDurationMs: durationMs,
          sampleRate,
          samples: sampleTotal,
        };
      } catch (error) {
        if (!input.signal?.aborted) {
          console.error('[Diarization] processDiarizationFileWindow failed:', error);
        }
        return {
          success: false,
          segments: [],
          numSpeakers: 0,
          durationMs: 0,
          error: (error as Error).message,
        };
      }
    }

    async releaseDiarization(): Promise<{ released: boolean }> {
      this.diarizationWorkers.release();
      if (this.diarization) {
        try {
          this.diarization.free();
        } catch (_) {
          console.error('[Diarization] releaseDiarization failed:', _);
        }
        this.diarization = null;
      }
      return { released: true };
    }
  };
}
