import { LIBROSA_FEATURES, RawLibrosaFeature } from './librosaParams'
import { computeLibrosaFeatures, pcmToMono } from './librosaWorkerCore'
import { wasmGlueJs } from '../workers/wasmGlueString.web'

/** Sample bytes of the requested range plus their WAV encoding. */
export interface LibrosaWebRequest {
    bytes: ArrayBuffer
    format: number
    bits: number
    channels: number
    sampleRate: number
    params: number[]
}

export interface LibrosaWebResult {
    stftFrames: number
    features: (RawLibrosaFeature | null)[]
}

// Worker body: the embedded WASM glue (no network fetch) plus the core
// functions, so sample conversion and the C++ extractor run off the main thread.
const WORKER_SOURCE = `
var pcmToMono = ${pcmToMono.toString()};
var computeLibrosaFeatures = ${computeLibrosaFeatures.toString()};
self.onmessage = function (event) {
    var req = event.data;
    createMelSpectrogramModule().then(function (Module) {
        var samples = pcmToMono(req.bytes, req.format, req.bits, req.channels);
        var raw = computeLibrosaFeatures(Module, samples, req.sampleRate, req.params, ${LIBROSA_FEATURES.length});
        var transfer = [];
        raw.features.forEach(function (f) { if (f) transfer.push(f.values.buffer); });
        self.postMessage({ result: raw }, transfer);
    }).catch(function (error) {
        self.postMessage({ error: error && error.message ? error.message : String(error) });
    });
};
`

/** Extracts librosa features in a one-shot Web Worker; `request.bytes` is transferred. */
export function computeLibrosaFeaturesWeb(
    request: LibrosaWebRequest
): Promise<LibrosaWebResult> {
    return new Promise<LibrosaWebResult>((resolve, reject) => {
        const url = URL.createObjectURL(
            new Blob([wasmGlueJs, '\n', WORKER_SOURCE], {
                type: 'application/javascript',
            })
        )
        let worker: Worker | null = null
        const finish = (error: Error | null, result?: LibrosaWebResult) => {
            worker?.terminate()
            URL.revokeObjectURL(url)
            if (error) reject(error)
            else if (result) resolve(result)
        }
        try {
            worker = new Worker(url)
            worker.onmessage = (
                event: MessageEvent<{
                    result?: LibrosaWebResult
                    error?: string
                }>
            ) => {
                if (event.data.result) finish(null, event.data.result)
                else
                    finish(
                        new Error(
                            event.data.error ?? 'Feature extraction failed'
                        )
                    )
            }
            worker.onmessageerror = () =>
                finish(new Error('Feature extraction result could not be read'))
            worker.onerror = (event) =>
                finish(
                    new Error(
                        event.message || 'Feature extraction worker failed'
                    )
                )
            worker.postMessage(request, [request.bytes])
        } catch (error) {
            finish(error instanceof Error ? error : new Error(String(error)))
        }
    })
}
