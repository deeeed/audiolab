/** Logged when the rest is over. run_web.mjs starts its CPU measurement on it. */
export const START_SIGNAL = 'stt-benchmark measuring'

export function stopIfAborted(signal: AbortSignal): void {
    if (signal.aborted) throw new Error('Cancelled')
}

/** Rests, then calls `onDone` before anything else can run. */
export async function cooldown(
    seconds: number,
    options: { signal: AbortSignal; onStatus: (message: string) => void },
    onDone: () => void,
): Promise<void> {
    for (let left = seconds; left > 0; left -= 1) {
        stopIfAborted(options.signal)
        options.onStatus(`Cooling down, ${left} s left`)
        await new Promise((resolve) => setTimeout(resolve, 1000))
    }
    stopIfAborted(options.signal)
    onDone()
}
