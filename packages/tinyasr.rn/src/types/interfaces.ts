/** A recognized word. Times count from the start of the audio. */
export interface TinyAsrWord {
  text: string;
  startMs: number;
  endMs: number;
  /** Written without a space before it, as in Chinese or Khmer. */
  joinsPrevious: boolean;
}

/** Consecutive words with their text. */
export interface TinyAsrSegment {
  text: string;
  words: TinyAsrWord[];
  startMs: number;
  endMs: number;
}

/**
 * A model file. Native platforms take a local path or `file://` URI. Web takes a URL or the bytes.
 * Files ending in `.gz` are unpacked: native writes the unpacked file beside the packed one.
 */
export type TinyAsrModelSource = string | ArrayBuffer | Uint8Array;

export interface TinyAsrModelConfig {
  /** The recognizer: `<pack>.tzf` or `<pack>.tzf.gz`. */
  model: TinyAsrModelSource;
  /** `silero_vad.onnx` or `silero_vad.onnx.gz`. */
  vad: TinyAsrModelSource;
  /** `tinypar.tpar` or `tinypar.tpar.gz`. Splits long text into lines and paragraphs. */
  paragraphModel?: TinyAsrModelSource;
  /** Native only. Defaults to the number of fast cores, at most 4. Web runs one thread. */
  threads?: number;
}

export interface TinyAsrLanguageDetectorConfig {
  /** `tinylid.bin` or `tinylid.bin.gz`. */
  model: TinyAsrModelSource;
  /** `silero_vad.onnx` or `silero_vad.onnx.gz`. */
  vad: TinyAsrModelSource;
  /** Native only. Defaults to the number of fast cores, at most 4. */
  threads?: number;
}

/** Text that makes names and rare words more likely in the full-context passes. */
export interface TinyAsrContext {
  /** Highest priority, for example a contact or channel name. */
  title?: string;
  description?: string;
  caption?: string;
  /** Strength of the bias. The engine's default is 1.5. */
  score?: number;
}

export interface TinyAsrRecognitionOptions {
  /** Beam width of the full-context passes. Defaults to 4; 1 is the fastest. */
  beam?: number;
  context?: TinyAsrContext;
}

export interface TinyAsrSessionOptions extends TinyAsrRecognitionOptions {
  /** Fewer re-decodes, for slow devices. */
  lowCpu?: boolean;
}

export type TinyAsrPcmFormat = 'pcm_s16le' | 'pcm_f32le';

/**
 * Mono 16 kHz audio: floats in [-1, 1], 16-bit integers, or base64 PCM as audio-studio delivers it.
 * A plain `number[]` holds floats.
 */
export type TinyAsrPcm =
  | Float32Array
  | Int16Array
  | readonly number[]
  | { base64: string; format: TinyAsrPcmFormat };

/** Words that can still change. Each partial replaces the one before. */
export interface TinyAsrPartialEvent {
  type: 'partial';
  text: string;
  words: TinyAsrWord[];
  /** How many of `words` come from the more accurate re-decode; the rest are the newest. */
  stableWordCount: number;
}

/** Final words, after all earlier ones. */
export interface TinyAsrCommitEvent {
  type: 'commit';
  segment: TinyAsrSegment;
}

/** Sent by `finish()` when a paragraph model is loaded: the whole transcript, with paragraphs. */
export interface TinyAsrReplaceEvent {
  type: 'replace';
  text: string;
  paragraphs: TinyAsrSegment[];
}

/** The speaker paused. */
export interface TinyAsrPauseEvent {
  type: 'pause';
  atMs: number;
  endOfTurnProbability: number;
  /** The speaker has probably finished the sentence. */
  isEndOfTurn: boolean;
}

export type TinyAsrEvent =
  | TinyAsrPartialEvent
  | TinyAsrCommitEvent
  | TinyAsrReplaceEvent
  | TinyAsrPauseEvent;

/** What a session has recognized so far. */
export interface TinyAsrLiveTranscript {
  committed: TinyAsrSegment[];
  partial: TinyAsrPartialEvent | null;
  /** Committed and partial text together. */
  text: string;
}

export interface TinyAsrTranscription {
  language: string;
  /** Punctuated text. Paragraphs are separated by line breaks. */
  text: string;
  paragraphs: TinyAsrSegment[];
  words: TinyAsrWord[];
  audioMs: number;
  /** Time spent in the engine. */
  processingMs: number;
  /** `processingMs / audioMs`: below 1 is faster than real time. */
  realTimeFactor: number;
}

export interface TinyAsrProgress {
  positionMs: number;
  durationMs: number;
  /** 0 to 1. */
  progress: number;
  /** The words decoded since the last report. */
  words: TinyAsrWord[];
}

export interface TinyAsrTranscribeOptions extends TinyAsrRecognitionOptions {
  /** One language code of the model. TinyASR never guesses; see `loadLanguageDetector`. */
  language: string;
  onProgress?: (progress: TinyAsrProgress) => void;
  /** Aborting rejects the transcription with the code `CANCELLED`. */
  signal?: AbortSignal;
}

/**
 * Audio to transcribe. Native platforms take the path of a 16 kHz WAV file. Web takes a URL, bytes
 * or a `Blob` in any format the browser decodes.
 */
export type TinyAsrAudioSource = string | ArrayBuffer | Uint8Array | Blob;

export interface TinyAsrLanguageDetection {
  /** The likeliest candidate, or null when there is no speech. */
  language: string | null;
  /** Probability among the candidates. */
  probability: number;
  /** How much speech Silero VAD found in the first minute of the audio. */
  speechMs: number;
  processingMs: number;
}

export interface TinyAsrEngineInfo {
  /** Version of the TinyASR C API and model format. */
  engineVersion: number;
}

export interface TinyAsrSession {
  readonly id: string;
  readonly language: string;
  /** Feeds audio and resolves with the events it caused. Calls run in order. */
  feedPcm(pcm: TinyAsrPcm): Promise<TinyAsrEvent[]>;
  /** Calls the listener for every event. Returns a function that removes it. */
  addListener(listener: (event: TinyAsrEvent) => void): () => void;
  getTranscript(): TinyAsrLiveTranscript;
  /** Ends the audio, makes every word final and frees the session. */
  finish(): Promise<TinyAsrTranscription>;
  /** Frees the session without finishing it. */
  release(): Promise<void>;
}

export interface TinyAsrModel {
  readonly id: string;
  /** Language codes to pass to `createSession` and the transcribe calls. */
  readonly languages: readonly string[];
  /** Streaming step of the recognizer. */
  readonly chunkMs: number;
  readonly threads: number;
  /** Time to unpack `.gz` files, 0 when they were unpacked before. */
  readonly unpackMs: number;
  readonly loadMs: number;
  createSession(
    language: string,
    options?: TinyAsrSessionOptions
  ): Promise<TinyAsrSession>;
  transcribeFile(
    source: TinyAsrAudioSource,
    options: TinyAsrTranscribeOptions
  ): Promise<TinyAsrTranscription>;
  transcribeSamples(
    pcm: TinyAsrPcm,
    options: TinyAsrTranscribeOptions
  ): Promise<TinyAsrTranscription>;
  /** Frees the model once the sessions and transcriptions that use it end. */
  unload(): Promise<void>;
}

export interface TinyAsrLanguageDetector {
  readonly id: string;
  readonly languages: readonly string[];
  readonly loadMs: number;
  /**
   * Picks the spoken language. `candidates` are the codes you can recognize, usually
   * `model.languages`; without them, every language tinylid knows.
   */
  detect(
    pcm: TinyAsrPcm,
    candidates?: readonly string[]
  ): Promise<TinyAsrLanguageDetection>;
  detectFile(
    source: TinyAsrAudioSource,
    candidates?: readonly string[]
  ): Promise<TinyAsrLanguageDetection>;
  unload(): Promise<void>;
}

export type TinyAsrErrorCode =
  | 'AUDIO_NOT_FOUND'
  | 'AUDIO_READ_FAILED'
  | 'CANCELLED'
  | 'DETECTION_FAILED'
  | 'DETECTOR_RELEASED'
  | 'INVALID_ARGUMENT'
  | 'INVALID_AUDIO'
  | 'INVALID_LANGUAGE'
  | 'MODEL_LOAD_FAILED'
  | 'MODEL_NOT_FOUND'
  | 'MODEL_RELEASED'
  | 'MODEL_UNPACK_FAILED'
  | 'NATIVE_LIBRARY_UNAVAILABLE'
  | 'SESSION_FINISHED'
  | 'SESSION_RELEASED'
  | 'TINYASR_ERROR'
  | 'UNAVAILABLE'
  | 'UNSUPPORTED_AUDIO';
