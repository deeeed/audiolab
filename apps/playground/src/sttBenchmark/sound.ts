import { createAudioPlayer, setAudioModeAsync } from 'expo-audio'
import { Platform } from 'react-native'

import { SAMPLE_RATE } from './engines'
import type { PreparedClip } from './files'
import { encodeWav } from './flac'

const LOAD_LIMIT_MS = 3000

export interface ClipSound {
    play(): void
    close(): void
}

/** Opens a clip ahead of time, so the sound starts together with the test. */
export async function openSound({ path, samples }: PreparedClip, onError: () => void): Promise<ClipSound> {
    await setAudioModeAsync({ playsInSilentMode: true })
    const blobUrl =
        Platform.OS === 'web'
            ? URL.createObjectURL(
                  new Blob([new Uint8Array(encodeWav({ sampleRate: SAMPLE_RATE, samples: Int16Array.from(samples, (value) => value * 32768) }))], {
                      type: 'audio/wav',
                  }),
              )
            : null
    const player = createAudioPlayer({ uri: blobUrl ?? path ?? '' })
    // A browser that refuses to play says so here, not when play() is called.
    const errors = player.addListener('playbackStatusUpdate', (status) => {
        if (status.error) onError()
    })
    let closed = false
    const close = () => {
        if (closed) return
        closed = true
        errors.remove()
        player.pause()
        player.remove()
        if (blobUrl) URL.revokeObjectURL(blobUrl)
    }
    const startedAt = performance.now()
    while (!player.isLoaded) {
        if (performance.now() - startedAt > LOAD_LIMIT_MS) {
            close()
            throw new Error('The sound of the recording did not load. Turn the sound off and try again.')
        }
        await new Promise((resolve) => setTimeout(resolve, 20))
    }
    return { play: () => player.play(), close }
}
