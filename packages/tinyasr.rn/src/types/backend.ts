import type {
  TinyAsrAudioSource,
  TinyAsrContext,
  TinyAsrEngineInfo,
  TinyAsrLanguageDetectorConfig,
  TinyAsrModelConfig,
  TinyAsrPcm,
} from './interfaces';

/** A word as the engine reports it, in seconds. */
export interface RawWord {
  text: string;
  start: number;
  end: number;
  join?: boolean;
}

export type RawEvent =
  | { type: 'commit' | 'replace'; words: RawWord[] }
  | { type: 'partial'; open: RawWord[]; tail: RawWord[] }
  | { type: 'eou'; at: number; p: number };

export interface RawModel {
  modelId: string;
  languages: string[];
  chunkMs: number;
  threads: number;
  unpackMs: number;
  loadMs: number;
}

export interface RawEvents {
  events: RawEvent[];
  processingMs: number;
}

export interface RawTranscription {
  language: string;
  pieces: RawWord[][];
  audioMs: number;
  processingMs: number;
}

export interface RawDetector {
  detectorId: string;
  languages: string[];
  loadMs: number;
}

export interface RawDetection {
  language: string | null;
  probability: number;
  speechMs: number;
  processingMs: number;
}

export interface RawProgress {
  positionMs: number;
  durationMs: number;
  words: RawWord[];
}

export interface RecognitionRequest {
  modelId: string;
  language: string;
  beam: number;
  context: TinyAsrContext;
}

export interface TranscriptionRequest extends RecognitionRequest {
  jobId: string;
  onProgress?: (progress: RawProgress) => void;
}

/** What a platform implements. TinyAsrService builds the public API on it. */
export interface TinyAsrBackend {
  getEngineInfo(): Promise<TinyAsrEngineInfo>;
  loadModel(config: TinyAsrModelConfig): Promise<RawModel>;
  unloadModel(modelId: string): Promise<boolean>;
  createSession(
    request: RecognitionRequest & { lowCpu: boolean }
  ): Promise<{ sessionId: string; language: string }>;
  feedSession(sessionId: string, pcm: TinyAsrPcm): Promise<RawEvents>;
  finishSession(sessionId: string): Promise<RawEvents>;
  releaseSession(sessionId: string): Promise<boolean>;
  transcribeFile(
    source: TinyAsrAudioSource,
    request: TranscriptionRequest
  ): Promise<RawTranscription>;
  transcribeSamples(
    pcm: TinyAsrPcm,
    request: TranscriptionRequest
  ): Promise<RawTranscription>;
  cancelTranscription(jobId: string): Promise<boolean>;
  loadLanguageDetector(
    config: TinyAsrLanguageDetectorConfig
  ): Promise<RawDetector>;
  unloadLanguageDetector(detectorId: string): Promise<boolean>;
  detectLanguage(
    detectorId: string,
    pcm: TinyAsrPcm,
    candidates: string
  ): Promise<RawDetection>;
  detectLanguageInFile(
    detectorId: string,
    source: TinyAsrAudioSource,
    candidates: string
  ): Promise<RawDetection>;
}
