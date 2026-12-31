import { stopIfAborted } from './cooldown'

export const SAMPLE_RATE = 16000
const LIVE_CHUNK = SAMPLE_RATE / 10

export interface FileResult {
    text: string
    wall_ms: number
}

export interface LiveResult extends FileResult {
    /** Audio heard plus compute time until the first words. In a paced test, the time that passed. */
    first_text_ms: number | null
}

/** Gives the audio at the speed of speech, as a microphone would. Without it, a live test runs as fast as it can. */
export interface LivePace {
    signal: AbortSignal
    onStart: () => void
    /**
     * After each piece of audio. `backlogMs` is the audio already spoken that the engine has not worked through. An
     * engine can be done with the audio and still hold its words back, so this says nothing about when words appear.
     */
    onPiece: (text: string, heardMs: number, backlogMs: number) => void
}

/** Feeds a clip in small pieces and times the words. */
export class LiveClock {
    private readonly startedAt = performance.now()
    private firstTextMs: number | null = null
    private heardMs = 0
    private lastText = ''
    private lastChangeMs = 0
    private finishedMs = 0

    constructor(private readonly pace?: LivePace) {
        pace?.onStart()
    }

    private elapsedMs(): number {
        return performance.now() - this.startedAt
    }

    async feed(samples: Float32Array, send: (chunk: Float32Array) => Promise<string>): Promise<void> {
        const clipMs = (samples.length / SAMPLE_RATE) * 1000
        for (let start = 0; start < samples.length; start += LIVE_CHUNK) {
            const chunk = samples.slice(start, start + LIVE_CHUNK)
            this.heardMs += (chunk.length / SAMPLE_RATE) * 1000
            if (this.pace) {
                const early = this.heardMs - this.elapsedMs()
                if (early > 0) await new Promise((resolve) => setTimeout(resolve, early))
                stopIfAborted(this.pace.signal)
            }
            const text = await send(chunk)
            this.saw(text)
            // The speaker stops at the end of the clip, so the backlog cannot grow after it.
            this.pace?.onPiece(text, this.heardMs, Math.max(0, Math.min(this.elapsedMs(), clipMs) - this.heardMs))
        }
    }

    saw(text: string): void {
        const elapsedMs = this.elapsedMs()
        if (text !== this.lastText) {
            this.lastText = text
            this.lastChangeMs = elapsedMs
        }
        if (this.firstTextMs === null && text.trim()) {
            this.firstTextMs = this.pace ? elapsedMs : this.heardMs + elapsedMs
        }
    }

    result(text: string): LiveResult {
        this.saw(text)
        this.finishedMs = this.elapsedMs()
        return { text: text.trim(), wall_ms: this.finishedMs, first_text_ms: this.firstTextMs }
    }

    /** For words that arrive after the engine finished: the clip is done when the text last changed. */
    settled(text: string): LiveResult {
        this.saw(text)
        return { text: text.trim(), wall_ms: Math.max(this.finishedMs, this.lastChangeMs), first_text_ms: this.firstTextMs }
    }
}
