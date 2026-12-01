/** The part of MediaRecorder that stopping it needs. */
export type StoppableMediaRecorder = Pick<
    MediaRecorder,
    'state' | 'stop' | 'addEventListener'
>

/**
 * Stops `recorder` and waits for its 'stop' event, which MediaRecorder fires after
 * its last dataavailable. Resolves false if it has not stopped within `timeoutMs`:
 * the final chunk is then missing and the compressed file is truncated.
 */
export function waitForMediaRecorderStop(
    recorder: StoppableMediaRecorder | null,
    timeoutMs: number
): Promise<boolean> {
    if (!recorder || recorder.state === 'inactive') return Promise.resolve(true)
    return new Promise<boolean>((resolve) => {
        const timeout = setTimeout(() => resolve(false), timeoutMs)
        recorder.addEventListener(
            'stop',
            () => {
                clearTimeout(timeout)
                resolve(true)
            },
            { once: true }
        )
        recorder.stop()
    })
}
