import { countWordErrors, type SttClip } from './suite'

export interface LiveClipResult {
    clip: SttClip
    text: string
    errors: number
    words: number
    /** From the start of the recording. Null when no words came. */
    firstWordsMs: number | null
    /** From the end of the recording to the finished text. */
    finalTextMs: number
    /** The longest time between hearing a piece of audio and being done with it. */
    furthestBehindMs: number
}

export interface LiveFigures {
    /** From 0 to 1. */
    wordErrors: number
    firstWordsMs: number | null
    finalTextMs: number
    furthestBehindMs: number
}

export function scoreLiveClip(
    clip: SttClip,
    result: { text: string; wall_ms: number; first_text_ms: number | null },
    furthestBehindMs: number,
): LiveClipResult {
    return {
        clip,
        text: result.text,
        ...countWordErrors(clip.reference, result.text),
        firstWordsMs: result.first_text_ms,
        finalTextMs: Math.max(0, result.wall_ms - clip.duration_s * 1000),
        furthestBehindMs,
    }
}

function median(values: number[]): number {
    const sorted = [...values].sort((a, b) => a - b)
    const middle = sorted.length >> 1
    return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
}

/** Times are the median clip, so one odd clip does not decide them. The furthest behind is the worst clip. */
export function liveFigures(clips: LiveClipResult[]): LiveFigures {
    const first = clips.flatMap(({ firstWordsMs }) => (firstWordsMs === null ? [] : [firstWordsMs]))
    const sum = (pick: (clip: LiveClipResult) => number) => clips.reduce((total, clip) => total + pick(clip), 0)
    return {
        wordErrors: sum((clip) => clip.errors) / sum((clip) => clip.words),
        firstWordsMs: first.length > 0 ? median(first) : null,
        finalTextMs: median(clips.map((clip) => clip.finalTextMs)),
        furthestBehindMs: Math.max(...clips.map((clip) => clip.furthestBehindMs)),
    }
}

export function seconds(ms: number): string {
    return `${(ms / 1000).toFixed(ms < 995 ? 2 : 1)} s`
}
