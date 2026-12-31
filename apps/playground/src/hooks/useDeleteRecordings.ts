// playground/src/hooks/useDeleteRecordings.ts
import { useCallback } from 'react'

import { useToast } from '@siteed/design-system'
import type { AudioRecording } from '@siteed/audio-studio'
import { getLogger } from '@siteed/react-native-logger'

import { useAudioFiles } from '../context/AudioFilesProvider'
import { countRecordings } from '../utils/utils'

const logger = getLogger('useDeleteRecordings')

const UNDO_MESSAGE_MS = 8_000

/** Deletes recordings, reports the result and offers to undo it. */
export const useDeleteRecordings = () => {
    const { deleteFiles } = useAudioFiles()
    const { show } = useToast()

    return useCallback(
        async (recordings: AudioRecording[]) => {
            try {
                const { removed, failed, restore } = await deleteFiles(recordings)

                let restoring = false
                const undo = async () => {
                    if (restoring) return
                    restoring = true
                    const result = await restore()
                    restoring = false
                    if (result.failed > 0) {
                        show({
                            type: 'error',
                            message: `Could not restore ${countRecordings(result.failed)}`,
                            duration: UNDO_MESSAGE_MS,
                            action: undo,
                            actionLabel: 'Try again',
                        })
                    } else if (result.restored > 0) {
                        show({ type: 'success', message: `Restored ${countRecordings(result.restored)}` })
                    } else {
                        show({ type: 'error', message: 'Too late to undo' })
                    }
                }

                show({
                    type: failed > 0 ? 'error' : 'success',
                    message: `Deleted ${countRecordings(removed)}`,
                    subMessage: failed > 0 ? `${failed} could not be deleted. Try again.` : undefined,
                    ...(removed > 0 && {
                        duration: UNDO_MESSAGE_MS,
                        action: undo,
                        actionLabel: 'Undo',
                    }),
                })
            } catch (error) {
                logger.error('Failed to delete recordings', error)
                show({ type: 'error', message: 'Could not delete. Try again.' })
            }
        },
        [deleteFiles, show]
    )
}
