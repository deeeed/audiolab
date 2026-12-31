// playground/src/utils/recordingTrash.ts
import * as FileSystem from 'expo-file-system/legacy'

import type { AudioRecording } from '@siteed/audio-studio'
import { getLogger } from '@siteed/react-native-logger'

const logger = getLogger('recordingTrash')

// Same volume as the recordings, so moving there is a rename. The system may purge it.
const trashDirectory = `${FileSystem.cacheDirectory}deleted-recordings/`

interface MovedFile {
    from: string
    to: string
}

/** Files of one deleted recording, in the order they were moved out. */
export type TrashedFiles = MovedFile[]

const toUri = (path: string) =>
    path.startsWith('file://') ? path : `file://${path}`

const moveBack = async (moved: TrashedFiles) => {
    // Metadata first: refreshing the list deletes audio files that have no metadata
    for (const { from, to } of [...moved].reverse()) {
        await FileSystem.moveAsync({ from: to, to: from })
    }
}

/**
 * Moves the audio, its compressed copy and its metadata out of the document directory.
 * On failure, puts back what was already moved and throws.
 */
export const trashRecording = async (
    { fileUri, compression }: AudioRecording,
    batchId: string
): Promise<TrashedFiles> => {
    const batchDirectory = `${trashDirectory}${batchId}/`
    await FileSystem.makeDirectoryAsync(batchDirectory, { intermediates: true })

    const audio = toUri(fileUri)
    const sources = new Set([audio])
    if (compression?.compressedFileUri) {
        sources.add(toUri(compression.compressedFileUri))
    }
    // Metadata goes last, so a recording whose audio cannot be moved stays listed
    sources.add(audio.replace(/\.[^./]+$/, '.json'))

    const moved: TrashedFiles = []
    try {
        for (const from of sources) {
            const { exists } = await FileSystem.getInfoAsync(from)
            if (!exists) continue
            const to = `${batchDirectory}${from.split('/').pop()}`
            await FileSystem.moveAsync({ from, to })
            moved.push({ from, to })
        }
    } catch (error) {
        await moveBack(moved)
        throw error
    }
    return moved
}

/** Puts a deleted recording back. Never overwrites a newer file with the same name. */
export const restoreRecording = async (moved: TrashedFiles): Promise<void> => {
    const pending: TrashedFiles = []
    for (const file of moved) {
        const trashed = (await FileSystem.getInfoAsync(file.to)).exists
        const restored = (await FileSystem.getInfoAsync(file.from)).exists
        if (trashed && restored) throw new Error(`${file.from} already exists`)
        if (!trashed && !restored) throw new Error(`${file.to} was purged by the system`)
        // Otherwise it is already back from an earlier attempt
        if (trashed) pending.push(file)
    }
    await moveBack(pending)
}

/** Permanently deletes one batch, or everything left over from an earlier session. */
export const emptyTrash = async (batchId?: string): Promise<void> => {
    try {
        await FileSystem.deleteAsync(
            batchId ? `${trashDirectory}${batchId}/` : trashDirectory,
            { idempotent: true }
        )
    } catch (error) {
        logger.error('Failed to empty the recording trash', error)
    }
}
