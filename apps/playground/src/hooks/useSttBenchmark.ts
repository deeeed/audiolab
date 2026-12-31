import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import * as Clipboard from 'expo-clipboard'
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake'
import * as FileSystem from 'expo-file-system/legacy'
import * as Sharing from 'expo-sharing'
import { Platform } from 'react-native'

import { reduceProgress, startProgress, type RunProgress } from '../sttBenchmark/progress'
import { runBenchmark, type EngineSummary, type RawReceipt } from '../sttBenchmark/runner'
import { shareText } from '../sttBenchmark/share'
import { enginesFor } from '../sttBenchmark/suite'

const KEEP_AWAKE_TAG = 'stt-benchmark'

export interface RunSettings {
    engineIds: string[]
    clipCount: number
    live: boolean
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
                for (const url of [settings.clipsUrl, settings.collectUrl]) {
                    if (url && !isLocalUrl(url)) throw new Error('clipsUrl and collect must be local addresses')
                }
                // Browsers refuse this in low power mode, and some do not have it. The benchmark runs without it.
                await activateKeepAwakeAsync(KEEP_AWAKE_TAG).catch(() => undefined)
                await runBenchmark({
                    engines: chosen,
                    clipCount: settings.clipCount,
                    live: settings.live,
                    cooldownS: settings.cooldownS,
                    restFirst: settings.restFirst,
                    clipsUrl: settings.clipsUrl,
                    signal: abort.signal,
                    onProgress: (event) => setProgress((previous) => previous && reduceProgress(previous, event)),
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
        const name = device.tier === 'browser' ? device.os : `${device.name}, ${device.os} ${device.os_version}`
        return Clipboard.setStringAsync(shareText(name, file.clips.length, results)).catch(() => false)
    }, [summaries])

    return { cancel, copyResults, engines, error, exportReceipts, finishedRuns, progress, run, running, stopping, summaries }
}
