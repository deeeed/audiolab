import type { TinyAsrBackend, TranscriptionRequest } from '../types/backend';
import type { TinyAsrModelSource } from '../types/interfaces';
import { TinyAsrError } from '../utils/errors';
import { toFloat32Pcm } from '../utils/pcm';
import { PACKAGE_VERSION } from '../version';
import { decodeAudio } from '../web/audio';
import { getWasmSource, toAbsoluteUrl } from '../web/config';
import { WasmWorkerClient } from '../web/WasmWorkerClient';
import { TinyAsrServiceBase } from './TinyAsrServiceBase';

export function isTinyAsrAvailable(): boolean {
  return typeof Worker !== 'undefined' && typeof WebAssembly !== 'undefined';
}

function toWorkerSource(
  source: TinyAsrModelSource,
  what: string
): string | Uint8Array {
  if (typeof source === 'string' && source !== '') {
    return toAbsoluteUrl(source);
  }
  if (ArrayBuffer.isView(source)) return source;
  if (source instanceof ArrayBuffer) return new Uint8Array(source);
  throw new TinyAsrError(
    'INVALID_ARGUMENT',
    `${what} must be a URL, an ArrayBuffer or a Uint8Array on web.`
  );
}

function createWebBackend(): TinyAsrBackend {
  const client = new WasmWorkerClient();
  const wasm = (): ReturnType<typeof getWasmSource> =>
    getWasmSource(PACKAGE_VERSION);

  // The samples are always a copy of the caller's, so hand them over instead of cloning them.
  const send = <T>(
    method: string,
    params: object,
    samples: Float32Array
  ): Promise<T> =>
    client.call<T>(method, { ...params, samples }, [samples.buffer]);

  const transcribe: (
    samples: Float32Array,
    request: TranscriptionRequest
  ) => ReturnType<TinyAsrBackend['transcribeSamples']> = async (
    samples,
    { onProgress, ...request }
  ) => {
    const stop = onProgress && client.onProgress(request.jobId, onProgress);
    try {
      return await send(
        'transcribeSamples',
        { ...request, reportProgress: onProgress !== undefined },
        samples
      );
    } finally {
      stop?.();
    }
  };

  // Jobs that still decode audio on the page. The worker does not know them yet.
  const decoding = new Map<string, { cancelled: boolean }>();

  return {
    getEngineInfo: () => client.call('getEngineInfo', { wasm: wasm() }),
    loadModel: async ({ model, vad, paragraphModel }) =>
      client.call('loadModel', {
        wasm: wasm(),
        model: toWorkerSource(model, 'model'),
        vad: toWorkerSource(vad, 'vad'),
        paragraphModel:
          paragraphModel === undefined
            ? undefined
            : toWorkerSource(paragraphModel, 'paragraphModel'),
      }),
    unloadModel: (modelId) => client.call('unloadModel', { modelId }),
    createSession: (request) => client.call('createSession', request),
    feedSession: async (sessionId, pcm) =>
      send('feedSession', { sessionId }, toFloat32Pcm(pcm)),
    finishSession: (sessionId) => client.call('finishSession', { sessionId }),
    releaseSession: (sessionId) => client.call('releaseSession', { sessionId }),
    transcribeFile: async (source, request) => {
      const job = { cancelled: false };
      decoding.set(request.jobId, job);
      let samples: Float32Array;
      try {
        samples = await decodeAudio(source);
      } finally {
        decoding.delete(request.jobId);
      }
      if (job.cancelled) {
        throw new TinyAsrError('CANCELLED', 'The transcription was cancelled.');
      }
      return transcribe(samples, request);
    },
    transcribeSamples: async (pcm, request) =>
      transcribe(toFloat32Pcm(pcm), request),
    cancelTranscription: async (jobId) => {
      const job = decoding.get(jobId);
      if (job) job.cancelled = true;
      return job
        ? true
        : client.call<boolean>('cancelTranscription', { jobId });
    },
    loadLanguageDetector: async ({ model, vad }) =>
      client.call('loadLanguageDetector', {
        wasm: wasm(),
        model: toWorkerSource(model, 'model'),
        vad: toWorkerSource(vad, 'vad'),
      }),
    unloadLanguageDetector: (detectorId) =>
      client.call('unloadLanguageDetector', { detectorId }),
    detectLanguage: async (detectorId, pcm, candidates) =>
      send('detectLanguage', { detectorId, candidates }, toFloat32Pcm(pcm)),
    detectLanguageInFile: async (detectorId, source, candidates) =>
      send(
        'detectLanguage',
        { detectorId, candidates },
        await decodeAudio(source)
      ),
  };
}

export class TinyAsrService extends TinyAsrServiceBase {
  constructor() {
    super(createWebBackend());
  }
}
