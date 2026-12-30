/** What the benchmark page logs once its cooldown is over. apps/playground/src/sttBenchmark/cooldown.ts has the same text. */
export const START_SIGNAL = 'stt-benchmark measuring'

/** The engine that starts now, or null for any other DevTools message. */
export function startedEngine({ method, params }) {
    if (method !== 'Runtime.consoleAPICalled' || params.type !== 'log') return null
    const [signal, id] = params.args.map((arg) => arg.value)
    return signal === START_SIGNAL ? id : null
}

/** Mean cores that other programs use from this call until each call of the returned function. */
export function measureOthers(cpuSeconds, now = Date.now) {
    const [before, startedAt] = [cpuSeconds(), now()]
    return () => {
        const after = cpuSeconds()
        const used = after.all - before.all - (after.own - before.own)
        return Number(Math.max(0, used / ((now() - startedAt) / 1000)).toFixed(2))
    }
}
