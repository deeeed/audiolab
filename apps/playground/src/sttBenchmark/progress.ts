/** The parts of testing one engine, in order. */
export type StepId = 'download' | 'rest' | 'load' | 'file' | 'live'

export interface Count {
    done: number
    total: number
}

export interface ClipResult {
    text: string
    /** Over the clips so far, from 0 to 1. */
    wordErrors: number
    speed: number
}

export type ProgressEvent =
    | ({ type: 'audio' } & Count)
    /** Bytes for a download, seconds for a rest, clips for a transcription. */
    | ({ type: 'step'; engineId: string; step: StepId } & Count)
    | ({ type: 'clip'; engineId: string; step: 'file' | 'live' } & Count & ClipResult)
    | { type: 'finished'; engineId: string; failed: boolean }

export interface EngineProgress {
    engineId: string
    state: 'waiting' | 'running' | 'done' | 'failed'
    /** The step it is in, or was in when it ended. */
    step: StepId | null
    counts: Partial<Record<StepId, Count>>
    latest: ClipResult | null
}

export interface RunProgress {
    audio: Count
    engines: EngineProgress[]
}

export function startProgress(engineIds: string[], clipCount: number): RunProgress {
    return {
        audio: { done: 0, total: clipCount },
        engines: engineIds.map((engineId) => ({ engineId, state: 'waiting', step: null, counts: {}, latest: null })),
    }
}

export function reduceProgress(progress: RunProgress, event: ProgressEvent): RunProgress {
    if (event.type === 'audio') return { ...progress, audio: { done: event.done, total: event.total } }
    return {
        ...progress,
        engines: progress.engines.map((engine) => {
            if (engine.engineId !== event.engineId) return engine
            if (event.type === 'finished') return { ...engine, state: event.failed ? 'failed' : 'done' }
            return {
                ...engine,
                state: 'running',
                step: event.step,
                counts: { ...engine.counts, [event.step]: { done: event.done, total: event.total } },
                latest:
                    event.type === 'clip'
                        ? { text: event.text, wordErrors: event.wordErrors, speed: event.speed }
                        : event.step === engine.step
                          ? engine.latest
                          : null,
            }
        }),
    }
}

export function fraction({ done, total }: Count): number {
    return total > 0 ? Math.min(1, done / total) : 0
}

export function megabytes(bytes: number): string {
    const value = bytes / 1e6
    return value < 10 ? value.toFixed(1) : String(Math.round(value))
}

export function stepDetail(step: StepId, count: Count | undefined): string {
    if (!count) return ''
    if (step === 'download') return `${megabytes(count.done)} of ${megabytes(count.total)} MB`
    if (step === 'rest') return `${Math.max(0, count.total - count.done)} s left`
    if (step === 'load') return ''
    return `${count.done} of ${count.total} clips`
}
