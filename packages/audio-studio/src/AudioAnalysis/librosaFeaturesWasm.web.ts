import { LIBROSA_FEATURES, RawLibrosaFeature } from './librosaParams'
import { computeLibrosaFeatures, readWavRange } from './librosaWorkerCore'
import { wasmGlueJs } from '../workers/wasmGlueString.web'

export interface LibrosaWebRequest {
    buffer: ArrayBuffer
    startMs: number
    endMs: number | null
    maxDurationMs: number
    params: number[]
}

export interface LibrosaWebResult {
    sampleRate: number
    durationMs: number
    stftFrames: number
    features: (RawLibrosaFeature | null)[]
}

// Worker body: the embedded WASM glue (no network fetch) plus the core
// functions. The worker reads only the requested WAV range and runs the C++
// extractor off the main thread.
const WORKER_SOURCE = `
var readWavRange = ${readWavRange.toString()};
var computeLibrosaFeatures = ${computeLibrosaFeatures.toString()};
self.onmessage = function (event) {
    var req = event.data;
    createMelSpectrogramModule().then(function (Module) {
        var audio = readWavRange(req.buffer, req.startMs, req.endMs, req.maxDurationMs);
        var raw = computeLibrosaFeatures(Module, audio.samples, audio.sampleRate, req.params, ${LIBROSA_FEATURES.length});
        var transfer = [];
        raw.features.forEach(function (f) { if (f) transfer.push(f.values.buffer); });
        self.postMessage({ result: {
            sampleRate: audio.sampleRate,
            durationMs: audio.samples.length / audio.sampleRate * 1000,
            stftFrames: raw.stftFrames,
            features: raw.features
        } }, transfer);
    }).catch(function (error) {
        self.postMessage({ error: error && error.message ? error.message : String(error) });
    });
};
`

/**
 * Extracts librosa features from a WAV buffer in a one-shot Web Worker.
 * `transfer` hands the buffer to the worker instead of copying it.
 */
export function computeLibrosaFeaturesWeb(
    request: LibrosaWebRequest,
    transfer: boolean
): Promise<LibrosaWebResult> {
    const url = URL.createObjectURL(
        new Blob([wasmGlueJs, '\n', WORKER_SOURCE], {
            type: 'application/javascript',
        })
    )
    const worker = new Worker(url)
    const done = () => {
        worker.terminate()
        URL.revokeObjectURL(url)
    }
    return new Promise<LibrosaWebResult>((resolve, reject) => {
        worker.onmessage = (
            event: MessageEvent<{ result?: LibrosaWebResult; error?: string }>
        ) => {
            done()
            if (event.data.result) resolve(event.data.result)
            else
                reject(
                    new Error(event.data.error ?? 'Feature extraction failed')
                )
        }
        worker.onerror = (event) => {
            done()
            reject(
                new Error(event.message || 'Feature extraction worker failed')
            )
        }
        worker.postMessage(request, transfer ? [request.buffer] : [])
    })
}
