import { NativeEventEmitter } from 'react-native';

import NativeTinyAsr from '../NativeTinyAsr';
import type {
  RawWord,
  TinyAsrBackend,
  TranscriptionRequest,
} from '../types/backend';
import type {
  TinyAsrAudioSource,
  TinyAsrContext,
  TinyAsrModelSource,
} from '../types/interfaces';
import { TinyAsrError } from '../utils/errors';
import { toBase64Pcm } from '../utils/pcm';
import { TinyAsrServiceBase } from './TinyAsrServiceBase';

const PROGRESS_EVENT = 'TinyAsrProgress';

interface NativeProgressEvent {
  jobId: string;
  positionMs: number;
  durationMs: number;
  words: string;
}

export function isTinyAsrAvailable(): boolean {
  return NativeTinyAsr != null;
}

function native(): NonNullable<typeof NativeTinyAsr> {
  if (NativeTinyAsr == null) {
    throw new TinyAsrError(
      'UNAVAILABLE',
      'The TinyAsr native module is not linked. Rebuild the app after installing @siteed/tinyasr.rn; Expo Go does not include it.'
    );
  }
  return NativeTinyAsr;
}

function toPath(
  source: TinyAsrModelSource | TinyAsrAudioSource,
  what: string
): string {
  if (typeof source !== 'string' || source === '') {
    throw new TinyAsrError(
      'INVALID_ARGUMENT',
      `${what} must be a local path or file: URI on iOS and Android.`
    );
  }
  // file:/x, file:///x and file://localhost/x: recording libraries return all of them.
  const uri = /^file:(?:\/\/(?:localhost(?=\/))?)?(.*)$/is.exec(source);
  if (uri) {
    // A '%' that does not start an escape stays as it is.
    const path = uri[1]!.replace(/(?:%[0-9a-f]{2})+/gi, (escapes) => {
      try {
        return decodeURIComponent(escapes);
      } catch {
        return escapes;
      }
    });
    return path.startsWith('/') ? path : `/${path}`;
  }
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(source)) {
    throw new TinyAsrError(
      'INVALID_ARGUMENT',
      `${what} must be a local file on iOS and Android. Download it first: ${source}`
    );
  }
  return source;
}

function contextArguments(
  context: TinyAsrContext
): [string, string, string, number] {
  return [
    context.title ?? '',
    context.description ?? '',
    context.caption ?? '',
    context.score ?? 0,
  ];
}

async function parsed<T>(json: Promise<string>): Promise<T> {
  return JSON.parse(await json) as T;
}

async function withProgress<T>(
  request: TranscriptionRequest,
  work: () => Promise<T>
): Promise<T> {
  const { jobId, onProgress } = request;
  if (!onProgress) return work();
  const subscription = new NativeEventEmitter(native()).addListener(
    PROGRESS_EVENT,
    (payload: unknown) => {
      const event = payload as NativeProgressEvent;
      if (event.jobId !== jobId) return;
      onProgress({
        positionMs: event.positionMs,
        durationMs: event.durationMs,
        words: JSON.parse(event.words) as RawWord[],
      });
    }
  );
  try {
    return await work();
  } finally {
    subscription.remove();
  }
}

const nativeBackend: TinyAsrBackend = {
  getEngineInfo: async () => parsed(native().getEngineInfo()),
  loadModel: async ({ model, vad, paragraphModel, threads }) =>
    parsed(
      native().loadModel(
        toPath(model, 'model'),
        toPath(vad, 'vad'),
        paragraphModel === undefined
          ? ''
          : toPath(paragraphModel, 'paragraphModel'),
        threads ?? 0
      )
    ),
  unloadModel: async (modelId) => native().unloadModel(modelId),
  createSession: async ({ modelId, language, beam, lowCpu, context }) =>
    parsed(
      native().createSession(
        modelId,
        language,
        beam,
        lowCpu,
        ...contextArguments(context)
      )
    ),
  feedSession: async (sessionId, pcm) => {
    const { base64, format } = toBase64Pcm(pcm);
    return parsed(native().feedSession(sessionId, base64, format));
  },
  finishSession: async (sessionId) => parsed(native().finishSession(sessionId)),
  releaseSession: async (sessionId) => native().releaseSession(sessionId),
  transcribeFile: async (source, request) =>
    withProgress(request, () =>
      parsed(
        native().transcribeFile(
          request.modelId,
          request.jobId,
          toPath(source, 'source'),
          request.language,
          request.beam,
          ...contextArguments(request.context)
        )
      )
    ),
  transcribeSamples: async (pcm, request) =>
    withProgress(request, () => {
      const { base64, format } = toBase64Pcm(pcm);
      return parsed(
        native().transcribeSamples(
          request.modelId,
          request.jobId,
          base64,
          format,
          request.language,
          request.beam,
          ...contextArguments(request.context)
        )
      );
    }),
  cancelTranscription: async (jobId) => native().cancelTranscription(jobId),
  loadLanguageDetector: async ({ model, vad, threads }) =>
    parsed(
      native().loadLanguageDetector(
        toPath(model, 'model'),
        toPath(vad, 'vad'),
        threads ?? 0
      )
    ),
  unloadLanguageDetector: async (detectorId) =>
    native().unloadLanguageDetector(detectorId),
  detectLanguage: async (detectorId, pcm, candidates) => {
    const { base64, format } = toBase64Pcm(pcm);
    return parsed(
      native().detectLanguage(detectorId, base64, format, candidates)
    );
  },
  detectLanguageInFile: async (detectorId, source, candidates) =>
    parsed(
      native().detectLanguageInFile(
        detectorId,
        toPath(source, 'source'),
        candidates
      )
    ),
};

export class TinyAsrService extends TinyAsrServiceBase {
  constructor() {
    super(nativeBackend);
  }
}
