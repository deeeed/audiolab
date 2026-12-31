import { Buffer } from 'buffer'
import * as FileSystem from 'expo-file-system/legacy'
import { Platform } from 'react-native'

import { decodeFlac, encodeWav } from './flac'
import { sha256 } from './sha256'
import { downloadBytes, MANIFEST, type SttClip, type SttEngineInfo, type SttModelFile } from './suite'

export interface PreparedClip {
    clip: SttClip
    samples: Float32Array
    /** WAV file for engines that read files. Null on web. */
    path: string | null
}

const documents = FileSystem.documentDirectory ?? ''
const clipFolder = `${documents}stt-benchmark/clips/`

/** Ends early when the run is cancelled. */
function sleep(ms: number, signal?: AbortSignal): Promise<void> {
    if (signal?.aborted) return Promise.resolve()
    return new Promise((resolve) => {
        const end = () => {
            clearTimeout(timer)
            signal?.removeEventListener('abort', end)
            resolve()
        }
        const timer = setTimeout(end, ms)
        signal?.addEventListener('abort', end)
    })
}

async function fetchRetrying(url: string, signal?: AbortSignal): Promise<Response> {
    for (let attempt = 1; ; attempt += 1) {
        const response = await fetch(url, { signal }).catch((error: unknown) => {
            if (signal?.aborted) throw error
            return null
        })
        if (response?.ok) return response
        // Hugging Face limits how fast one address may ask.
        const attempts = !response ? 3 : response.status === 429 || response.status >= 500 ? 5 : 1
        if (attempt >= attempts) {
            const { host } = new URL(url)
            throw new Error(
                response
                    ? `The download failed: ${host} answered ${response.status}. Try again in a minute.`
                    : `The download failed: no answer from ${host}. Check the connection and try again.`,
            )
        }
        await sleep(2000 * attempt, signal)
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

// Browsers have no documents folder. Memory serves one visit, and the browser's cache the next ones.
const WEB_CACHE = 'stt-benchmark-v1'
const webClips = new Map<string, Uint8Array>()

/** Web: the bytes of a model by checksum. Empty on phones, which read the files from disk. */
export type ModelBytes = Map<string, Uint8Array<ArrayBuffer>>

/** Private windows and full disks refuse the cache. Then the file is downloaded again next time. */
async function readWebCache(url: string): Promise<Uint8Array<ArrayBuffer> | null> {
    try {
        const stored = await (await caches.open(WEB_CACHE)).match(url)
        return stored ? new Uint8Array(await stored.arrayBuffer()) : null
    } catch {
        return null
    }
}

async function writeWebCache(url: string, bytes: Uint8Array<ArrayBuffer>): Promise<void> {
    try {
        await (await caches.open(WEB_CACHE)).put(url, new Response(bytes))
    } catch {
        // See readWebCache.
    }
}

async function prepareWebClip(clip: SttClip, clipsUrl?: string, signal?: AbortSignal): Promise<PreparedClip> {
    let wav = webClips.get(clip.id)
    if (!wav) {
        const key = `${window.location.origin}/stt-benchmark-clips/${clip.id}.wav`
        const stored = await readWebCache(key)
        if (stored && sha256(stored) === clip.wav_sha256) {
            wav = stored
        } else {
            const fresh = new Uint8Array(await downloadClip(clip, clipsUrl, signal))
            if (sha256(fresh) !== clip.wav_sha256) throw new Error(`Clip ${clip.id} differs from the pinned audio`)
            await writeWebCache(key, fresh)
            wav = fresh
        }
        webClips.set(clip.id, wav)
    }
    return { clip, samples: toSamples(wav), path: null }
}

/** Downloads a clip once and checks it against the pinned checksum. */
export async function prepareClip(clip: SttClip, clipsUrl?: string, signal?: AbortSignal): Promise<PreparedClip> {
    if (Platform.OS === 'web') return prepareWebClip(clip, clipsUrl, signal)
    const path = `${clipFolder}${clip.id}.wav`
    if ((await FileSystem.getInfoAsync(path)).exists) {
        const stored = new Uint8Array(
            Buffer.from(await FileSystem.readAsStringAsync(path, { encoding: 'base64' }), 'base64'),
        )
        if (sha256(stored) === clip.wav_sha256) return { clip, samples: toSamples(stored), path }
    }
    const wav = await downloadClip(clip, clipsUrl, signal)
    if (sha256(wav) !== clip.wav_sha256) throw new Error(`Clip ${clip.id} differs from the pinned audio`)
    await FileSystem.makeDirectoryAsync(clipFolder, { intermediates: true })
    await FileSystem.writeAsStringAsync(path, Buffer.from(wav).toString('base64'), { encoding: 'base64' })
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

type OnBytes = (done: number, total: number) => void

/** Gets the model files that are missing. `onBytes` counts all files together, also the ones already here. */
export async function downloadModel(engine: SttEngineInfo, onBytes: OnBytes, signal?: AbortSignal): Promise<ModelBytes> {
    const bytes: ModelBytes = new Map()
    const total = downloadBytes(engine)
    let before = 0
    onBytes(0, total)
    for (const file of engine.model.files) {
        const size = file.packed_bytes ?? file.bytes
        const onFileBytes = (done: number) => onBytes(before + Math.min(done, size), total)
        if (Platform.OS === 'web') bytes.set(file.sha256, await fetchModelFile(file, onFileBytes, signal))
        else await downloadNativeFile(engine, file, onFileBytes, signal)
        before += size
        onBytes(before, total)
    }
    return bytes
}

async function downloadNativeFile(
    engine: SttEngineInfo,
    file: SttModelFile,
    onBytes: (bytes: number) => void,
    signal?: AbortSignal,
): Promise<void> {
    const folder = modelFolder(engine)
    await FileSystem.makeDirectoryAsync(folder, { intermediates: true })
    const path = folder + localName(file)
    const md5 = file.packed_md5 ?? file.md5
    const stored = await FileSystem.getInfoAsync(path, { md5: true })
    if (stored.exists && stored.md5 === md5) return
    if (signal?.aborted) throw new Error('Cancelled')
    const task = FileSystem.createDownloadResumable(file.url, path, {}, (progress) => onBytes(progress.totalBytesWritten))
    const stop = () => void task.cancelAsync().catch(() => undefined)
    signal?.addEventListener('abort', stop)
    try {
        await task.downloadAsync()
    } finally {
        signal?.removeEventListener('abort', stop)
    }
    const downloaded = await FileSystem.getInfoAsync(path, { md5: true })
    if (!downloaded.exists || downloaded.md5 !== md5) {
        await FileSystem.deleteAsync(path, { idempotent: true })
        throw new Error(signal?.aborted ? 'Cancelled' : `${file.name} differs from the pinned model file`)
    }
}

async function matches(file: SttModelFile, bytes: Uint8Array<ArrayBuffer>): Promise<boolean> {
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
    const hex = Array.from(hash, (value) => value.toString(16).padStart(2, '0')).join('')
    return hex === (file.packed_sha256 ?? file.sha256)
}

async function readBody(response: Response, onBytes: (bytes: number) => void): Promise<Uint8Array<ArrayBuffer>> {
    if (!response.body) return new Uint8Array(await response.arrayBuffer())
    const reader = response.body.getReader()
    const chunks: Uint8Array<ArrayBuffer>[] = []
    let size = 0
    let reportedAt = 0
    for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        chunks.push(value)
        size += value.length
        if (performance.now() - reportedAt > 100) {
            reportedAt = performance.now()
            onBytes(size)
        }
    }
    return new Uint8Array(await new Blob(chunks).arrayBuffer())
}

/** Web: the bytes of a model file, checked against the pinned checksum. */
async function fetchModelFile(
    file: SttModelFile,
    onBytes: (bytes: number) => void,
    signal?: AbortSignal,
): Promise<Uint8Array<ArrayBuffer>> {
    const stored = await readWebCache(file.url)
    if (stored && (await matches(file, stored))) return stored
    const bytes = await readBody(await fetchRetrying(file.url, signal), onBytes)
    if (!(await matches(file, bytes))) throw new Error(`${file.name} differs from the pinned model file`)
    await writeWebCache(file.url, bytes)
    return bytes
}

/** Web: hands over the bytes of one file, so they are not kept twice. */
export function takeModelFile(model: ModelBytes, file: SttModelFile): Uint8Array<ArrayBuffer> {
    const bytes = model.get(file.sha256)
    if (!bytes) throw new Error(`${file.name} is not downloaded`)
    model.delete(file.sha256)
    return bytes
}
