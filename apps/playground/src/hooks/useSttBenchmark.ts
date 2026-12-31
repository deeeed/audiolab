import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import * as Clipboard from 'expo-clipboard'
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake'
import * as FileSystem from 'expo-file-system/legacy'
import * as Sharing from 'expo-sharing'
import { Platform } from 'react-native'

import { runLiveBenchmark, type Caption, type LiveSummary } from '../sttBenchmark/live'
import { reduceProgress, startProgress, type ProgressEvent, type RunProgress } from '../sttBenchmark/progress'
import { describeDevice, runBenchmark, type EngineSummary, type RawReceipt } from '../sttBenchmark/runner'
import { shareLiveText, shareText } from '../sttBenchmark/share'
import { enginesFor } from '../sttBenchmark/suite'

const KEEP_AWAKE_TAG = 'stt-benchmark'

export type RunMode = 'recordings' | 'live'

function deviceName(device: RawReceipt['device']): string {
    return device.tier === 'browser' ? device.os : `${device.name}, ${device.os} ${device.os_version}`
}

export interface RunSettings {
    /** `recordings` measures how fast an engine can go. `live` plays the audio at the speed of speech. */
    mode: RunMode
    engineIds: string[]
    clipCount: number
    /** Recordings mode: also stream them, as fast as the engine can. */
    live: boolean
    /** Live mode: play the recordings out loud. */
    sound: boolean
    cooldownS: number
    restFirst: boolean
    clipsUrl?: string
    /** Address of `stt.py serve`, which stores each receipt as it is finished. */
    collectUrl?: string
}

/** Receipts only go to a computer on the same desk, never to an address from a stranger's link. */
export function isLocalUrl(url: string): boolean {
    const host = /^http:\/\/([^/:]+)(?::\d+)?(?:\/|$)/.exec(url)?.[1]
    return !!host && /^(localhost|127\.0\.0\.1|10(\.\d{1,3}){3}|192\.168(\.\d{1,3}){2}|172\.(1[6-9]|2\d|3[01])(\.\d{1,3}){2})$/.test(host)
}

async function saveJson(name: string, content: string): Promise<void> {
    if (Platform.OS === 'web') {
        const url = URL.createObjectURL(new Blob([content], { type: 'application/json' }))
        const link = document.createElement('a')
        link.href = url
        link.download = name
        link.click()
        URL.revokeObjectURL(url)
        return
    }
    const path = `${FileSystem.cacheDirectory}${name}`
    await FileSystem.writeAsStringAsync(path, content)
    await Sharing.shareAsync(path, { mimeType: 'application/json', UTI: 'public.json' })
}

/** Keeps each finished receipt in the app's documents, so a crash later in a long run loses nothing. */
async function keepReceipt(receipt: RawReceipt): Promise<void> {
    if (Platform.OS === 'web') return
    const folder = `${FileSystem.documentDirectory}stt-benchmark/receipts/`
    await FileSystem.makeDirectoryAsync(folder, { intermediates: true })
    await FileSystem.writeAsStringAsync(`${folder}${receipt.engine.id}.raw.json`, JSON.stringify(receipt, null, 1))
}

export function useSttBenchmark() {
    const engines = useMemo(() => enginesFor(Platform.OS), [])
    const abortRef = useRef<AbortController | null>(null)
    const [running, setRunning] = useState(false)
    const [progress, setProgress] = useState<RunProgress | null>(null)
    const [stopping, setStopping] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const [summaries, setSummaries] = useState<EngineSummary[]>([])
    const [liveSummaries, setLiveSummaries] = useState<LiveSummary[]>([])
    const [caption, setCaption] = useState<Caption | null>(null)
    const [soundBlocked, setSoundBlocked] = useState(false)
    const [finishedRuns, setFinishedRuns] = useState(0)

    const cancel = useCallback(() => {
        abortRef.current?.abort()
        setStopping(true)
    }, [])
    useEffect(() => () => abortRef.current?.abort(), [])

    const run = useCallback(
        async (settings: RunSettings) => {
            if (abortRef.current) return
            const abort = new AbortController()
            abortRef.current = abort
            setRunning(true)
            setError(null)
            setSummaries([])
            setLiveSummaries([])
            setSoundBlocked(false)
            const chosen = engines.filter((engine) => settings.engineIds.includes(engine.id))
            setProgress(startProgress(chosen.map((engine) => engine.id), settings.clipCount))
            const uploads: Promise<void>[] = []
            const collect = async (url: string, receipt: RawReceipt) => {
                const response = await fetch(`${url.replace(/\/$/, '')}/receipts`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(receipt),
                })
                if (!response.ok) throw new Error(`The collector answered ${response.status}`)
            }
            try {
                if (chosen.length === 0) throw new Error('None of the chosen engines can run this test here')
                if (!Number.isInteger(settings.clipCount) || settings.clipCount < 1) throw new Error('The number of clips must be a whole number')
                for (const url of [settings.clipsUrl, settings.collectUrl]) {
                    if (url && !isLocalUrl(url)) throw new Error('clipsUrl and collect must be local addresses')
                }
                // Browsers refuse this in low power mode, and some do not have it. The benchmark runs without it.
                await activateKeepAwakeAsync(KEEP_AWAKE_TAG).catch(() => undefined)
                const shared = {
                    engines: chosen,
                    clipCount: settings.clipCount,
                    cooldownS: settings.cooldownS,
                    clipsUrl: settings.clipsUrl,
                    signal: abort.signal,
                    onProgress: (event: ProgressEvent) => setProgress((previous) => previous && reduceProgress(previous, event)),
                }
                if (settings.mode === 'live') {
                    await runLiveBenchmark({
                        ...shared,
                        sound: settings.sound,
                        onSoundError: () => setSoundBlocked(true),
                        onCaption: setCaption,
                        onSummary: (summary) => setLiveSummaries((previous) => [...previous, summary]),
                    })
                    return
                }
                await runBenchmark({
                    ...shared,
                    live: settings.live,
                    restFirst: settings.restFirst,
                    onSummary: (summary) => {
                        setSummaries((previous) => [...previous, summary])
                        if (!summary.receipt) return
                        uploads.push(keepReceipt(summary.receipt))
                        if (settings.collectUrl) uploads.push(collect(settings.collectUrl, summary.receipt))
                    },
                })
                await Promise.all(uploads)
            } catch (runError) {
                if (!abort.signal.aborted) setError(runError instanceof Error ? runError.message : String(runError))
            } finally {
                await Promise.allSettled(uploads)
                await deactivateKeepAwake(KEEP_AWAKE_TAG).catch(() => undefined)
                abortRef.current = null
                setProgress(null)
                setStopping(false)
                setRunning(false)
                setFinishedRuns((count) => count + 1)
            }
        },
        [engines],
    )

    const exportReceipts = useCallback(async () => {
        const receipts = summaries.flatMap((summary) => (summary.receipt ? [summary.receipt] : []))
        try {
            const stamp = new Date().toISOString().slice(0, 19).replace(/[^0-9]/g, '')
            await saveJson(`stt-benchmark-${stamp}.json`, JSON.stringify(receipts, null, 1))
        } catch (exportError) {
            setError(exportError instanceof Error ? exportError.message : String(exportError))
        }
    }, [summaries])

    /** Resolves to false when the browser refuses. */
    const copyResults = useCallback(async (): Promise<boolean> => {
        const results = summaries.flatMap(({ engineName, fileSpeed, previewWer, receipt }) =>
            receipt && fileSpeed !== null && previewWer !== null
                ? [{ engineName, receipt, speed: fileSpeed, wordErrors: previewWer }]
                : [],
        )
        if (results.length === 0) return false
        const { device, file } = results[0].receipt
        return Clipboard.setStringAsync(shareText(deviceName(device), file.clips.length, results)).catch(() => false)
    }, [summaries])

    const copyLiveResults = useCallback(async (): Promise<boolean> => {
        const results = liveSummaries.flatMap(({ engineName, figures }) => (figures ? [{ engineName, figures }] : []))
        if (results.length === 0) return false
        const clipCount = Math.max(...liveSummaries.map(({ clips }) => clips.length))
        return Clipboard.setStringAsync(shareLiveText(deviceName(describeDevice(null)), clipCount, results)).catch(() => false)
    }, [liveSummaries])

    return { cancel, caption, copyLiveResults, copyResults, liveSummaries, engines, error, exportReceipts, finishedRuns, progress, run, running, soundBlocked, stopping, summaries }
}
