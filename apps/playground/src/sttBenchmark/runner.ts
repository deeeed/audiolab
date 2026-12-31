import * as Device from 'expo-device'
import { Platform } from 'react-native'

import moonshinePackage from '../../../../packages/moonshine.rn/package.json'
import sherpaPackage from '../../../../packages/sherpa-onnx.rn/package.json'
import tinyAsrPackage from '../../../../packages/tinyasr.rn/package.json'
import { BenchMetrics } from '../../modules/bench-metrics/src'
import whisperVersion from '../../node_modules/whisper.rn/src/version.json'
import whisperPackage from '../../node_modules/whisper.rn/package.json'
import { cooldown, START_SIGNAL, stopIfAborted } from './cooldown'
import { loadEngine, type LoadedEngine } from './engines'
import { downloadModel, prepareClip, type PreparedClip } from './files'
import type { FileResult, LiveResult } from './liveClock'
import type { ProgressEvent, StepId } from './progress'
import { describeBrowser } from './share'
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
    /** Rest before every engine, so one does not start on a phone the last one warmed up. */
    cooldownS: number
    /** Also rest before the first engine, for results that get published. */
    restFirst: boolean
    /** Folder of WAV files, for runs beside a computer. Without it, clips come from Hugging Face. */
    clipsUrl?: string
    signal: AbortSignal
    onProgress: (event: ProgressEvent) => void
    onSummary: (summary: EngineSummary) => void
}

const MIB = 1024 * 1024
const SCREEN_UPDATE_MS = 30
const PARALLEL_CLIPS = 3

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

export function describeDevice(soc: string | null): RawReceipt['device'] {
    const slug = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
    if (Platform.OS === 'web') {
        const { name, version, os } = describeBrowser(navigator.userAgent)
        return { tier: 'browser', slug: slug(name), name, model: null, soc: null, os: `${name} on ${os}`, os_version: version }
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
    engineId: string,
    step: 'file' | 'live',
    clips: SttClip[],
    options: RunOptions,
    transcribe: (clip: PreparedClip) => Promise<FileResult>,
): Promise<ClipRow[]> {
    const rows: ClipRow[] = []
    let errors = 0
    let words = 0
    options.onProgress({ type: 'step', engineId, step, done: 0, total: clips.length })
    for (const clip of clips) {
        stopIfAborted(options.signal)
        const prepared = await prepareClip(clip, options.clipsUrl, options.signal)
        // Lets the screen draw the last clip first, so drawing does not count as engine time.
        await new Promise((resolve) => setTimeout(resolve, SCREEN_UPDATE_MS))
        const result = await transcribe(prepared)
        rows.push({ id: clip.id, wav_sha256: clip.wav_sha256, ...result, wall_ms: round(result.wall_ms, 2) })
        const score = countWordErrors(clip.reference, result.text)
        errors += score.errors
        words += score.words
        options.onProgress({
            type: 'clip',
            engineId,
            step,
            done: rows.length,
            total: clips.length,
            text: result.text,
            wordErrors: errors / words,
            speed: speedOf(rows),
        })
    }
    return rows
}

async function runEngine(
    engine: SttEngineInfo,
    clips: SttClip[],
    restS: number,
    options: RunOptions,
): Promise<RawReceipt> {
    const report = (step: StepId, done: number, total: number) =>
        options.onProgress({ type: 'step', engineId: engine.id, step, done, total })
    const modelBytes = await downloadModel(engine, (done, total) => report('download', done, total), options.signal)
    stopIfAborted(options.signal)
    await cooldown(
        restS,
        { signal: options.signal, onTick: (left) => report('rest', restS - left, restS) },
        () => console.log(START_SIGNAL, engine.id),
    )

    const before = await read()
    const liveIds = new Set(MANIFEST.live_clip_ids)
    let loaded: LoadedEngine | undefined
    try {
        report('load', 0, 1)
        const file = await withPeak(async () => {
            loaded = await loadEngine(engine, modelBytes)
            return { engine: loaded, rows: await runClips(engine.id, 'file', clips, options, loaded.file) }
        })
        const { live: transcribeLive, loadMs, threads } = file.value.engine
        const liveClips = clips.filter((clip) => liveIds.has(clip.id))
        const live =
            options.live && transcribeLive && liveClips.length > 0
                ? await withPeak(() => runClips(engine.id, 'live', liveClips, options, transcribeLive))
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
                cooldown_s: restS,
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

export async function prepareClips(
    clips: SttClip[],
    options: Pick<RunOptions, 'clipsUrl' | 'signal' | 'onProgress'>,
): Promise<void> {
    stopIfAborted(options.signal)
    let next = 0
    let done = 0
    // One failed clip stops the others, and nothing is left running that could report into the next run.
    const abort = new AbortController()
    const stop = () => abort.abort()
    options.signal.addEventListener('abort', stop)
    const work = async () => {
        try {
            while (next < clips.length) {
                stopIfAborted(abort.signal)
                const clip = clips[next++]
                await prepareClip(clip, options.clipsUrl, abort.signal)
                stopIfAborted(abort.signal)
                options.onProgress({ type: 'audio', done: ++done, total: clips.length })
            }
        } catch (error) {
            // Only the first failure says what went wrong. The others are the result of this abort.
            const isFirst = !abort.signal.aborted
            stop()
            if (isFirst) throw error
        }
    }
    try {
        const results = await Promise.allSettled(Array.from({ length: PARALLEL_CLIPS }, work))
        const failure = results.find((result) => result.status === 'rejected')
        if (failure) throw failure.reason
        stopIfAborted(options.signal)
    } finally {
        options.signal.removeEventListener('abort', stop)
    }
}

/** Runs the engines one after another. A failing engine does not stop the others. */
export async function runBenchmark(options: RunOptions): Promise<void> {
    const clips = pickClips(options.clipCount)
    // Everything is on the device before the first measurement, so no download warms it up later.
    await prepareClips(clips, options)
    for (const [index, engine] of options.engines.entries()) {
        const base = { engineId: engine.id, engineName: engine.name }
        try {
            const receipt = await runEngine(engine, clips, index > 0 || options.restFirst ? options.cooldownS : 0, options)
            options.onSummary({
                ...base,
                receipt,
                previewWer: previewWer(receipt.file.clips),
                fileSpeed: speedOf(receipt.file.clips),
                liveSpeed: receipt.live ? speedOf(receipt.live.clips) : null,
                error: null,
            })
            options.onProgress({ type: 'finished', engineId: engine.id, failed: false })
        } catch (error) {
            stopIfAborted(options.signal)
            const message = error instanceof Error ? error.message : String(error)
            options.onSummary({ ...base, receipt: null, previewWer: null, fileSpeed: null, liveSpeed: null, error: message })
            options.onProgress({ type: 'finished', engineId: engine.id, failed: true })
        }
    }
}
