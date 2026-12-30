import * as Device from 'expo-device'
import { Platform } from 'react-native'

import moonshinePackage from '../../../../packages/moonshine.rn/package.json'
import sherpaPackage from '../../../../packages/sherpa-onnx.rn/package.json'
import tinyAsrPackage from '../../../../packages/tinyasr.rn/package.json'
import { BenchMetrics } from '../../modules/bench-metrics/src'
import whisperVersion from '../../node_modules/whisper.rn/src/version.json'
import whisperPackage from '../../node_modules/whisper.rn/package.json'
import { loadEngine, type FileResult, type LiveResult, type LoadedEngine } from './engines'
import { downloadModel, prepareClip, type PreparedClip } from './files'
import { countWordErrors, MANIFEST, MANIFEST_SHA256, pickClips, type SttClip, type SttEngineInfo } from './suite'

type ClipRow = { id: string; wav_sha256: string } & FileResult & Partial<LiveResult>

interface Reading {
    thermal: string | null
    battery: { level_percent: number | null; charging: boolean | null; celsius: number | null }
}

/** What the app exports. benchmarks/stt/stt.py turns it into a scored receipt. */
export interface RawReceipt {
    schema_version: 'stt-receipt-v1'
    stage: 'raw'
    created_at: string
    suite: { manifest_id: string; manifest_sha256: string }
    engine: {
        id: string
        package_version: string
        runtime: string
        accelerator: 'cpu'
        threads: number | null
        fresh_instance_per_clip: boolean
        segmentation: string
        options: SttEngineInfo['options'] | null
    }
    binary: null
    device: {
        tier: 'phone' | 'browser' | 'simulator'
        slug: string
        name: string
        model: string | null
        soc: string | null
        os: string
        os_version: string
    }
    build: { commit: string | null; dirty: boolean; release: boolean }
    conditions: {
        cooldown_s: number
        load_avg_1m: null
        cpu_count: number | null
        before: Reading
        after: Reading
    }
    cold_load_ms: number
    memory: {
        metric: string | null
        baseline_mib: number | null
        file_peak_mib: number | null
        live_peak_mib: number | null
    }
    file: { clips: ClipRow[] }
    live: { clips: ClipRow[] } | null
}

export interface EngineSummary {
    engineId: string
    engineName: string
    /** Null after an error. */
    receipt: RawReceipt | null
    previewWer: number | null
    fileSpeed: number | null
    liveSpeed: number | null
    error: string | null
}

export interface RunOptions {
    engines: SttEngineInfo[]
    clipCount: number
    live: boolean
    cooldownS: number
    /** Folder of WAV files, for runs beside a computer. Without it, clips come from Hugging Face. */
    clipsUrl?: string
    signal: AbortSignal
    onStatus: (message: string) => void
    onSummary: (summary: EngineSummary) => void
}

const MIB = 1024 * 1024

function round(value: number, digits = 1): number {
    return Number(value.toFixed(digits))
}

function engineVersion(engine: SttEngineInfo): { package_version: string; runtime: string } {
    switch (engine.family) {
        case 'TinyASR':
            return {
                package_version: tinyAsrPackage.version,
                runtime: `tinyasr ${tinyAsrPackage.tinyasrCommit.slice(0, 12)}`,
            }
        case 'Moonshine':
            return {
                package_version: moonshinePackage.version,
                runtime:
                    Platform.OS === 'web'
                        ? `onnxruntime-web ${moonshinePackage.dependencies['onnxruntime-web'].replace(/^\D*/, '')}`
                        : `moonshine ${moonshinePackage.moonshineVersion}`,
            }
        case 'Whisper':
            return { package_version: whisperPackage.version, runtime: `whisper.cpp ${whisperVersion.version}` }
        default:
            return { package_version: sherpaPackage.version, runtime: `sherpa-onnx ${sherpaPackage.sherpaOnnxVersion}` }
    }
}

function describeDevice(soc: string | null): RawReceipt['device'] {
    const slug = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
    if (Platform.OS === 'web') {
        const chrome = /Chrome\/(\d+)/.exec(navigator.userAgent)
        const browser = chrome ? `Chrome ${chrome[1]}` : 'Browser'
        const os = /Mac OS X|Windows|Android|Linux|iPhone|iPad/.exec(navigator.userAgent)?.[0] ?? 'unknown'
        return { tier: 'browser', slug: slug(browser), name: browser, model: null, soc: null, os: `${browser} on ${os}`, os_version: chrome?.[1] ?? 'unknown' }
    }
    // Device.deviceName is the owner's name for the phone, so it stays out.
    const name = Device.modelName ?? 'Unknown phone'
    return {
        tier: Device.isDevice ? 'phone' : 'simulator',
        slug: slug(name),
        name,
        model: Device.modelId ?? null,
        soc,
        os: Device.osName ?? Platform.OS,
        os_version: Device.osVersion ?? 'unknown',
    }
}

async function read(): Promise<{ reading: Reading; memoryMib: number | null; metric: string | null; soc: string | null; cpuCount: number | null }> {
    const now = await BenchMetrics?.read()
    return {
        reading: {
            thermal: now?.thermal ?? null,
            battery: {
                level_percent: now?.batteryPercent ?? null,
                charging: now?.charging ?? null,
                celsius: now?.batteryCelsius ?? null,
            },
        },
        memoryMib: now ? round(now.memoryBytes / MIB) : null,
        metric: now?.memoryMetric ?? null,
        soc: now?.soc ?? null,
        cpuCount: now?.cpuCount ?? (Platform.OS === 'web' ? navigator.hardwareConcurrency : null),
    }
}

async function withPeak<T>(run: () => Promise<T>): Promise<{ value: T; peakMib: number | null }> {
    await BenchMetrics?.startPeak()
    let peak: number | undefined
    let value: T
    try {
        value = await run()
    } finally {
        peak = await BenchMetrics?.stopPeak()
    }
    return { value, peakMib: peak === undefined ? null : round(peak / MIB) }
}

function stopIfAborted(signal: AbortSignal): void {
    if (signal.aborted) throw new Error('Cancelled')
}

async function cooldown(seconds: number, options: RunOptions): Promise<void> {
    for (let left = seconds; left > 0; left -= 1) {
        stopIfAborted(options.signal)
        options.onStatus(`Cooling down, ${left} s left`)
        await new Promise((resolve) => setTimeout(resolve, 1000))
    }
}

export function speedOf(rows: ClipRow[]): number {
    const seconds = new Map(MANIFEST.clips.map((clip) => [clip.id, clip.duration_s]))
    const audio = rows.reduce((sum, row) => sum + (seconds.get(row.id) ?? 0), 0)
    return audio / (rows.reduce((sum, row) => sum + row.wall_ms, 0) / 1000)
}

export function previewWer(rows: ClipRow[]): number {
    const references = new Map(MANIFEST.clips.map((clip) => [clip.id, clip.reference]))
    let errors = 0
    let total = 0
    for (const row of rows) {
        const result = countWordErrors(references.get(row.id) ?? '', row.text)
        errors += result.errors
        total += result.words
    }
    return errors / total
}

async function runClips(
    label: string,
    clips: SttClip[],
    options: RunOptions,
    transcribe: (clip: PreparedClip) => Promise<FileResult>,
): Promise<ClipRow[]> {
    const rows: ClipRow[] = []
    for (const clip of clips) {
        stopIfAborted(options.signal)
        options.onStatus(`${label}: clip ${rows.length + 1} of ${clips.length}`)
        const result = await transcribe(await prepareClip(clip, options.clipsUrl, options.signal))
        rows.push({ id: clip.id, wav_sha256: clip.wav_sha256, ...result, wall_ms: round(result.wall_ms, 2) })
    }
    return rows
}

async function runEngine(engine: SttEngineInfo, clips: SttClip[], options: RunOptions): Promise<RawReceipt> {
    if (Platform.OS !== 'web') await downloadModel(engine, options.onStatus)
    stopIfAborted(options.signal)
    await cooldown(options.cooldownS, options)

    const before = await read()
    const liveIds = new Set(MANIFEST.live_clip_ids)
    let loaded: LoadedEngine | undefined
    try {
        options.onStatus(`${engine.name}: loading`)
        const file = await withPeak(async () => {
            loaded = await loadEngine(engine)
            return { engine: loaded, rows: await runClips(engine.name, clips, options, loaded.file) }
        })
        const { live: transcribeLive, loadMs, threads } = file.value.engine
        const liveClips = clips.filter((clip) => liveIds.has(clip.id))
        const live =
            options.live && transcribeLive && liveClips.length > 0
                ? await withPeak(() => runClips(`${engine.name}, live`, liveClips, options, transcribeLive))
                : null
        const after = await read()
        return {
            schema_version: 'stt-receipt-v1',
            stage: 'raw',
            created_at: new Date().toISOString(),
            suite: { manifest_id: MANIFEST.manifest_id, manifest_sha256: MANIFEST_SHA256 },
            engine: {
                id: engine.id,
                ...engineVersion(engine),
                accelerator: 'cpu',
                threads,
                fresh_instance_per_clip: engine.family === 'Moonshine' && Platform.OS !== 'web',
                segmentation: engine.segmentation,
                options: engine.options ?? null,
            },
            binary: null,
            device: describeDevice(before.soc),
            build: {
                commit: process.env.EXPO_PUBLIC_GIT_COMMIT ?? null,
                dirty: process.env.EXPO_PUBLIC_GIT_DIRTY !== '0',
                release: !__DEV__,
            },
            conditions: {
                cooldown_s: options.cooldownS,
                load_avg_1m: null,
                cpu_count: before.cpuCount,
                before: before.reading,
                after: after.reading,
            },
            cold_load_ms: round(loadMs),
            memory: {
                metric: before.metric,
                baseline_mib: before.memoryMib,
                file_peak_mib: file.peakMib,
                live_peak_mib: live?.peakMib ?? null,
            },
            file: { clips: file.value.rows },
            live: live ? { clips: live.value } : null,
        }
    } finally {
        await loaded?.release()
    }
}

/** Runs the engines one after another. A failing engine does not stop the others. */
export async function runBenchmark(options: RunOptions): Promise<void> {
    const clips = pickClips(options.clipCount)
    // Everything is on the device before the first measurement, so no download warms it up later.
    for (const [index, clip] of clips.entries()) {
        stopIfAborted(options.signal)
        options.onStatus(`Checking audio ${index + 1} of ${clips.length}`)
        await prepareClip(clip, options.clipsUrl, options.signal)
    }
    for (const engine of options.engines) {
        const base = { engineId: engine.id, engineName: engine.name }
        try {
            const receipt = await runEngine(engine, clips, options)
            options.onSummary({
                ...base,
                receipt,
                previewWer: previewWer(receipt.file.clips),
                fileSpeed: speedOf(receipt.file.clips),
                liveSpeed: receipt.live ? speedOf(receipt.live.clips) : null,
                error: null,
            })
        } catch (error) {
            stopIfAborted(options.signal)
            const message = error instanceof Error ? error.message : String(error)
            options.onSummary({ ...base, receipt: null, previewWer: null, fileSpeed: null, liveSpeed: null, error: message })
        }
    }
}
