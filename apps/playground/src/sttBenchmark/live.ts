import { cooldown, stopIfAborted } from './cooldown'
import { loadEngine } from './engines'
import { downloadModel, prepareClip } from './files'
import { liveFigures, scoreLiveClip, type LiveClipResult, type LiveFigures } from './liveStats'
import type { StepId } from './progress'
import { prepareClips, type RunOptions } from './runner'
import { openSound } from './sound'
import { MANIFEST, type SttClip, type SttEngineInfo } from './suite'

/** What the engine has written of the recording that is playing. */
export interface Caption {
    text: string
    heardMs: number
    durationMs: number
    backlogMs: number
    /** From the end of the recording to the finished text. Null until then. */
    finalTextMs: number | null
}

export interface LiveSummary {
    engineId: string
    engineName: string
    clips: LiveClipResult[]
    /** Null after an error. */
    figures: LiveFigures | null
    error: string | null
}

export interface LiveOptions extends Pick<RunOptions, 'engines' | 'clipCount' | 'cooldownS' | 'clipsUrl' | 'signal' | 'onProgress'> {
    sound: boolean
    /** The recording could not be played out loud. The test goes on without sound. */
    onSoundError: () => void
    onCaption: (caption: Caption | null) => void
    onSummary: (summary: LiveSummary) => void
}

/** Leaves time to read the last words before the next recording starts. */
const PAUSE_MS = 1000

export function pickLiveClips(count: number): SttClip[] {
    const ids = MANIFEST.live_clip_ids.slice(0, count)
    return ids.flatMap((id) => MANIFEST.clips.find((clip) => clip.id === id) ?? [])
}

async function runEngine(engine: SttEngineInfo, clips: SttClip[], restS: number, options: LiveOptions): Promise<LiveClipResult[]> {
    const { signal, onCaption } = options
    const report = (step: StepId, done: number, total: number) =>
        options.onProgress({ type: 'step', engineId: engine.id, step, done, total })
    const modelBytes = await downloadModel(engine, (done, total) => report('download', done, total), signal)
    stopIfAborted(signal)
    await cooldown(restS, { signal, onTick: (left) => report('rest', restS - left, restS) }, () => undefined)
    report('load', 0, 1)
    const loaded = await loadEngine(engine, modelBytes)
    try {
        if (!loaded.live) throw new Error(`${engine.name} only takes whole recordings`)
        const results: LiveClipResult[] = []
        report('live', 0, clips.length)
        for (const clip of clips) {
            stopIfAborted(signal)
            const prepared = await prepareClip(clip, options.clipsUrl, signal)
            const sound = options.sound ? await openSound(prepared, options.onSoundError).catch(options.onSoundError) : null
            const silence = () => sound?.close()
            signal.addEventListener('abort', silence)
            const durationMs = clip.duration_s * 1000
            let longestBacklogMs = 0
            try {
                stopIfAborted(signal)
                onCaption({ text: '', heardMs: 0, durationMs, backlogMs: 0, finalTextMs: null })
                const result = await loaded.live(prepared, {
                    signal,
                    onStart: () => {
                        stopIfAborted(signal)
                        sound?.play()
                    },
                    onPiece: (text, heardMs, backlogMs) => {
                        longestBacklogMs = Math.max(longestBacklogMs, backlogMs)
                        onCaption({ text, heardMs, durationMs, backlogMs, finalTextMs: null })
                    },
                })
                const scored = scoreLiveClip(clip, result, longestBacklogMs)
                results.push(scored)
                onCaption({ text: result.text, heardMs: durationMs, durationMs, backlogMs: 0, finalTextMs: scored.finalTextMs })
                report('live', results.length, clips.length)
                await new Promise((resolve) => setTimeout(resolve, PAUSE_MS))
            } finally {
                signal.removeEventListener('abort', silence)
                silence()
            }
        }
        return results
    } finally {
        onCaption(null)
        await loaded.release()
    }
}

/** Plays the recordings to the engines at the speed of speech. A failing engine does not stop the others. */
export async function runLiveBenchmark(options: LiveOptions): Promise<void> {
    const clips = pickLiveClips(options.clipCount)
    await prepareClips(clips, options)
    for (const [index, engine] of options.engines.entries()) {
        const base = { engineId: engine.id, engineName: engine.name }
        try {
            const results = await runEngine(engine, clips, index > 0 ? options.cooldownS : 0, options)
            stopIfAborted(options.signal)
            options.onSummary({ ...base, clips: results, figures: liveFigures(results), error: null })
            options.onProgress({ type: 'finished', engineId: engine.id, failed: false })
        } catch (error) {
            stopIfAborted(options.signal)
            const message = error instanceof Error ? error.message : String(error)
            options.onSummary({ ...base, clips: [], figures: null, error: message })
            options.onProgress({ type: 'finished', engineId: engine.id, failed: true })
        }
    }
}
