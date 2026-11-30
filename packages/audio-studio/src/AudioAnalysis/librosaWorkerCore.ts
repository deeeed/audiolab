// Pure functions run inside the web extraction worker. The worker source is
// built from their toString(), so each must stay self-contained: no imports,
// no references to module scope, no syntax that needs runtime helpers.
import type { LibrosaFeaturesWasmModule } from './audio-features-wasm'
import type { RawLibrosaFeature } from './librosaParams'

/**
 * Reads `[startMs, endMs)` of a PCM or float WAV as mono float32 at the file's
 * own rate, like `librosa.load(path, sr=None, mono=True, offset, duration)`.
 * Only the header is parsed before the range is checked against
 * `maxDurationMs`; only the requested frames are converted.
 */
export function readWavRange(
    buffer: ArrayBuffer,
    startMs: number,
    endMs: number | null,
    maxDurationMs: number
): { samples: Float32Array; sampleRate: number } {
    const view = new DataView(buffer)
    const tag = (offset: number) =>
        String.fromCharCode(
            view.getUint8(offset),
            view.getUint8(offset + 1),
            view.getUint8(offset + 2),
            view.getUint8(offset + 3)
        )
    if (buffer.byteLength < 12 || tag(0) !== 'RIFF' || tag(8) !== 'WAVE') {
        throw new Error(
            'extractLibrosaFeatures on web supports WAV input only; convert other formats to WAV first'
        )
    }
    let format = 0
    let channels = 0
    let sampleRate = 0
    let bits = 0
    let dataOffset = -1
    let dataSize = 0
    let offset = 12
    while (offset + 8 <= buffer.byteLength) {
        const id = tag(offset)
        const size = view.getUint32(offset + 4, true)
        const body = offset + 8
        if (id === 'fmt ') {
            format = view.getUint16(body, true)
            channels = view.getUint16(body + 2, true)
            sampleRate = view.getUint32(body + 4, true)
            bits = view.getUint16(body + 14, true)
            // WAVE_FORMAT_EXTENSIBLE: the real format is the sub-format GUID's first field.
            if (format === 0xfffe && size >= 26)
                format = view.getUint16(body + 24, true)
        } else if (id === 'data') {
            dataOffset = body
            // Streamed recordings may leave the size unset; trust the buffer.
            dataSize = Math.min(size, buffer.byteLength - body)
            break
        }
        offset = body + size + (size & 1)
    }
    const bytes = bits / 8
    const supported =
        (format === 1 &&
            (bits === 8 || bits === 16 || bits === 24 || bits === 32)) ||
        (format === 3 && (bits === 32 || bits === 64))
    if (!supported || channels < 1 || sampleRate <= 0 || dataOffset < 0) {
        throw new Error(
            `Unsupported WAV encoding (format ${format}, ${bits}-bit); use PCM or float WAV`
        )
    }
    const total = Math.floor(dataSize / (bytes * channels))
    const start = Math.floor((startMs / 1000) * sampleRate)
    const end =
        endMs === null
            ? total
            : Math.min(total, Math.floor((endMs / 1000) * sampleRate))
    if (!(startMs >= 0) || start >= end) {
        throw new Error('Invalid time range')
    }
    const durationMs = ((end - start) / sampleRate) * 1000
    if (durationMs > maxDurationMs) {
        throw new Error(
            `Audio range is ${Math.round(durationMs)} ms; at most ${maxDurationMs} ms can be analysed per call. Pass startTimeMs/endTimeMs.`
        )
    }

    // Same scaling as libsndfile (used by librosa via soundfile).
    const read = (at: number): number => {
        if (format === 3)
            return bits === 32
                ? view.getFloat32(at, true)
                : view.getFloat64(at, true)
        if (bits === 16) return view.getInt16(at, true) / 32768
        if (bits === 32) return view.getInt32(at, true) / 2147483648
        if (bits === 8) return (view.getUint8(at) - 128) / 128
        const v =
            view.getUint8(at) |
            (view.getUint8(at + 1) << 8) |
            (view.getInt8(at + 2) << 16)
        return v / 8388608
    }
    const samples = new Float32Array(end - start)
    const frameBytes = bytes * channels
    for (let i = 0; i < samples.length; i++) {
        const frame = dataOffset + (start + i) * frameBytes
        let sum = 0
        for (let c = 0; c < channels; c++) sum += read(frame + c * bytes)
        samples[i] = sum / channels
    }
    return { samples, sampleRate }
}

/** Runs cpp/LibrosaFeaturesBridge.h through the WASM module. */
export function computeLibrosaFeatures(
    Module: LibrosaFeaturesWasmModule,
    samples: Float32Array,
    sampleRate: number,
    params: number[],
    numFeatures: number
): { stftFrames: number; features: (RawLibrosaFeature | null)[] } {
    const samplesPtr = Module._malloc(samples.length * 4)
    const paramsPtr = Module._malloc(params.length * 4)
    let result = 0
    try {
        Module.HEAPF32.set(samples, samplesPtr >> 2)
        Module.HEAPF32.set(params, paramsPtr >> 2)
        result = Module._librosa_features_compute(
            samplesPtr,
            samples.length,
            sampleRate,
            paramsPtr,
            params.length
        )
        if (!result) {
            throw new Error(
                'Invalid parameters or audio too short for feature extraction'
            )
        }
        const features: (RawLibrosaFeature | null)[] = []
        for (let feature = 0; feature < numFeatures; feature++) {
            const dataPtr = Module._librosa_features_data(result, feature)
            if (!dataPtr) {
                features.push(null)
                continue
            }
            const numFrames = Module._librosa_features_num_frames(
                result,
                feature
            )
            const numBins = Module._librosa_features_num_bins(result, feature)
            features.push({
                numFrames,
                numBins,
                values: Module.HEAPF32.slice(
                    dataPtr >> 2,
                    (dataPtr >> 2) + numFrames * numBins
                ),
            })
        }
        return {
            stftFrames: Module._librosa_features_stft_frames(result),
            features,
        }
    } finally {
        if (result) Module._librosa_features_free(result)
        Module._free(samplesPtr)
        Module._free(paramsPtr)
    }
}
