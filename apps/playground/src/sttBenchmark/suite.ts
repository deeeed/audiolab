// The clip list and the engine list are the ones benchmarks/stt scores against.
import engineList from '../../../../benchmarks/stt/engines.json'
import manifestJson from '../../../../benchmarks/stt/manifest.json'

export type SttPlatform = 'ios' | 'android' | 'web'

export interface SttModelFile {
    name: string
    url: string
    bytes: number
    sha256: string
    md5: string
    /** Set when `url` is a gzip file: these describe the download, the others the unpacked file. */
    packed_bytes?: number
    packed_sha256?: string
    packed_md5?: string
}

export interface SttEngineInfo {
    id: string
    name: string
    family: string
    package: string
    streaming: boolean
    /** How the engine cuts the audio: default-VAD, built-in VAD or whole-clip. */
    segmentation: string
    options?: { vad_threshold: number; vad_max_segment_s: number }
    platforms: string[]
    model: {
        name: string
        quantization: string
        languages: string[]
        directory: string
        entry?: string
        /** Sherpa-ONNX: how the model decodes, when it takes whole clips. */
        type?: string
        files: SttModelFile[]
    }
}

export interface SttClip {
    id: string
    duration_s: number
    wav_sha256: string
    hf_row: number
    reference: string
}

export const MANIFEST: {
    manifest_id: string
    live_clip_ids: string[]
    clips: SttClip[]
    source: { hf_dataset: string; hf_config: string; hf_split: string }
} = manifestJson

/** Hash of manifest.json itself, which the app only sees parsed. A test keeps it right. */
export const MANIFEST_SHA256 = engineList.manifest_sha256

export const ENGINES: SttEngineInfo[] = engineList.engines

export function enginesFor(platform: string): SttEngineInfo[] {
    return ENGINES.filter((engine) => engine.platforms.includes(platform))
}

/** Size of the download, which is smaller than the model for a gzip file. */
export function downloadBytes(engine: SttEngineInfo): number {
    return engine.model.files.reduce((sum, file) => sum + (file.packed_bytes ?? file.bytes), 0)
}

/** Evenly spread, so a short run still covers many speakers. */
export function pickClips(count: number): SttClip[] {
    const step = MANIFEST.clips.length / Math.min(count, MANIFEST.clips.length)
    return Array.from({ length: Math.min(count, MANIFEST.clips.length) }, (_, index) => MANIFEST.clips[Math.floor(index * step)])
}

function words(text: string): string[] {
    return text
        .toLowerCase()
        .replace(/[^\p{L}\p{N}'\s]/gu, ' ')
        .split(/\s+/)
        .filter(Boolean)
}

/** Word errors against the reference. Simpler than the published scorer, so the app calls it a preview. */
export function countWordErrors(reference: string, hypothesis: string): { errors: number; words: number } {
    const expected = words(reference)
    const heard = words(hypothesis)
    let row = heard.map((_, index) => index + 1)
    row.unshift(0)
    expected.forEach((word, index) => {
        const next = [index + 1]
        heard.forEach((candidate, column) => {
            next.push(Math.min(row[column] + (candidate === word ? 0 : 1), row[column + 1] + 1, next[column] + 1))
        })
        row = next
    })
    return { errors: row[heard.length], words: expected.length }
}
