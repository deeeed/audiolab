import { Buffer } from 'buffer'
import * as FileSystem from 'expo-file-system/legacy'
import { Platform } from 'react-native'

import { decodeFlac, encodeWav } from './flac'
import { sha256 } from './sha256'
import { MANIFEST, type SttClip, type SttEngineInfo, type SttModelFile } from './suite'

export interface PreparedClip {
    clip: SttClip
    samples: Float32Array
    /** WAV file for engines that read files. Null on web. */
    path: string | null
}

const documents = FileSystem.documentDirectory ?? ''
const clipFolder = `${documents}stt-benchmark/clips/`

function sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms))
}

async function fetchRetrying(url: string, signal?: AbortSignal): Promise<Response> {
    for (let attempt = 1; ; attempt += 1) {
        const response = await fetch(url, { signal }).catch((error: unknown) => {
            if (signal?.aborted || attempt === 5) throw error
            return null
        })
        if (response?.ok) return response
        // Hugging Face limits how fast one address may ask.
        const canRetry = !response || response.status === 429 || response.status >= 500
        if (!canRetry || attempt === 5) throw new Error(`${url.split('?')[0]} answered ${response?.status ?? 'nothing'}`)
        await sleep(2000 * attempt)
    }
}

async function downloadClip(clip: SttClip, clipsUrl: string | undefined, signal?: AbortSignal): Promise<Uint8Array> {
    if (clipsUrl) {
        const response = await fetchRetrying(`${clipsUrl.replace(/\/$/, '')}/${clip.id}.wav`, signal)
        return new Uint8Array(await response.arrayBuffer())
    }
    const { hf_dataset, hf_config, hf_split } = MANIFEST.source
    const query = `dataset=${hf_dataset}&config=${hf_config}&split=${hf_split}&offset=${clip.hf_row}&length=1`
    const response = await fetchRetrying(`https://datasets-server.huggingface.co/rows?${query}`, signal)
    const body = (await response.json()) as { rows: { row: { audio: { src: string }[] } }[] }
    const flac = await fetchRetrying(body.rows[0].row.audio[0].src, signal)
    return encodeWav(decodeFlac(new Uint8Array(await flac.arrayBuffer())))
}

function toSamples(wav: Uint8Array): Float32Array {
    const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength)
    return Float32Array.from({ length: (wav.length - 44) / 2 }, (_, index) => view.getInt16(44 + index * 2, true) / 32768)
}

/** Downloads a clip once and checks it against the pinned checksum. */
export async function prepareClip(clip: SttClip, clipsUrl?: string, signal?: AbortSignal): Promise<PreparedClip> {
    const path = Platform.OS === 'web' ? null : `${clipFolder}${clip.id}.wav`
    if (path && (await FileSystem.getInfoAsync(path)).exists) {
        const stored = new Uint8Array(
            Buffer.from(await FileSystem.readAsStringAsync(path, { encoding: 'base64' }), 'base64'),
        )
        if (sha256(stored) === clip.wav_sha256) return { clip, samples: toSamples(stored), path }
    }
    const wav = await downloadClip(clip, clipsUrl, signal)
    if (sha256(wav) !== clip.wav_sha256) throw new Error(`Clip ${clip.id} differs from the pinned audio`)
    if (path) {
        await FileSystem.makeDirectoryAsync(clipFolder, { intermediates: true })
        await FileSystem.writeAsStringAsync(path, Buffer.from(wav).toString('base64'), { encoding: 'base64' })
    }
    return { clip, samples: toSamples(wav), path }
}

/** Where a model lives. Moonshine and Whisper share the folders of the older benchmark screen. */
export function modelFolder(engine: SttEngineInfo): string {
    if (engine.family === 'Moonshine') return `${documents}moonshine-models/moonshine-${engine.model.directory}/`
    if (engine.family === 'Whisper') return `${documents}whisper-models/`
    return `${documents}stt-benchmark/models/${engine.model.directory}/`
}

/** The name on disk. Packed files stay packed; TinyASR unpacks them itself. */
export function localName(file: SttModelFile): string {
    return file.packed_md5 ? `${file.name}.gz` : file.name
}

export async function downloadModel(engine: SttEngineInfo, onStatus: (message: string) => void): Promise<void> {
    const folder = modelFolder(engine)
    await FileSystem.makeDirectoryAsync(folder, { intermediates: true })
    for (const file of engine.model.files) {
        const path = folder + localName(file)
        const md5 = file.packed_md5 ?? file.md5
        const stored = await FileSystem.getInfoAsync(path, { md5: true })
        if (stored.exists && stored.md5 === md5) continue
        const task = FileSystem.createDownloadResumable(file.url, path, {}, (progress) => {
            const percent = Math.round((100 * progress.totalBytesWritten) / (file.packed_bytes ?? file.bytes))
            onStatus(`Downloading ${engine.name}: ${file.name} ${percent}%`)
        })
        await task.downloadAsync()
        const downloaded = await FileSystem.getInfoAsync(path, { md5: true })
        if (!downloaded.exists || downloaded.md5 !== md5) {
            await FileSystem.deleteAsync(path, { idempotent: true })
            throw new Error(`${file.name} differs from the pinned model file`)
        }
    }
}

/** Web: the bytes of a model file, checked against the pinned checksum. */
export async function fetchModelFile(file: SttModelFile): Promise<Uint8Array<ArrayBuffer>> {
    const bytes = new Uint8Array(await (await fetchRetrying(file.url)).arrayBuffer())
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
    const hex = Array.from(hash, (value) => value.toString(16).padStart(2, '0')).join('')
    if (hex !== (file.packed_sha256 ?? file.sha256)) throw new Error(`${file.name} differs from the pinned model file`)
    return bytes
}
