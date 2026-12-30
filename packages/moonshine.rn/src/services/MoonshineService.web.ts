import { Platform } from 'react-native';
import type {
  MoonshineAssetModelConfig,
  MoonshineCancelTranscriptionResult,
  MoonshineCreateIntentRecognizerConfig,
  MoonshineInitializeResult,
  MoonshineLineWordTiming,
  MoonshineLoadConfigBase,
  MoonshineMemoryModelConfig,
  MoonshineModelConfig,
  MoonshinePcmTranscribeOptions,
  MoonshinePlatformStatus,
  MoonshineTranscriptLine,
  MoonshineProcessUtteranceResult,
  MoonshineTranscriptEvent,
  MoonshineTranscriptionResult,
  MoonshineTranscribeParams,
} from '../types/interfaces';
import { MOONSHINE_TRANSCRIPTION_CANCELLED_CODE } from '../types/interfaces';
import { OfflineProgressTracker } from './offlineProgressTracker';
import { runWithAbortSignal } from './transcriptionCancellation';
import {
  normalizeMoonshineWebModelArch,
  resolveMoonshineWebModelBasePath,
  getMoonshineWebRuntimeVersion,
} from '../web/config';
import { MoonshineWebIntentRecognizerModel } from '../web/MoonshineWebIntentRecognizer';
import {
  MoonshineWebModel,
  type MoonshineWebTranscription,
} from '../web/MoonshineWebModel';
import { MoonshineWebSpeakerClusterer } from '../web/MoonshineWebSpeakerClusterer';

/** A loaded model and the transcribers or recognizers that use it. */
type SharedModel<T> = { model: T; users: Set<string> };

type MoonshineListener = (event: MoonshineTranscriptEvent) => void;

const DEFAULT_OFFLINE_CHUNK_DURATION_MS = 200;

type WebPcmTranscribeOptions = MoonshinePcmTranscribeOptions &
  Pick<MoonshineTranscribeParams, 'signal'>;

type WebOfflineTranscriptionJob = {
  cancelEventEmitted: boolean;
  cancelled: boolean;
  signal?: MoonshineTranscribeParams['signal'];
  streamId: string;
  transcriberId: string;
};

type WebTranscriberState = {
  activeStreamHandles: Set<string>;
  activeOfflineJob: WebOfflineTranscriptionJob | null;
  config: MoonshineLoadConfigBase;
  defaultStreamId: string;
  dispose?: () => void;
  id: string;
  model: MoonshineWebModel;
  modelBasePath: string;
  nextStreamId: number;
  speakerClusterer: MoonshineWebSpeakerClusterer | null;
  streams: Map<string, WebStreamState>;
  wordTimestampsFailureReason?: string;
};

type WebStreamState = {
  currentLineId: string | null;
  currentLineText: string;
  isStarted: boolean;
  lastCompletedAtMs: number;
  lastEmittedText: string;
  lastRequestedAtMs: number;
  lastTranscribedDurationMs: number;
  lineCounter: number;
  lookBehindSamples: number[];
  pendingFinalize: boolean;
  pendingRun: boolean;
  processedDurationMs: number;
  /** Settles when the queued inference is done. Null when there is none. */
  running: Promise<void> | null;
  sampleRate: number | null;
  segmentSamples: number[];
  segmentStartedAtMs: number | null;
  silenceDurationMs: number;
  startedEventEmitted: boolean;
  streamId: string;
  transcriberId: string;
};

type WebIntentRecognizerState = {
  id: string;
  intents: Map<string, Float32Array>;
  model: MoonshineWebIntentRecognizerModel;
  threshold: number;
};

function offsetWords(
  words: MoonshineLineWordTiming[] | undefined,
  offsetMs: number
): MoonshineLineWordTiming[] | undefined {
  if (!words?.length) {
    return undefined;
  }

  return words.map((word) => ({
    ...word,
    endTimeMs:
      word.endTimeMs == null ? word.endTimeMs : word.endTimeMs + offsetMs,
    startTimeMs:
      word.startTimeMs == null ? word.startTimeMs : word.startTimeMs + offsetMs,
  }));
}

const DEFAULT_SAMPLE_RATE = 16000;
const DEFAULT_UPDATE_INTERVAL_MS = 250;
// Loudness (RMS), unlike the speech probability in `options.vadThreshold`.
const SPEECH_RMS_THRESHOLD = 0.008;
/** A `vadThreshold` of 0 counts all audio as speech, as on Android and iOS. */
function speechRmsThreshold(options?: { vadThreshold?: number }): number {
  return options?.vadThreshold === 0 ? 0 : SPEECH_RMS_THRESHOLD;
}
const DEFAULT_END_SILENCE_MS = 500;
const DEFAULT_LOOK_BEHIND_SAMPLES = 1600;
const DEFAULT_MAX_SEGMENT_DURATION_MS = 15000;
const DEFAULT_SPEAKER_HINT_MAX_SEGMENT_DURATION_MS = 4000;
const MIN_TRANSCRIBE_SAMPLES = 1600;
const DEFAULT_WEB_WORD_TIMESTAMP_WINDOW_MS = 5000;
// The draft pass transcribes everything so far after every chunk, which gets
// slower with the square of the length. Longer audio goes through in windows.
const MAX_WORD_TIMESTAMP_DRAFT_MS = 30000;

function createStreamState(
  transcriberId: string,
  streamId: string
): WebStreamState {
  return {
    currentLineId: null,
    currentLineText: '',
    isStarted: false,
    lastCompletedAtMs: 0,
    lastEmittedText: '',
    lastRequestedAtMs: 0,
    lastTranscribedDurationMs: 0,
    lineCounter: 0,
    lookBehindSamples: [],
    pendingFinalize: false,
    pendingRun: false,
    processedDurationMs: 0,
    running: null,
    sampleRate: null,
    segmentSamples: [],
    segmentStartedAtMs: null,
    silenceDurationMs: 0,
    startedEventEmitted: false,
    streamId,
    transcriberId,
  };
}

function normalizeTranscriptText(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

function computeRms(samples: number[]): number {
  if (samples.length === 0) return 0;
  let sumSquares = 0;
  for (const sample of samples) {
    sumSquares += sample * sample;
  }
  return Math.sqrt(sumSquares / samples.length);
}

function trimToLastSamples(samples: number[], maxLength: number): number[] {
  if (maxLength <= 0 || samples.length <= maxLength) {
    return samples;
  }
  return samples.slice(samples.length - maxLength);
}

function joinTranscriptionText(parts: string[]): string {
  return parts
    .map((part) => normalizeTranscriptText(part))
    .filter(Boolean)
    .join(' ');
}

function buildOfflineResult(
  transcriberId: string,
  text: string,
  durationMs: number,
  latencyMs?: number,
  words?: MoonshineLineWordTiming[],
  speakerMetadata?: {
    hasSpeakerId?: boolean;
    speakerId?: string;
    speakerIndex?: number;
  }
): MoonshineTranscriptionResult {
  const normalizedText = normalizeTranscriptText(text);
  return {
    text: normalizedText,
    lines: normalizedText
      ? [
          {
            completedAtMs: durationMs,
            durationMs,
            isFinal: true,
            lastTranscriptionLatencyMs: latencyMs,
            lineId: `${transcriberId}:line:1`,
            ...speakerMetadata,
            startedAtMs: 0,
            text: normalizedText,
            words,
          },
        ]
      : [],
  };
}

function resolveOfflineProgressSettings(
  options?: WebPcmTranscribeOptions
): {
  enabled: boolean;
  intervalMs: number;
} {
  if (options?.progress === false || options?.progress == null) {
    return { enabled: false, intervalMs: 0 };
  }

  return {
    enabled: true,
    intervalMs: Math.max(options.progress.intervalMs ?? 0, 0),
  };
}

function createMoonshineCancelledError(transcriberId: string): Error & {
  code: typeof MOONSHINE_TRANSCRIPTION_CANCELLED_CODE;
  transcriberId: string;
} {
  const error = new Error(
    `Moonshine transcription cancelled for transcriber "${transcriberId}"`
  ) as Error & {
    code: typeof MOONSHINE_TRANSCRIPTION_CANCELLED_CODE;
    transcriberId: string;
  };
  error.code = MOONSHINE_TRANSCRIPTION_CANCELLED_CODE;
  error.transcriberId = transcriberId;
  return error;
}

function isPcmTranscriptionInput(
  input: MoonshineTranscribeParams['input']
): input is number[] | Float32Array {
  return Array.isArray(input) || input instanceof Float32Array;
}

function bytesFromModelPart(part: number[]): Uint8Array {
  const bytes = new Uint8Array(part.length);
  for (let index = 0; index < part.length; index += 1) {
    bytes[index] = part[index] ?? 0;
  }
  return bytes;
}

function arrayBufferFromBytes(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength
  ) as ArrayBuffer;
}

function getWebEncoderUrl(config: MoonshineLoadConfigBase): string | undefined {
  return config.webEncoderUrl;
}

function getWebDecoderUrl(config: MoonshineLoadConfigBase): string | undefined {
  return config.webDecoderUrl;
}

function getWebProgressModelBasePath(
  config: MoonshineLoadConfigBase
): string | undefined {
  return config.webProgressModelBasePath;
}

export class MoonshineTranscriber {
  public constructor(
    private readonly service: MoonshineService,
    public readonly transcriberId: string
  ) {}

  public addAudio(
    samples: number[],
    sampleRate: number
  ): Promise<{ success: boolean }> {
    return this.service.addAudioForTranscriber(
      this.transcriberId,
      samples,
      sampleRate
    );
  }

  public addAudioToStream(
    streamId: string,
    samples: number[],
    sampleRate: number
  ): Promise<{ success: boolean }> {
    return this.service.addAudioToStreamForTranscriber(
      this.transcriberId,
      streamId,
      samples,
      sampleRate
    );
  }

  public addListener(listener: MoonshineListener): () => void {
    return this.service.addListener((event) => {
      if (event.transcriberId === this.transcriberId) {
        listener(event);
      }
    });
  }

  public async createStream(): Promise<string> {
    return this.service.createStreamForTranscriber(this.transcriberId);
  }

  public cancel(): Promise<MoonshineCancelTranscriptionResult> {
    return this.service.cancelForTranscriber(this.transcriberId);
  }

  public release(): Promise<{ released: boolean }> {
    return this.service.releaseTranscriber(this.transcriberId);
  }

  public removeStream(_streamId: string): Promise<{ success: boolean }> {
    return this.service.removeStreamForTranscriber(
      this.transcriberId,
      _streamId
    );
  }

  public start(): Promise<{ success: boolean }> {
    return this.service.startTranscriber(this.transcriberId);
  }

  public startStream(streamId: string): Promise<{ success: boolean }> {
    return this.service.startStreamForTranscriber(this.transcriberId, streamId);
  }

  public stop(): Promise<{ success: boolean }> {
    return this.service.stopTranscriber(this.transcriberId);
  }

  public stopStream(streamId: string): Promise<{ success: boolean }> {
    return this.service.stopStreamForTranscriber(this.transcriberId, streamId);
  }

  public transcribe(
    params: MoonshineTranscribeParams
  ): Promise<MoonshineTranscriptionResult> {
    return this.service.transcribeForTranscriber(this.transcriberId, params);
  }
}

export class MoonshineIntentRecognizer {
  public constructor(
    private readonly service: MoonshineService,
    public readonly intentRecognizerId: string
  ) {}

  public clearIntents(): Promise<{ success: boolean }> {
    return this.service.clearIntents(this.intentRecognizerId);
  }

  public getIntentCount(): Promise<number> {
    return this.service.getIntentCount(this.intentRecognizerId);
  }

  public getIntentThreshold(): Promise<number> {
    return this.service.getIntentThreshold(this.intentRecognizerId);
  }

  public processUtterance(
    utterance: string
  ): Promise<MoonshineProcessUtteranceResult> {
    return this.service.processUtterance(this.intentRecognizerId, utterance);
  }

  public registerIntent(triggerPhrase: string): Promise<{ success: boolean }> {
    return this.service.registerIntent(this.intentRecognizerId, triggerPhrase);
  }

  public release(): Promise<{ success: boolean }> {
    return this.service.releaseIntentRecognizer(this.intentRecognizerId);
  }

  public setIntentThreshold(threshold: number): Promise<{ success: boolean }> {
    return this.service.setIntentThreshold(this.intentRecognizerId, threshold);
  }

  public unregisterIntent(
    triggerPhrase: string
  ): Promise<{ success: boolean }> {
    return this.service.unregisterIntent(
      this.intentRecognizerId,
      triggerPhrase
    );
  }
}

export class MoonshineService {
  private defaultTranscriber: MoonshineTranscriber | null = null;
  private readonly intentModels = new Map<
    string,
    SharedModel<MoonshineWebIntentRecognizerModel>
  >();
  private nextIntentRecognizerId = 1;
  private readonly intentRecognizers = new Map<
    string,
    WebIntentRecognizerState
  >();
  private readonly listeners = new Set<MoonshineListener>();
  private readonly models = new Map<string, SharedModel<MoonshineWebModel>>();
  private nextTranscriberId = 1;
  private readonly offlineProgressTracker = new OfflineProgressTracker();
  private readonly transcribers = new Map<string, WebTranscriberState>();

  public async addAudio(
    samples: number[],
    sampleRate: number
  ): Promise<{ success: boolean }> {
    return this.ensureDefaultTranscriber().addAudio(samples, sampleRate);
  }

  public async addAudioForTranscriber(
    transcriberId: string,
    samples: number[],
    sampleRate: number
  ): Promise<{ success: boolean }> {
    const state = this.getTranscriberState(transcriberId);
    return this.addAudioToStreamState(
      state,
      this.getStreamState(state, state.defaultStreamId),
      samples,
      sampleRate
    );
  }

  public async addAudioToStream(
    streamId: string,
    samples: number[],
    sampleRate: number
  ): Promise<{ success: boolean }> {
    return this.ensureDefaultTranscriber().addAudioToStream(
      streamId,
      samples,
      sampleRate
    );
  }

  public async addAudioToStreamForTranscriber(
    transcriberId: string,
    streamId: string,
    samples: number[],
    sampleRate: number
  ): Promise<{ success: boolean }> {
    const state = this.getTranscriberState(transcriberId);
    return this.addAudioToStreamState(
      state,
      this.getStreamState(state, streamId),
      samples,
      sampleRate
    );
  }

  public addListener(listener: MoonshineListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public async clearIntents(
    intentRecognizerId: string
  ): Promise<{ success: boolean }> {
    const state = this.getIntentRecognizerState(intentRecognizerId);
    state.intents.clear();
    return Promise.resolve({ success: true });
  }

  public async createIntentRecognizer(
    config: MoonshineCreateIntentRecognizerConfig
  ): Promise<MoonshineIntentRecognizer> {
    const modelPath = config.modelPath?.trim();
    if (!modelPath) {
      throw new Error('Moonshine intent modelPath is required');
    }

    const modelArch = config.modelArch ?? 'gemma-300m';
    if (!(modelArch === 'gemma-300m' || modelArch === 0)) {
      throw new Error(
        `Unsupported Moonshine web intent modelArch: ${String(modelArch)}`
      );
    }

    const modelVariant = config.modelVariant?.trim() || 'q4';
    const cacheKey = `${modelPath}::${modelVariant}`;
    const intentRecognizerId = `web-intent-${this.nextIntentRecognizerId++}`;
    const model = await this.useModel(
      this.intentModels,
      cacheKey,
      intentRecognizerId,
      () => new MoonshineWebIntentRecognizerModel(modelPath, modelVariant)
    );
    this.intentRecognizers.set(intentRecognizerId, {
      id: intentRecognizerId,
      intents: new Map(),
      model,
      threshold: config.threshold ?? 0.7,
    });
    return new MoonshineIntentRecognizer(this, intentRecognizerId);
  }

  public async createStream(): Promise<string> {
    return this.ensureDefaultTranscriber().createStream();
  }

  public async createStreamForTranscriber(
    transcriberId: string
  ): Promise<string> {
    const state = this.getTranscriberState(transcriberId);
    const streamId = `${transcriberId}:stream:${state.nextStreamId++}`;
    state.streams.set(streamId, createStreamState(transcriberId, streamId));
    state.activeStreamHandles.add(streamId);
    return streamId;
  }

  public async createTranscriberFromAssets(
    config: MoonshineAssetModelConfig
  ): Promise<MoonshineTranscriber> {
    return this.createTranscriberFromResult(
      await this.createWebTranscriber(config, config.assetPath)
    );
  }

  public async createTranscriberFromFiles(
    config: MoonshineModelConfig
  ): Promise<MoonshineTranscriber> {
    return this.createTranscriberFromResult(
      await this.createWebTranscriber(config, config.modelPath)
    );
  }

  public async createTranscriberFromMemory(
    config: MoonshineMemoryModelConfig
  ): Promise<MoonshineTranscriber> {
    return this.createTranscriberFromResult(
      await this.createWebTranscriberFromMemory(config)
    );
  }

  public async errorToString(code: number): Promise<string> {
    return `Moonshine web error ${code}`;
  }

  public async cancel(): Promise<MoonshineCancelTranscriptionResult> {
    return this.ensureDefaultTranscriber().cancel();
  }

  public async cancelForTranscriber(
    transcriberId: string
  ): Promise<MoonshineCancelTranscriptionResult> {
    const state = this.getTranscriberState(transcriberId);
    if (state.activeOfflineJob) {
      state.activeOfflineJob.cancelled = true;
      return { cancelled: true, success: true };
    }
    return { cancelled: false, success: true };
  }

  public async getIntentCount(_intentRecognizerId: string): Promise<number> {
    return this.getIntentRecognizerState(_intentRecognizerId).intents.size;
  }

  public async getIntentThreshold(
    _intentRecognizerId: string
  ): Promise<number> {
    return this.getIntentRecognizerState(_intentRecognizerId).threshold;
  }

  public getPlatformStatus(): MoonshinePlatformStatus {
    return {
      available: true,
      platform: Platform.OS as 'web',
    };
  }

  public async getVersion(): Promise<number> {
    return getMoonshineWebRuntimeVersion();
  }

  public isAvailable(): boolean {
    return true;
  }

  public async initialize(
    config: MoonshineModelConfig
  ): Promise<MoonshineInitializeResult> {
    return this.loadFromFiles(config);
  }

  public async loadFromAssets(
    config: MoonshineAssetModelConfig
  ): Promise<MoonshineInitializeResult> {
    return this.replaceDefaultTranscriberFromResult(
      await this.createWebTranscriber(config, config.assetPath)
    );
  }

  public async loadFromFiles(
    config: MoonshineModelConfig
  ): Promise<MoonshineInitializeResult> {
    return this.replaceDefaultTranscriberFromResult(
      await this.createWebTranscriber(config, config.modelPath)
    );
  }

  public async loadFromMemory(
    config: MoonshineMemoryModelConfig
  ): Promise<MoonshineInitializeResult> {
    return this.replaceDefaultTranscriberFromResult(
      await this.createWebTranscriberFromMemory(config)
    );
  }

  public async release(): Promise<{ released: boolean }> {
    const transcriberId = this.defaultTranscriber?.transcriberId;
    this.defaultTranscriber = null;
    if (!transcriberId) {
      return { released: true };
    }
    return this.releaseTranscriber(transcriberId);
  }

  public async releaseTranscriber(
    transcriberId: string
  ): Promise<{ released: boolean }> {
    const state = this.transcribers.get(transcriberId);
    if (state) {
      for (const stream of state.streams.values()) {
        stream.isStarted = false;
        stream.pendingFinalize = false;
        stream.pendingRun = false;
      }
      state.activeStreamHandles.clear();
      if (state.activeOfflineJob) state.activeOfflineJob.cancelled = true;
      state.dispose?.();
      this.transcribers.delete(transcriberId);
      this.stopUsingModels(this.models, transcriberId);
    }
    if (this.defaultTranscriber?.transcriberId === transcriberId) {
      this.defaultTranscriber = null;
    }
    return { released: true };
  }

  public releaseIntentRecognizer(
    _intentRecognizerId: string
  ): Promise<{ success: boolean }> {
    this.intentRecognizers.delete(_intentRecognizerId);
    this.stopUsingModels(this.intentModels, _intentRecognizerId);
    return Promise.resolve({ success: true });
  }

  public removeAllListeners(): void {
    this.listeners.clear();
  }

  public async removeStream(streamId: string): Promise<{ success: boolean }> {
    return this.ensureDefaultTranscriber().removeStream(streamId);
  }

  public async removeStreamForTranscriber(
    transcriberId: string,
    streamId: string
  ): Promise<{ success: boolean }> {
    const state = this.getTranscriberState(transcriberId);
    if (streamId === state.defaultStreamId) {
      throw new Error('Moonshine web cannot remove the default stream');
    }
    const stream = this.getStreamState(state, streamId);
    stream.isStarted = false;
    stream.pendingFinalize = false;
    stream.pendingRun = false;
    state.streams.delete(streamId);
    state.activeStreamHandles.delete(streamId);
    return Promise.resolve({ success: true });
  }

  public processUtterance(
    _intentRecognizerId: string,
    _utterance: string
  ): Promise<MoonshineProcessUtteranceResult> {
    return this.processUtteranceInternal(_intentRecognizerId, _utterance);
  }

  public registerIntent(
    _intentRecognizerId: string,
    _triggerPhrase: string
  ): Promise<{ success: boolean }> {
    return this.registerIntentInternal(_intentRecognizerId, _triggerPhrase);
  }

  public async setIntentThreshold(
    _intentRecognizerId: string,
    _threshold: number
  ): Promise<{ success: boolean }> {
    const state = this.getIntentRecognizerState(_intentRecognizerId);
    state.threshold = _threshold;
    return Promise.resolve({ success: true });
  }

  public async start(): Promise<{ success: boolean }> {
    return this.ensureDefaultTranscriber().start();
  }

  public async startTranscriber(
    transcriberId: string
  ): Promise<{ success: boolean }> {
    const state = this.getTranscriberState(transcriberId);
    return this.startStreamInternal(
      this.getStreamState(state, state.defaultStreamId)
    );
  }

  public async startStream(streamId: string): Promise<{ success: boolean }> {
    return this.ensureDefaultTranscriber().startStream(streamId);
  }

  public async startStreamForTranscriber(
    transcriberId: string,
    streamId: string
  ): Promise<{ success: boolean }> {
    const state = this.getTranscriberState(transcriberId);
    return this.startStreamInternal(this.getStreamState(state, streamId));
  }

  public async stop(): Promise<{ success: boolean }> {
    return this.ensureDefaultTranscriber().stop();
  }

  public async stopTranscriber(
    transcriberId: string
  ): Promise<{ success: boolean }> {
    const state = this.getTranscriberState(transcriberId);
    return this.stopStreamInternal(state, state.defaultStreamId);
  }

  public async stopStream(streamId: string): Promise<{ success: boolean }> {
    return this.ensureDefaultTranscriber().stopStream(streamId);
  }

  public async stopStreamForTranscriber(
    transcriberId: string,
    streamId: string
  ): Promise<{ success: boolean }> {
    const state = this.getTranscriberState(transcriberId);
    return this.stopStreamInternal(state, streamId);
  }

  public async transcribe(
    params: MoonshineTranscribeParams
  ): Promise<MoonshineTranscriptionResult> {
    return this.ensureDefaultTranscriber().transcribe(params);
  }

  public async transcribeForTranscriber(
    transcriberId: string,
    params: MoonshineTranscribeParams
  ): Promise<MoonshineTranscriptionResult> {
    return runWithAbortSignal({
      cancel: async () => {
        // Another call may own the running job.
        const job = this.transcribers.get(transcriberId)?.activeOfflineJob;
        if (job && job.signal === params.signal) job.cancelled = true;
      },
      onFinally: (outcome) => {
        const completionEvent = this.offlineProgressTracker.finish(
          transcriberId,
          outcome === 'resolved'
        );
        if (completionEvent) {
          this.emit(completionEvent);
        }
      },
      signal: params.signal,
      run: async (): Promise<MoonshineTranscriptionResult> => {
        this.offlineProgressTracker.begin(
          transcriberId,
          params.sampleRate,
          params.input.length,
          params.progress !== false && params.progress != null
        );
        if (!isPcmTranscriptionInput(params.input)) {
          throw new Error('Moonshine transcription input is not supported');
        }

        if (
          !Number.isFinite(params.sampleRate) ||
          (params.sampleRate ?? 0) <= 0
        ) {
          throw new Error(
            'Moonshine transcribe({ input, sampleRate }) requires a positive sampleRate'
          );
        }

        return this.transcribePcmForTranscriber(
          transcriberId,
          params.sampleRate,
          params.input instanceof Float32Array
            ? Array.from(params.input)
            : params.input,
          params
        );
      },
    });
  }

  public async unregisterIntent(
    _intentRecognizerId: string,
    _triggerPhrase: string
  ): Promise<{ success: boolean }> {
    const state = this.getIntentRecognizerState(_intentRecognizerId);
    state.intents.delete(_triggerPhrase);
    return Promise.resolve({ success: true });
  }

  private createTranscriberFromResult(
    result: MoonshineInitializeResult
  ): MoonshineTranscriber {
    if (!result.success || !result.transcriberId) {
      throw new Error(result.error || 'Failed to create Moonshine transcriber');
    }
    return new MoonshineTranscriber(this, result.transcriberId);
  }

  private async transcribePcmForTranscriber(
    transcriberId: string,
    sampleRate: number,
    samples: number[],
    options?: WebPcmTranscribeOptions
  ): Promise<MoonshineTranscriptionResult> {
    const normalizedOptions: WebPcmTranscribeOptions = {
      ...options,
      chunkDurationMs:
        options?.chunkDurationMs ?? DEFAULT_OFFLINE_CHUNK_DURATION_MS,
    };
    const state = this.getTranscriberState(transcriberId);
    if (state.config.options?.wordTimestamps) {
      return this.transcribeWebOfflineWithWordTimestamps(
        transcriberId,
        state,
        sampleRate,
        samples,
        normalizedOptions
      );
    }
    return this.transcribeViaTemporaryStream(
      transcriberId,
      sampleRate,
      samples,
      normalizedOptions
    );
  }

  private async createWebTranscriber(
    config: MoonshineLoadConfigBase,
    candidatePath: string | undefined
  ): Promise<MoonshineInitializeResult> {
    try {
      const stateId = `web-transcriber-${this.nextTranscriberId++}`;
      const { model, modelBasePath } = await this.getOrCreateWebModel(
        stateId,
        config,
        candidatePath
      );
      const defaultStreamId = `${stateId}:default`;
      this.transcribers.set(stateId, {
        activeStreamHandles: new Set([defaultStreamId]),
        activeOfflineJob: null,
        config,
        defaultStreamId,
        id: stateId,
        model,
        modelBasePath,
        nextStreamId: 1,
        speakerClusterer: config.options?.identifySpeakers
          ? new MoonshineWebSpeakerClusterer(
              config.options.speakerIdClusterThreshold
            )
          : null,
        streams: new Map([
          [defaultStreamId, createStreamState(stateId, defaultStreamId)],
        ]),
        wordTimestampsFailureReason: model.getWordTimestampsFailureReason(),
      });
      return {
        success: true,
        transcriberId: stateId,
      };
    } catch (error) {
      return {
        error: error instanceof Error ? error.message : String(error),
        success: false,
      };
    }
  }

  private async useModel<
    T extends { load(): Promise<unknown>; release(): void },
  >(
    models: Map<string, SharedModel<T>>,
    cacheKey: string,
    userId: string,
    create: () => T
  ): Promise<T> {
    let entry = models.get(cacheKey);
    if (!entry) {
      entry = { model: create(), users: new Set() };
      models.set(cacheKey, entry);
    }
    entry.users.add(userId);
    try {
      await entry.model.load();
    } catch (error) {
      this.stopUsingModels(models, userId, cacheKey);
      throw error;
    }
    return entry.model;
  }

  private stopUsingModels<T extends { release(): void }>(
    models: Map<string, SharedModel<T>>,
    userId: string,
    onlyCacheKey?: string
  ): void {
    for (const [cacheKey, { model, users }] of models) {
      if (onlyCacheKey != null && cacheKey !== onlyCacheKey) continue;
      if (users.delete(userId) && users.size === 0) {
        models.delete(cacheKey);
        model.release();
      }
    }
  }

  private async getOrCreateWebModel(
    transcriberId: string,
    config: MoonshineLoadConfigBase,
    candidatePath: string | undefined
  ): Promise<{ model: MoonshineWebModel; modelBasePath: string }> {
    const normalizedArch = normalizeMoonshineWebModelArch(config.modelArch);
    const webEncoderUrl = getWebEncoderUrl(config);
    const webDecoderUrl = getWebDecoderUrl(config);
    const modelBasePath =
      webEncoderUrl && webDecoderUrl
        ? '[web-url-source]'
        : resolveMoonshineWebModelBasePath(candidatePath, normalizedArch);
    const wordTimestampsRequested = config.options?.wordTimestamps === true;
    const cacheKey = `${normalizedArch}::${webEncoderUrl ?? modelBasePath}::${webDecoderUrl ?? modelBasePath}::wordTimestamps=${wordTimestampsRequested ? '1' : '0'}`;

    const model = await this.useModel(
      this.models,
      cacheKey,
      transcriberId,
      () =>
        new MoonshineWebModel(
          normalizedArch,
          webEncoderUrl && webDecoderUrl
            ? {
                decoderUrl: webDecoderUrl,
                encoderUrl: webEncoderUrl,
                kind: 'urls',
              }
            : {
                kind: 'path',
                modelBasePath,
              },
          { wordTimestamps: wordTimestampsRequested }
        )
    );
    return { model, modelBasePath };
  }

  private async createWebTranscriberFromMemory(
    config: MoonshineMemoryModelConfig
  ): Promise<MoonshineInitializeResult> {
    let encoderUrl: string | null = null;
    let decoderUrl: string | null = null;

    try {
      if (config.modelData.length !== 3) {
        throw new Error(
          'Moonshine web modelData must contain exactly 3 binary parts'
        );
      }

      const normalizedArch = normalizeMoonshineWebModelArch(config.modelArch);
      const encoderBytes = bytesFromModelPart(config.modelData[0]);
      const decoderBytes = bytesFromModelPart(config.modelData[1]);

      encoderUrl = URL.createObjectURL(
        new Blob([arrayBufferFromBytes(encoderBytes)], {
          type: 'application/octet-stream',
        })
      );
      decoderUrl = URL.createObjectURL(
        new Blob([arrayBufferFromBytes(decoderBytes)], {
          type: 'application/octet-stream',
        })
      );

      const stateId = `web-transcriber-${this.nextTranscriberId++}`;
      const model = new MoonshineWebModel(
        normalizedArch,
        {
          decoderUrl,
          encoderUrl,
          kind: 'urls',
        },
        { wordTimestamps: config.options?.wordTimestamps === true }
      );
      await model.load();

      // The native in-memory API includes tokenizer bytes as the third part.
      // The current browser backend uses llama-tokenizer-js and does not need
      // that blob, but we still validate the same 3-part contract for parity.
      const defaultStreamId = `${stateId}:default`;
      this.transcribers.set(stateId, {
        activeStreamHandles: new Set([defaultStreamId]),
        activeOfflineJob: null,
        config,
        defaultStreamId,
        dispose: () => {
          if (encoderUrl) URL.revokeObjectURL(encoderUrl);
          if (decoderUrl) URL.revokeObjectURL(decoderUrl);
          model.release();
        },
        id: stateId,
        model,
        modelBasePath: '[memory]',
        nextStreamId: 1,
        speakerClusterer: config.options?.identifySpeakers
          ? new MoonshineWebSpeakerClusterer(
              config.options.speakerIdClusterThreshold
            )
          : null,
        streams: new Map([
          [defaultStreamId, createStreamState(stateId, defaultStreamId)],
        ]),
        wordTimestampsFailureReason: model.getWordTimestampsFailureReason(),
      });
      return {
        success: true,
        transcriberId: stateId,
      };
    } catch (error) {
      if (encoderUrl) URL.revokeObjectURL(encoderUrl);
      if (decoderUrl) URL.revokeObjectURL(decoderUrl);
      return {
        error: error instanceof Error ? error.message : String(error),
        success: false,
      };
    }
  }

  private emit(event: MoonshineTranscriptEvent): void {
    for (const listener of this.listeners) {
      listener(event);
    }
    const syntheticProgress = this.offlineProgressTracker.observe(event);
    if (syntheticProgress) {
      for (const listener of this.listeners) {
        listener(syntheticProgress);
      }
    }
  }

  private getIntentRecognizerState(
    intentRecognizerId: string
  ): WebIntentRecognizerState {
    const state = this.intentRecognizers.get(intentRecognizerId);
    if (!state) {
      throw new Error(
        `Moonshine web intent recognizer "${intentRecognizerId}" does not exist`
      );
    }
    return state;
  }

  private ensureDefaultTranscriber(): MoonshineTranscriber {
    if (!this.defaultTranscriber) {
      throw new Error(
        'Moonshine default transcriber is not initialized. Call loadFromFiles() or loadFromAssets() first.'
      );
    }
    return this.defaultTranscriber;
  }

  private getTranscriberState(transcriberId: string): WebTranscriberState {
    const state = this.transcribers.get(transcriberId);
    if (!state) {
      throw Object.assign(
        new Error(
          `Moonshine web transcriber "${transcriberId}" does not exist`
        ),
        { code: 'MOONSHINE_NOT_INITIALIZED' }
      );
    }
    return state;
  }

  private async processUtteranceInternal(
    intentRecognizerId: string,
    utterance: string
  ): Promise<MoonshineProcessUtteranceResult> {
    const normalizedUtterance = utterance.trim();
    if (!normalizedUtterance) {
      throw new Error('Moonshine utterance is required');
    }

    const state = this.getIntentRecognizerState(intentRecognizerId);
    if (state.intents.size === 0) {
      return { matched: false, success: true };
    }

    const utteranceEmbedding =
      await state.model.getEmbedding(normalizedUtterance);
    let bestTriggerPhrase: string | null = null;
    let bestSimilarity = Number.NEGATIVE_INFINITY;

    for (const [triggerPhrase, intentEmbedding] of state.intents.entries()) {
      const similarity = state.model.similarity(
        utteranceEmbedding,
        intentEmbedding
      );
      if (similarity > bestSimilarity) {
        bestSimilarity = similarity;
        bestTriggerPhrase = triggerPhrase;
      }
    }

    if (bestTriggerPhrase && bestSimilarity >= state.threshold) {
      return {
        match: {
          similarity: bestSimilarity,
          triggerPhrase: bestTriggerPhrase,
          utterance: normalizedUtterance,
        },
        matched: true,
        success: true,
      };
    }

    return { matched: false, success: true };
  }

  private async registerIntentInternal(
    intentRecognizerId: string,
    triggerPhrase: string
  ): Promise<{ success: boolean }> {
    const normalizedTriggerPhrase = triggerPhrase.trim();
    if (!normalizedTriggerPhrase) {
      throw new Error('Moonshine intent triggerPhrase is required');
    }

    const state = this.getIntentRecognizerState(intentRecognizerId);
    const embedding = await state.model.getEmbedding(normalizedTriggerPhrase);
    state.intents.set(triggerPhrase, embedding);
    return { success: true };
  }

  private async replaceDefaultTranscriberFromResult(
    result: MoonshineInitializeResult
  ): Promise<MoonshineInitializeResult> {
    if (!result.success || !result.transcriberId) {
      return result;
    }

    const previousDefaultTranscriberId = this.defaultTranscriber?.transcriberId;
    this.defaultTranscriber = new MoonshineTranscriber(
      this,
      result.transcriberId
    );

    if (
      previousDefaultTranscriberId &&
      previousDefaultTranscriberId !== result.transcriberId
    ) {
      await this.releaseTranscriber(previousDefaultTranscriberId);
    }

    return result;
  }

  private beginOfflineTranscription(
    state: WebTranscriberState,
    transcriberId: string,
    streamId: string,
    options?: WebPcmTranscribeOptions
  ): WebOfflineTranscriptionJob {
    if (state.activeOfflineJob) {
      throw new Error(
        `Moonshine offline transcription is already running for transcriber "${transcriberId}"`
      );
    }

    const job: WebOfflineTranscriptionJob = {
      cancelEventEmitted: false,
      // An abort before this point found no job to cancel.
      cancelled: options?.signal?.aborted === true,
      signal: options?.signal,
      streamId,
      transcriberId,
    };
    state.activeOfflineJob = job;
    return job;
  }

  private clearOfflineTranscription(
    state: WebTranscriberState,
    job: WebOfflineTranscriptionJob
  ): void {
    if (state.activeOfflineJob === job) {
      state.activeOfflineJob = null;
    }
  }

  private throwIfOfflineTranscriptionCancelled(
    job: WebOfflineTranscriptionJob
  ): void {
    if (!job.cancelled) {
      return;
    }

    if (!job.cancelEventEmitted) {
      job.cancelEventEmitted = true;
      this.emit({
        streamId: job.streamId,
        transcriberId: job.transcriberId,
        type: 'transcriptionCancelled',
      });
    }

    throw createMoonshineCancelledError(job.transcriberId);
  }

  /** Gives an error the code that native uses. A release makes any later step fail. */
  private offlineTranscriptionError(
    job: WebOfflineTranscriptionJob,
    error: unknown
  ): unknown {
    this.throwIfOfflineTranscriptionCancelled(job);
    if (error instanceof Error && !('code' in error)) {
      return Object.assign(error, { code: 'MOONSHINE_TRANSCRIBE_ERROR' });
    }
    return error;
  }

  private async transcribeViaTemporaryStream(
    transcriberId: string,
    sampleRate: number,
    samples: number[],
    options?: WebPcmTranscribeOptions
  ): Promise<MoonshineTranscriptionResult> {
    const state = this.getTranscriberState(transcriberId);
    const chunkDurationMs = Math.max(1, options?.chunkDurationMs ?? 200);
    const progressSettings = resolveOfflineProgressSettings(options);
    const samplesPerChunk = Math.max(
      1,
      Math.floor((sampleRate * chunkDurationMs) / 1000)
    );
    const streamId = await this.createStreamForTranscriber(transcriberId);
    let job: WebOfflineTranscriptionJob;
    try {
      job = this.beginOfflineTranscription(
        state,
        transcriberId,
        streamId,
        options
      );
    } catch (error) {
      await this.removeStreamForTranscriber(transcriberId, streamId);
      throw error;
    }
    // A release before this point found no job to cancel.
    if (this.transcribers.get(transcriberId) !== state) job.cancelled = true;
    const totalSampleCount = samples.length;
    let lastProgressEmitMs = -1;
    if (progressSettings.enabled) {
      this.emitOfflineProgressEvent({
        processedSampleCount: 0,
        sampleRate,
        streamId,
        totalSampleCount,
        transcriberId,
      });
      lastProgressEmitMs = 0;
    }
    const linesById = new Map<
      string,
      MoonshineTranscriptionResult['lines'][number]
    >();
    let failure: Error | undefined;
    const removeListener = this.addListener((event) => {
      if (
        event.transcriberId !== transcriberId ||
        event.streamId !== streamId
      ) {
        return;
      }
      if (event.type === 'error') {
        failure ??= Object.assign(new Error(event.error), {
          code: 'MOONSHINE_TRANSCRIBE_ERROR',
        });
      }
      if (!event.line?.lineId) {
        return;
      }
      linesById.set(event.line.lineId, event.line);
    });

    try {
      await this.startStreamForTranscriber(transcriberId, streamId);
      for (
        let startIndex = 0;
        startIndex < samples.length;
        startIndex += samplesPerChunk
      ) {
        this.throwIfOfflineTranscriptionCancelled(job);
        if (failure) throw failure;
        const chunk = samples.slice(startIndex, startIndex + samplesPerChunk);
        await this.addAudioToStreamForTranscriber(
          transcriberId,
          streamId,
          chunk,
          sampleRate
        );
        // A line is being completed. Let it finish before sending more.
        const stream = state.streams.get(streamId);
        while (stream?.pendingFinalize && stream.running) await stream.running;
        if (progressSettings.enabled) {
          const processedSampleCount = Math.min(
            startIndex + samplesPerChunk,
            totalSampleCount
          );
          const processedDurationMs =
            totalSampleCount <= 0
              ? 0
              : (processedSampleCount / sampleRate) * 1000;
          if (
            lastProgressEmitMs < 0 ||
            processedDurationMs - lastProgressEmitMs >=
              progressSettings.intervalMs ||
            processedSampleCount >= totalSampleCount
          ) {
            this.emitOfflineProgressEvent({
              processedSampleCount,
              sampleRate,
              streamId,
              totalSampleCount,
              transcriberId,
            });
            lastProgressEmitMs = processedDurationMs;
          }
        }
        await this.yieldToEventLoop();
      }
      this.throwIfOfflineTranscriptionCancelled(job);
      await this.stopStreamForTranscriber(transcriberId, streamId);
      this.throwIfOfflineTranscriptionCancelled(job);
      if (failure) throw failure;
    } catch (error) {
      throw this.offlineTranscriptionError(job, error);
    } finally {
      this.clearOfflineTranscription(state, job);
      removeListener();
      await this.removeStreamForTranscriber(transcriberId, streamId).catch(
        () => ({ success: false })
      );
    }

    const lines = [...linesById.values()].sort((left, right) => {
      const leftStart = left.startedAtMs ?? left.completedAtMs ?? 0;
      const rightStart = right.startedAtMs ?? right.completedAtMs ?? 0;
      return leftStart - rightStart;
    });

    return {
      lines,
      text: lines
        .map((line) => line.text)
        .filter(Boolean)
        .join(' '),
    };
  }

  private async yieldToEventLoop(): Promise<void> {
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 0);
    });
  }

  private emitOfflineProgressEvent({
    transcriberId,
    streamId,
    processedSampleCount,
    totalSampleCount,
    sampleRate,
  }: {
    processedSampleCount: number;
    sampleRate: number;
    streamId: string;
    totalSampleCount: number;
    transcriberId: string;
  }): void {
    const totalDurationMs =
      totalSampleCount <= 0 ? 0 : (totalSampleCount / sampleRate) * 1000;
    const processedDurationMs =
      totalSampleCount <= 0
        ? totalDurationMs
        : (processedSampleCount / sampleRate) * 1000;
    const progress =
      totalSampleCount <= 0
        ? 1
        : Math.min(Math.max(processedSampleCount / totalSampleCount, 0), 1);

    this.emit({
      processedDurationMs,
      progress,
      streamId,
      totalDurationMs,
      transcriberId,
      type: 'transcriptionProgress',
    });
  }

  private async transcribeWebOfflineWithWordTimestamps(
    transcriberId: string,
    state: WebTranscriberState,
    sampleRate: number,
    samples: number[],
    options?: WebPcmTranscribeOptions
  ): Promise<MoonshineTranscriptionResult> {
    if (sampleRate !== DEFAULT_SAMPLE_RATE) {
      throw new Error(
        `Moonshine web currently expects ${DEFAULT_SAMPLE_RATE}Hz mono PCM. Received sample rate: ${sampleRate}`
      );
    }

    const isLong =
      (samples.length / sampleRate) * 1000 > MAX_WORD_TIMESTAMP_DRAFT_MS;

    const progressConfig: MoonshineLoadConfigBase = {
      ...state.config,
      options: {
        ...state.config.options,
        wordTimestamps: false,
      },
    };
    const progressModelBasePath = getWebProgressModelBasePath(state.config);
    if (progressModelBasePath) {
      // When callers provide a dedicated progress-model base path, clear any
      // explicit URL-backed model source so the progress pass resolves from
      // that base path. Without this option we intentionally reuse the
      // original model source for the progress-only pass.
      progressConfig.webEncoderUrl = undefined;
      progressConfig.webDecoderUrl = undefined;
    }
    const streamId = `${transcriberId}:offline-progress`;
    const job = this.beginOfflineTranscription(
      state,
      transcriberId,
      streamId,
      options
    );
    const chunkDurationMs = Math.max(1, options?.chunkDurationMs ?? 200);
    const progressSettings = resolveOfflineProgressSettings(options);
    const samplesPerChunk = Math.max(
      1,
      Math.floor((sampleRate * chunkDurationMs) / 1000)
    );
    const totalSampleCount = samples.length;
    let lastProgressEmitMs = -1;
    if (progressSettings.enabled) {
      this.emitOfflineProgressEvent({
        processedSampleCount: 0,
        sampleRate,
        streamId,
        totalSampleCount,
        transcriberId,
      });
      lastProgressEmitMs = 0;
    }
    let emittedText = '';
    let lineStarted = false;

    try {
      let progressModel: MoonshineWebModel | undefined;
      // Callers may add their listener right after calling transcribe().
      await this.yieldToEventLoop();

      for (
        let endIndex = samplesPerChunk;
        !isLong && endIndex <= samples.length;
        endIndex += samplesPerChunk
      ) {
        this.throwIfOfflineTranscriptionCancelled(job);
        // Drafts exist only to send events, and cost a full pass per chunk.
        if (this.listeners.size === 0) break;
        if (state.modelBasePath === '[memory]' && !progressModelBasePath) {
          progressModel = state.model;
        }
        progressModel ??= (
          await this.getOrCreateWebModel(
            transcriberId,
            progressConfig,
            progressModelBasePath ??
              (state.modelBasePath === '[web-url-source]'
                ? undefined
                : state.modelBasePath)
          )
        ).model;
        // Releasing the transcriber while that loads releases the model too.
        this.throwIfOfflineTranscriptionCancelled(job);
        const partialSamples = samples.slice(
          0,
          Math.min(endIndex, samples.length)
        );
        const partialDurationMs = (partialSamples.length / sampleRate) * 1000;
        if (progressSettings.enabled) {
          if (
            lastProgressEmitMs < 0 ||
            partialDurationMs - lastProgressEmitMs >=
              progressSettings.intervalMs ||
            partialSamples.length >= totalSampleCount
          ) {
            this.emitOfflineProgressEvent({
              processedSampleCount: partialSamples.length,
              sampleRate,
              streamId,
              totalSampleCount,
              transcriberId,
            });
            lastProgressEmitMs = partialDurationMs;
          }
        }
        let transcription: MoonshineWebTranscription;
        try {
          transcription = await progressModel.transcribeDetailed(
            Float32Array.from(partialSamples),
            { wordTimestamps: false }
          );
        } catch (error) {
          // The decoder with word timings fails on audio over about 9 seconds.
          // The final pass handles that, so only the drafts stop.
          if (!progressModelBasePath) break;
          throw new Error(`offline progress pass failed: ${String(error)}`);
        }
        const text = normalizeTranscriptText(transcription.text);
        if (!text || text === emittedText) {
          continue;
        }

        const line: MoonshineTranscriptLine = {
          durationMs: partialDurationMs,
          isFinal: false,
          lastTranscriptionLatencyMs: progressModel.getLatency(),
          lineId: `${transcriberId}:line:1`,
          startedAtMs: 0,
          text,
        };

        if (!lineStarted) {
          lineStarted = true;
          this.emit({
            line: {
              ...line,
              isNew: true,
            },
            streamId,
            transcriberId,
            type: 'lineStarted',
          });
        } else {
          this.emit({
            line: {
              ...line,
              hasTextChanged: true,
              isUpdated: true,
            },
            streamId,
            transcriberId,
            type: 'lineUpdated',
          });
        }

        this.emit({
          line: {
            ...line,
            hasTextChanged: true,
            isUpdated: lineStarted,
          },
          streamId,
          transcriberId,
          type: 'lineTextChanged',
        });

        emittedText = text;
        await this.yieldToEventLoop();
      }

      this.throwIfOfflineTranscriptionCancelled(job);
      const durationMs = (samples.length / sampleRate) * 1000;
      let finalTranscription: MoonshineWebTranscription;
      if (isLong) {
        finalTranscription = await this.runWindowedWordTimestampPass(
          state,
          sampleRate,
          samples,
          'offline word-timestamp pass failed',
          job,
          (processedSampleCount) => {
            const processedMs = (processedSampleCount / sampleRate) * 1000;
            if (
              !progressSettings.enabled ||
              (processedMs - lastProgressEmitMs < progressSettings.intervalMs &&
                processedSampleCount < totalSampleCount)
            ) {
              return;
            }
            lastProgressEmitMs = processedMs;
            this.emitOfflineProgressEvent({
              processedSampleCount,
              sampleRate,
              streamId,
              totalSampleCount,
              transcriberId,
            });
          }
        );
      } else {
        try {
          finalTranscription = await state.model.transcribeDetailed(
            Float32Array.from(samples),
            { wordTimestamps: true }
          );
        } catch (error) {
          finalTranscription = await this.runWindowedWordTimestampPass(
            state,
            sampleRate,
            samples,
            `offline word-timestamp pass failed: ${String(error)}`,
            job
          );
        }
      }
      this.throwIfOfflineTranscriptionCancelled(job);
      // Drafts can be skipped, and never cover a last chunk that is not full.
      if (progressSettings.enabled && lastProgressEmitMs < durationMs) {
        this.emitOfflineProgressEvent({
          processedSampleCount: totalSampleCount,
          sampleRate,
          streamId,
          totalSampleCount,
          transcriberId,
        });
      }
      const finalText = normalizeTranscriptText(finalTranscription.text);
      const speakerMetadata =
        finalText && state.speakerClusterer
          ? state.speakerClusterer.assign(samples, sampleRate)
          : undefined;
      const result = buildOfflineResult(
        transcriberId,
        finalText,
        durationMs,
        state.model.getLatency(),
        finalTranscription.words,
        speakerMetadata
      );

      if (result.lines[0]) {
        if (state.config.includeAudioData) {
          result.lines[0].audioData = Array.from(samples);
        }
        this.emit({
          line: {
            ...result.lines[0],
            hasTextChanged: result.lines[0].text !== emittedText,
            isUpdated: lineStarted,
          },
          streamId,
          transcriberId,
          type: 'lineCompleted',
        });
      }

      return result;
    } catch (error) {
      throw this.offlineTranscriptionError(job, error);
    } finally {
      this.clearOfflineTranscription(state, job);
    }
  }

  private async runWindowedWordTimestampPass(
    state: WebTranscriberState,
    sampleRate: number,
    samples: number[],
    originalError: string,
    job?: WebOfflineTranscriptionJob,
    onWindow?: (processedSampleCount: number) => void
  ): Promise<MoonshineWebTranscription> {
    const samplesPerWindow = Math.max(
      MIN_TRANSCRIBE_SAMPLES,
      Math.floor((sampleRate * DEFAULT_WEB_WORD_TIMESTAMP_WINDOW_MS) / 1000)
    );
    const texts: string[] = [];
    const words: MoonshineLineWordTiming[] = [];

    for (
      let startIndex = 0;
      startIndex < samples.length;
      startIndex += samplesPerWindow
    ) {
      if (job) {
        this.throwIfOfflineTranscriptionCancelled(job);
      }
      const chunk = samples.slice(startIndex, startIndex + samplesPerWindow);
      if (chunk.length < MIN_TRANSCRIBE_SAMPLES) {
        continue;
      }

      let chunkTranscription: MoonshineWebTranscription;
      try {
        chunkTranscription = await state.model.transcribeDetailed(
          Float32Array.from(chunk),
          { wordTimestamps: true }
        );
      } catch (error) {
        throw new Error(
          `${originalError}; windowed fallback failed at ${startIndex}: ${String(error)}`
        );
      }

      texts.push(chunkTranscription.text);
      const offsetMs = (startIndex / sampleRate) * 1000;
      for (const word of chunkTranscription.words ?? []) {
        words.push({
          ...word,
          endTimeMs:
            word.endTimeMs == null ? word.endTimeMs : word.endTimeMs + offsetMs,
          startTimeMs:
            word.startTimeMs == null
              ? word.startTimeMs
              : word.startTimeMs + offsetMs,
        });
      }
      onWindow?.(Math.min(startIndex + samplesPerWindow, samples.length));
      await this.yieldToEventLoop();
    }

    return {
      text: joinTranscriptionText(texts),
      words,
      wordTimestampsEnabled: true,
      wordTimestampsFailureReason: state.wordTimestampsFailureReason,
    };
  }

  private getStreamState(
    transcriber: WebTranscriberState,
    streamId: string
  ): WebStreamState {
    const stream = transcriber.streams.get(streamId);
    if (!stream || !transcriber.activeStreamHandles.has(streamId)) {
      throw new Error(
        `Moonshine web stream "${streamId}" does not exist for transcriber "${transcriber.id}"`
      );
    }
    return stream;
  }

  private async addAudioToStreamState(
    transcriber: WebTranscriberState,
    stream: WebStreamState,
    samples: number[],
    sampleRate: number
  ): Promise<{ success: boolean }> {
    if (!stream.isStarted) {
      throw new Error(
        `Moonshine web stream "${stream.streamId}" is not started. Call start() first.`
      );
    }
    if (sampleRate !== DEFAULT_SAMPLE_RATE) {
      throw new Error(
        `Moonshine web currently expects ${DEFAULT_SAMPLE_RATE}Hz mono PCM. Received sample rate: ${sampleRate}`
      );
    }
    if (samples.length === 0) {
      return { success: true };
    }

    stream.sampleRate = sampleRate;
    const chunkDurationMs = (samples.length / sampleRate) * 1000;
    const rms = computeRms(samples);
    const options = transcriber.config.options;
    const endSilenceMs = DEFAULT_END_SILENCE_MS;
    const lookBehindSampleCount = Math.max(
      0,
      options?.vadLookBehindSampleCount ?? DEFAULT_LOOK_BEHIND_SAMPLES
    );
    // Shorter segments give the experimental web speaker clusterer more
    // speaker-pure audio to work with than the normal long streaming turns.
    const defaultMaxSegmentDurationMs = options?.identifySpeakers
      ? DEFAULT_SPEAKER_HINT_MAX_SEGMENT_DURATION_MS
      : DEFAULT_MAX_SEGMENT_DURATION_MS;
    const maxSegmentDurationMs = Math.max(
      1000,
      options?.vadMaxSegmentDurationMs ?? defaultMaxSegmentDurationMs
    );
    const rmsThreshold = speechRmsThreshold(options);
    const isSpeechChunk =
      rms >= rmsThreshold ||
      (stream.currentLineId != null && rms >= rmsThreshold * 0.5);
    const previousLookBehind = stream.lookBehindSamples;

    if (isSpeechChunk) {
      if (!stream.currentLineId) {
        stream.lineCounter += 1;
        stream.currentLineId = `${stream.streamId}:line:${stream.lineCounter}`;
        stream.currentLineText = '';
        stream.lastEmittedText = '';
        stream.startedEventEmitted = false;
        stream.segmentStartedAtMs = Math.max(
          0,
          stream.processedDurationMs -
            (previousLookBehind.length / sampleRate) * 1000
        );
        stream.segmentSamples = [...previousLookBehind, ...samples];
      } else {
        for (const sample of samples) stream.segmentSamples.push(sample);
      }
      stream.silenceDurationMs = 0;
      const updateIntervalMs =
        transcriber.config.updateIntervalMs ?? DEFAULT_UPDATE_INTERVAL_MS;
      if (
        stream.pendingFinalize ||
        stream.processedDurationMs - stream.lastRequestedAtMs >=
          updateIntervalMs
      ) {
        stream.pendingRun = true;
        stream.lastRequestedAtMs = stream.processedDurationMs;
      }
    } else if (stream.currentLineId) {
      for (const sample of samples) stream.segmentSamples.push(sample);
      stream.silenceDurationMs += chunkDurationMs;
      if (stream.silenceDurationMs >= endSilenceMs) {
        stream.pendingFinalize = true;
        stream.pendingRun = true;
        stream.lastRequestedAtMs = stream.processedDurationMs;
      }
    }

    stream.lookBehindSamples = trimToLastSamples(
      [...previousLookBehind, ...samples],
      lookBehindSampleCount
    );

    stream.processedDurationMs += chunkDurationMs;

    if (
      stream.currentLineId &&
      stream.segmentStartedAtMs != null &&
      stream.processedDurationMs - stream.segmentStartedAtMs >=
        maxSegmentDurationMs
    ) {
      stream.pendingFinalize = true;
    }

    this.scheduleStreamTranscription(transcriber, stream);
    return { success: true };
  }

  private scheduleStreamTranscription(
    transcriber: WebTranscriberState,
    stream: WebStreamState
  ): void {
    if (
      stream.running ||
      !stream.currentLineId ||
      !transcriber.activeStreamHandles.has(stream.streamId)
    ) {
      return;
    }
    stream.running = this.runQueuedStreamTranscription(
      transcriber,
      stream
    ).finally(() => {
      stream.running = null;
      if (stream.pendingRun || stream.pendingFinalize) {
        this.scheduleStreamTranscription(transcriber, stream);
      }
    });
  }

  private async runQueuedStreamTranscription(
    transcriber: WebTranscriberState,
    stream: WebStreamState
  ): Promise<void> {
    while (
      transcriber.activeStreamHandles.has(stream.streamId) &&
      stream.currentLineId &&
      (stream.pendingRun || stream.pendingFinalize)
    ) {
      stream.pendingRun = false;
      const lineId = stream.currentLineId;
      const sampleRate = stream.sampleRate ?? DEFAULT_SAMPLE_RATE;
      const durationMs = (stream.segmentSamples.length / sampleRate) * 1000;
      if (stream.segmentSamples.length < MIN_TRANSCRIBE_SAMPLES) {
        if (stream.pendingFinalize) {
          this.resetCurrentLine(stream);
        }
        continue;
      }

      const shouldFinalize = stream.pendingFinalize;
      stream.pendingFinalize = false;
      const snapshotSamples = Float32Array.from(stream.segmentSamples);
      const startedAtMs =
        stream.segmentStartedAtMs ??
        Math.max(0, stream.processedDurationMs - durationMs);

      try {
        const wordTimestamps = transcriber.config.options?.wordTimestamps;
        const transcription = await transcriber.model
          .transcribeDetailed(snapshotSamples, {
            wordTimestamps: shouldFinalize && wordTimestamps,
          })
          .catch((error) => {
            // The decoder with word timings fails on audio over about 9 seconds.
            // Drafts use the same decoder, so they need this too.
            if (
              !wordTimestamps ||
              !transcriber.activeStreamHandles.has(stream.streamId)
            ) {
              throw error;
            }
            return this.runWindowedWordTimestampPass(
              transcriber,
              sampleRate,
              Array.from(snapshotSamples),
              `live word-timestamp pass failed: ${String(error)}`
            );
          });
        const text = normalizeTranscriptText(transcription.text);
        if (
          stream.currentLineId !== lineId ||
          !transcriber.activeStreamHandles.has(stream.streamId)
        ) {
          continue;
        }

        const latencyMs = transcriber.model.getLatency();
        // The final pass can return nothing for a line that already has text.
        // Listeners still need its end, so complete it with that text.
        const completedText = text || stream.lastEmittedText;
        const completedAtMs = Math.max(startedAtMs, startedAtMs + durationMs);
        const speakerMetadata =
          shouldFinalize && completedText && transcriber.speakerClusterer
            ? transcriber.speakerClusterer.assign(snapshotSamples, sampleRate)
            : undefined;
        const baseLine = {
          audioData:
            shouldFinalize && transcriber.config.includeAudioData
              ? Array.from(snapshotSamples)
              : undefined,
          completedAtMs: shouldFinalize ? completedAtMs : undefined,
          durationMs,
          isFinal: shouldFinalize,
          lastTranscriptionLatencyMs: latencyMs,
          lineId,
          ...speakerMetadata,
          startedAtMs,
          text,
          words: offsetWords(transcription.words, startedAtMs),
        };

        if (text) {
          if (!stream.startedEventEmitted) {
            stream.startedEventEmitted = true;
            this.emit({
              line: {
                ...baseLine,
                isFinal: false,
                isNew: true,
              },
              streamId: stream.streamId,
              transcriberId: transcriber.id,
              type: 'lineStarted',
            });
          } else {
            this.emit({
              line: {
                ...baseLine,
                hasTextChanged: text !== stream.lastEmittedText,
                isFinal: false,
                isUpdated: true,
              },
              streamId: stream.streamId,
              transcriberId: transcriber.id,
              type: 'lineUpdated',
            });
          }

          if (text !== stream.lastEmittedText) {
            this.emit({
              line: {
                ...baseLine,
                hasTextChanged: true,
                isFinal: false,
                isUpdated: stream.startedEventEmitted,
              },
              streamId: stream.streamId,
              transcriberId: transcriber.id,
              type: 'lineTextChanged',
            });
          }

          stream.currentLineText = text;
          stream.lastEmittedText = text;
          stream.lastTranscribedDurationMs = durationMs;
        }

        if (shouldFinalize) {
          if (completedText) {
            this.emit({
              line: {
                ...baseLine,
                completedAtMs,
                isFinal: true,
                text: completedText,
              },
              streamId: stream.streamId,
              transcriberId: transcriber.id,
              type: 'lineCompleted',
            });
          }
          stream.lastCompletedAtMs = completedAtMs;
          this.startNextLine(transcriber, stream, snapshotSamples.length);
        }
      } catch (error) {
        // Releasing the transcriber or the stream ends its running inference.
        if (!transcriber.activeStreamHandles.has(stream.streamId)) return;
        this.emit({
          error: error instanceof Error ? error.message : String(error),
          streamId: stream.streamId,
          transcriberId: transcriber.id,
          type: 'error',
        });
        if (shouldFinalize) {
          if (stream.startedEventEmitted) {
            this.emit({
              line: {
                completedAtMs: startedAtMs + durationMs,
                durationMs,
                isFinal: true,
                lineId,
                startedAtMs,
                text: stream.lastEmittedText,
              },
              streamId: stream.streamId,
              transcriberId: transcriber.id,
              type: 'lineCompleted',
            });
          }
          this.resetCurrentLine(stream);
        }
      }
    }
  }

  /** Audio that came in while the last line was completed belongs to the next. */
  private startNextLine(
    transcriber: WebTranscriberState,
    stream: WebStreamState,
    completedSampleCount: number
  ): void {
    const rest = stream.segmentSamples.slice(completedSampleCount);
    this.resetCurrentLine(stream);
    const rmsThreshold = speechRmsThreshold(transcriber.config.options);
    if (rest.length === 0 || computeRms(rest) < rmsThreshold) return;

    stream.lineCounter += 1;
    stream.currentLineId = `${stream.streamId}:line:${stream.lineCounter}`;
    stream.segmentSamples = rest;
    stream.segmentStartedAtMs = Math.max(
      0,
      stream.processedDurationMs -
        (rest.length / (stream.sampleRate ?? DEFAULT_SAMPLE_RATE)) * 1000
    );
    stream.pendingRun = true;
    stream.pendingFinalize = !stream.isStarted;
  }

  private resetCurrentLine(stream: WebStreamState): void {
    stream.currentLineId = null;
    stream.currentLineText = '';
    stream.lastEmittedText = '';
    stream.lastRequestedAtMs = 0;
    stream.segmentSamples = [];
    stream.segmentStartedAtMs = null;
    stream.silenceDurationMs = 0;
    stream.startedEventEmitted = false;
    stream.pendingFinalize = false;
    stream.pendingRun = false;
    stream.lastTranscribedDurationMs = 0;
  }

  private async startStreamInternal(
    stream: WebStreamState
  ): Promise<{ success: boolean }> {
    if (!stream.isStarted) {
      // stop() may still be completing the last line.
      while (stream.running) await stream.running;
      // Every session starts at 0, as on Android and iOS.
      stream.processedDurationMs = 0;
      stream.lookBehindSamples = [];
      stream.isStarted = true;
    }
    return { success: true };
  }

  private async stopStreamInternal(
    transcriber: WebTranscriberState,
    streamId: string
  ): Promise<{ success: boolean }> {
    const stream = this.getStreamState(transcriber, streamId);
    stream.isStarted = false;
    if (stream.currentLineId && stream.segmentSamples.length > 0) {
      stream.pendingRun = true;
      stream.pendingFinalize = true;
      this.scheduleStreamTranscription(transcriber, stream);
      while (stream.running) await stream.running;
    }
    return { success: true };
  }
}
