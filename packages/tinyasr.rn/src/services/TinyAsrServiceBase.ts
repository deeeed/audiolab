import type {
  RawDetection,
  RawEvents,
  RawModel,
  RawTranscription,
  RawWord,
  RecognitionRequest,
  TinyAsrBackend,
} from '../types/backend';
import type {
  TinyAsrEngineInfo,
  TinyAsrEvent,
  TinyAsrLanguageDetection,
  TinyAsrLanguageDetector,
  TinyAsrLanguageDetectorConfig,
  TinyAsrLiveTranscript,
  TinyAsrModel,
  TinyAsrModelConfig,
  TinyAsrPartialEvent,
  TinyAsrPcm,
  TinyAsrRecognitionOptions,
  TinyAsrSegment,
  TinyAsrSession,
  TinyAsrSessionOptions,
  TinyAsrTranscribeOptions,
  TinyAsrTranscription,
} from '../types/interfaces';
import { TinyAsrError, toTinyAsrError } from '../utils/errors';
import { decodeBase64, TINYASR_SAMPLE_RATE } from '../utils/pcm';
import {
  joinSegments,
  toEvent,
  toParagraphs,
  toWords,
} from '../utils/transcript';

/** Rejects with a TinyAsrError, also for errors thrown before the backend is reached. */
async function call<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    throw toTinyAsrError(error);
  }
}

function sampleCount(pcm: TinyAsrPcm): number {
  if (!('base64' in pcm)) return pcm.length;
  return decodeBase64Length(pcm.base64) / (pcm.format === 'pcm_s16le' ? 2 : 4);
}

function decodeBase64Length(base64: string): number {
  // Line breaks are rare; count exactly only when there are any.
  if (/\s/.test(base64)) return decodeBase64(base64).length;
  const padding = base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0;
  return (base64.length / 4) * 3 - padding;
}

function toRequest(
  modelId: string,
  language: string,
  options: TinyAsrRecognitionOptions
): RecognitionRequest {
  const beam = options.beam ?? 4;
  if (!Number.isInteger(beam) || beam < 1) {
    throw new TinyAsrError(
      'INVALID_ARGUMENT',
      'beam must be a positive integer.'
    );
  }
  return { modelId, language, beam, context: options.context ?? {} };
}

function toTranscription(
  language: string,
  raw: readonly RawWord[],
  audioMs: number,
  processingMs: number
): TinyAsrTranscription {
  return {
    language,
    ...toParagraphs(raw),
    words: toWords(raw),
    audioMs,
    processingMs,
    realTimeFactor: audioMs > 0 ? processingMs / audioMs : 0,
  };
}

class Session implements TinyAsrSession {
  private readonly listeners = new Set<(event: TinyAsrEvent) => void>();
  private committed: TinyAsrSegment[] = [];
  private committedRaw: RawWord[] = [];
  private partial: TinyAsrPartialEvent | null = null;
  private samples = 0;
  private processingMs = 0;

  constructor(
    private readonly backend: TinyAsrBackend,
    readonly id: string,
    readonly language: string
  ) {}

  feedPcm(pcm: TinyAsrPcm): Promise<TinyAsrEvent[]> {
    return call(async () => {
      const result = await this.backend.feedSession(this.id, pcm);
      this.samples += sampleCount(pcm);
      return this.apply(result);
    });
  }

  addListener(listener: (event: TinyAsrEvent) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  getTranscript(): TinyAsrLiveTranscript {
    const pending = this.partial?.words ?? [];
    return {
      committed: [...this.committed],
      partial: this.partial,
      text: joinSegments([
        ...this.committed,
        { text: '', words: pending, startMs: 0, endMs: 0 },
      ]),
    };
  }

  finish(): Promise<TinyAsrTranscription> {
    return call(async () => {
      try {
        this.apply(await this.backend.finishSession(this.id));
      } finally {
        // Also when a listener throws.
        await this.release();
      }
      return toTranscription(
        this.language,
        this.committedRaw,
        (this.samples / TINYASR_SAMPLE_RATE) * 1000,
        this.processingMs
      );
    });
  }

  release(): Promise<void> {
    return call(async () => {
      this.listeners.clear();
      await this.backend.releaseSession(this.id);
    });
  }

  private apply(result: RawEvents): TinyAsrEvent[] {
    this.processingMs += result.processingMs;
    const events: TinyAsrEvent[] = [];
    for (const raw of result.events) {
      const event = toEvent(raw);
      if (event === null) continue;
      if (raw.type === 'commit') this.committedRaw.push(...raw.words);
      if (raw.type === 'replace') this.committedRaw = [...raw.words];
      if (event.type === 'commit') {
        this.committed.push(event.segment);
        // The next partial, if any, follows in the same batch.
        this.partial = null;
      }
      if (event.type === 'replace') {
        this.committed = event.paragraphs;
        this.partial = null;
      }
      if (event.type === 'partial') {
        this.partial = event.words.length > 0 ? event : null;
      }
      events.push(event);
    }
    for (const event of events) {
      for (const listener of [...this.listeners]) listener(event);
    }
    return events;
  }
}

// Shared by all services, because on iOS and Android they share one engine.
let nextJob = 1;

/** The API that iOS, Android and web share. Each platform passes its backend. */
export class TinyAsrServiceBase {
  constructor(private readonly backend: TinyAsrBackend) {}

  getEngineInfo(): Promise<TinyAsrEngineInfo> {
    return call(() => this.backend.getEngineInfo());
  }

  loadModel(config: TinyAsrModelConfig): Promise<TinyAsrModel> {
    return call(async () =>
      this.createModel(await this.backend.loadModel(config))
    );
  }

  /** Same as `model.unload()`. */
  unloadModel(model: TinyAsrModel | string): Promise<void> {
    return call(async () => {
      await this.backend.unloadModel(
        typeof model === 'string' ? model : model.id
      );
    });
  }

  loadLanguageDetector(
    config: TinyAsrLanguageDetectorConfig
  ): Promise<TinyAsrLanguageDetector> {
    return call(async () => {
      const raw = await this.backend.loadLanguageDetector(config);
      const id = raw.detectorId;
      const detect = (
        work: (codes: string) => Promise<RawDetection>,
        candidates: readonly string[]
      ): Promise<TinyAsrLanguageDetection> =>
        call(() => work(candidates.join(',')));
      return {
        id,
        languages: raw.languages,
        loadMs: raw.loadMs,
        detect: (pcm, candidates = []) =>
          detect(
            (codes) => this.backend.detectLanguage(id, pcm, codes),
            candidates
          ),
        detectFile: (source, candidates = []) =>
          detect(
            (codes) => this.backend.detectLanguageInFile(id, source, codes),
            candidates
          ),
        unload: () => this.unloadLanguageDetector(id),
      };
    });
  }

  /** Same as `detector.unload()`. */
  unloadLanguageDetector(
    detector: TinyAsrLanguageDetector | string
  ): Promise<void> {
    return call(async () => {
      await this.backend.unloadLanguageDetector(
        typeof detector === 'string' ? detector : detector.id
      );
    });
  }

  private createModel(raw: RawModel): TinyAsrModel {
    const { modelId, ...details } = raw;
    return {
      ...details,
      id: modelId,
      createSession: (language, options: TinyAsrSessionOptions = {}) =>
        call(async () => {
          const session = await this.backend.createSession({
            ...toRequest(modelId, language, options),
            lowCpu: options.lowCpu ?? false,
          });
          return new Session(this.backend, session.sessionId, session.language);
        }),
      transcribeFile: (source, options) =>
        this.transcribe(modelId, options, (request) =>
          this.backend.transcribeFile(source, request)
        ),
      transcribeSamples: (pcm, options) =>
        this.transcribe(modelId, options, (request) =>
          this.backend.transcribeSamples(pcm, request)
        ),
      unload: () => this.unloadModel(modelId),
    };
  }

  private transcribe(
    modelId: string,
    options: TinyAsrTranscribeOptions,
    work: (
      request: Parameters<TinyAsrBackend['transcribeFile']>[1]
    ) => Promise<RawTranscription>
  ): Promise<TinyAsrTranscription> {
    return call(async () => {
      const { onProgress, signal } = options;
      if (signal?.aborted) {
        throw new TinyAsrError('CANCELLED', 'The transcription was cancelled.');
      }
      const jobId = `job-${nextJob}`;
      nextJob += 1;
      const running = work({
        ...toRequest(modelId, options.language, options),
        jobId,
        onProgress:
          onProgress &&
          (({ positionMs, durationMs, words }) =>
            onProgress({
              positionMs,
              durationMs,
              progress: durationMs > 0 ? positionMs / durationMs : 1,
              words: toWords(words),
            })),
      });
      const cancel = (): void => {
        this.backend.cancelTranscription(jobId).catch(() => undefined);
      };
      signal?.addEventListener('abort', cancel);
      try {
        const raw = await running;
        return toTranscription(
          raw.language,
          raw.pieces.flat(),
          raw.audioMs,
          raw.processingMs
        );
      } finally {
        signal?.removeEventListener('abort', cancel);
      }
    });
  }
}
