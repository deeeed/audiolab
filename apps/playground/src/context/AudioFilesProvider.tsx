// playground/src/context/AudioFilesProvider.tsx
import React, {
    createContext,
    useCallback,
    useContext,
    useEffect,
    useRef,
    useState,
} from 'react'

import * as FileSystem from 'expo-file-system/legacy'

import type { AudioRecording } from '@siteed/audio-studio'
import { getLogger } from '@siteed/react-native-logger'

import {
    deleteAudioFile,
    listAudioFiles as listIndexedDBAudioFiles,
    restoreAudioFile,
} from '../utils/indexedDB'
import { emptyTrash, restoreRecording, trashRecording } from '../utils/recordingTrash'
import { isWeb } from '../utils/utils'

export interface RestoreFilesResult {
    restored: number
    failed: number
}

export interface DeleteFilesResult {
    removed: number
    failed: number
    /** Puts the removed recordings back. Restores nothing once the undo window has passed. */
    restore: () => Promise<RestoreFilesResult>
}

/** How long deleted recordings are kept. Longer than the message that offers Undo. */
const UNDO_WINDOW_MS = 12_000

interface AudioFilesContextValue {
    ready: boolean
    files: AudioRecording[]
    totalAudioStorageSize: number
    refreshFiles: () => Promise<void>
    removeFile: (audioRecording: AudioRecording) => Promise<void>
    deleteFiles: (recordings: AudioRecording[]) => Promise<DeleteFilesResult>
}

const AudioFilesContext = createContext<AudioFilesContextValue>({
    ready: false,
    files: [],
    totalAudioStorageSize: 0,
    refreshFiles: async () => {},
    removeFile: async () => {},
    deleteFiles: () => Promise.resolve({
        removed: 0,
        failed: 0,
        restore: () => Promise.resolve({ restored: 0, failed: 0 }),
    }),
})

const logger = getLogger('AudioFilesProvider')

export const AudioFilesProvider = ({
    children,
}: {
    children: React.ReactNode
}) => {
    const [files, setFiles] = useState<AudioRecording[]>([])
    const [ready, setReady] = useState<boolean>(false)
    // IndexedDB key of each listed web recording, by blob URL. The key can differ from the filename.
    const storageKeys = useRef(new Map<string, string>())
    const [totalAudioStorageSize, setTotalAudioStorageSize] =
        useState<number>(0)

    const calculateTotalAudioStorageSize = useCallback(
        (files: AudioRecording[]) => {
            return files.reduce((total, file) => total + file.size, 0)
        },
        []
    )


    const deleteAudioAndMetadata = useCallback(
        async (audioUriORfilename: string) => {
            try {
                if (isWeb) {
                    logger.debug(`Attempting to delete web audio file: ${audioUriORfilename}`)
                    
                    // Try to delete with the exact filename first
                    await deleteAudioFile({ fileName: audioUriORfilename })
                    logger.debug(`Deleted audio and metadata for ${audioUriORfilename}`)
                    
                    // If the filename has an extension, also try without the extension
                    // This helps with cases where the file might be stored with a different key
                    if (audioUriORfilename.match(/\.(wav|mp3|opus|aac)$/)) {
                        const baseFilename = audioUriORfilename.replace(/\.(wav|mp3|opus|aac)$/, '')
                        
                        // Try all possible extensions as fallback
                        const possibleExtensions = ['wav', 'mp3', 'opus', 'aac']
                        for (const ext of possibleExtensions) {
                            const alternateFilename = `${baseFilename}.${ext}`
                            if (alternateFilename !== audioUriORfilename) {
                                try {
                                    await deleteAudioFile({ fileName: alternateFilename })
                                    logger.debug(`Also deleted alternate file: ${alternateFilename}`)
                                } catch (_error) {
                                    // Ignore errors for alternate filenames
                                }
                            }
                        }
                    }
                } else {
                    const directoryUri = FileSystem.documentDirectory
                    const fullPath = audioUriORfilename.startsWith('file://')
                        ? audioUriORfilename
                        : `file://${audioUriORfilename}`
                    
                    logger.debug(`Attempting to delete files for ${fullPath}`)
                    const jsonPath = fullPath.replace(/\.(wav|mp3|opus|aac)$/, '.json')

                    // Try to delete all possible audio files
                    const possibleExtensions = ['.wav', '.mp3', '.opus', '.aac']
                    for (const ext of possibleExtensions) {
                        const audioPath = fullPath.replace(/\.(wav|mp3|opus|aac)$/, ext)
                        const audioInfo = await FileSystem.getInfoAsync(audioPath)
                        
                        if (audioInfo.exists) {
                            try {
                                await FileSystem.deleteAsync(audioPath, { idempotent: true })
                                logger.debug(`Successfully deleted audio file at ${audioPath}`)
                            } catch (deleteError) {
                                logger.error(`Failed to delete audio file at ${audioPath}`, deleteError)
                            }
                        }
                    }

                    // Also try without file:// prefix as fallback
                    if (audioUriORfilename.includes(directoryUri || '')) {
                        const localPath = audioUriORfilename.replace(directoryUri || '', '')
                        await FileSystem.deleteAsync(`${directoryUri}${localPath}`, { idempotent: true })
                    }

                    const jsonInfo = await FileSystem.getInfoAsync(jsonPath)
                    if (jsonInfo.exists) {
                        try {
                            await FileSystem.deleteAsync(jsonPath, { idempotent: true })
                            logger.debug(`Successfully deleted metadata file at ${jsonPath}`)
                        } catch (deleteError) {
                            logger.error(`Failed to delete metadata file at ${jsonPath}`, deleteError)
                        }
                    }

                    logger.debug(`Deletion process completed for ${fullPath}`)
                }
            } catch (error) {
                logger.error(
                    `Failed to delete audio and metadata for ${audioUriORfilename}`,
                    error
                )
            }
        },
        []
    )

    const listAudioFiles = useCallback(async (removeOrphans: boolean) => {
        try {
            if (isWeb) {
                const records = await listIndexedDBAudioFiles()
                const recordCount = records.length
                logger.debug(`Found records in indexedDB (${recordCount})`, records)
                
                // Map records to audio recordings
                const mappedRecords = records.map((record) => {
                    try {
                        const blob = new Blob([record.arrayBuffer], {
                            type: record.metadata.mimeType,
                        })
                        const webAudioUri = URL.createObjectURL(blob)
                        storageKeys.current.set(webAudioUri, record.fileName)
                        return { ...record.metadata, fileUri: webAudioUri }
                    } catch (error) {
                        logger.error(`Failed to create blob for record: ${record.fileName}`, error)
                        return null
                    }
                }).filter((record): record is AudioRecording => record !== null)
                
                logger.debug(`Mapped ${mappedRecords.length} of ${recordCount} records to audio recordings`)
                return mappedRecords
            } else {
                const directoryUri = FileSystem.documentDirectory
                if (!directoryUri) {
                    throw new Error(`No directoryUri found`)
                }

                // Store clean directory path without file:// prefix
                const cleanDirectory = directoryUri.replace('file://', '')

                const fileList = await FileSystem.readDirectoryAsync(directoryUri)
                logger.debug(`Found files in directory`, fileList)
                
                const jsonFiles = fileList.filter((file) => file.endsWith('.json'))
                const processedFiles = new Set<string>()

                const audioStreamResults = await Promise.all(
                    jsonFiles.map(async (jsonFile) => {
                        try {
                            const jsonData = await FileSystem.readAsStringAsync(
                                `${directoryUri}${jsonFile}`
                            )
                            const metadata = JSON.parse(jsonData)
                            const baseName = jsonFile.replace('.json', '')
                            
                            if (processedFiles.has(baseName)) {
                                return null
                            }

                            processedFiles.add(baseName)

                            // Check for all supported audio formats
                            const supportedExtensions = ['.wav', '.mp3', '.opus', '.aac']
                            let audioExists = { exists: false }
                            let audioFile = ''

                            for (const ext of supportedExtensions) {
                                audioFile = `${baseName}${ext}`
                                audioExists = await FileSystem.getInfoAsync(`${directoryUri}${audioFile}`)
                                if (audioExists.exists) break
                            }
                                
                            let compressedExists = { exists: false }
                            if (metadata.compression?.compressedFileUri) {
                                const compressedFileName = metadata.compression.compressedFileUri.split('/').pop()
                                if (compressedFileName) {
                                    processedFiles.add(compressedFileName.replace(/\.(opus|aac|mp3)$/, ''))
                                    // Store clean paths without file:// prefix
                                    metadata.compression.compressedFileUri = `${cleanDirectory}${compressedFileName}`
                                    compressedExists = await FileSystem.getInfoAsync(`${directoryUri}${compressedFileName}`)
                                }
                            }

                            if (!audioExists.exists && !compressedExists.exists) {
                                logger.warn(`Neither original nor compressed file exists for ${baseName}`)
                                return null
                            }

                            return {
                                ...metadata,
                                // Store clean paths without file:// prefix
                                fileUri: `${cleanDirectory}${audioFile}`,
                                size: audioExists.exists && 'size' in audioExists ? audioExists.size : metadata.size,
                                compression: metadata.compression ? {
                                    ...metadata.compression,
                                    size: compressedExists.exists && 'size' in compressedExists ? compressedExists.size : metadata.compression.size,
                                } : undefined,
                            }
                        } catch (error) {
                            logger.error(`Error processing JSON file ${jsonFile}:`, error)
                            return null
                        }
                    })
                )

                // Clean up orphaned audio files
                for (const file of removeOrphans ? fileList : []) {
                    if (file.match(/\.(wav|mp3|opus|aac)$/)) {
                        const baseName = file.replace(/\.(wav|mp3|opus|aac)$/, '')
                        if (!processedFiles.has(baseName) && !file.includes('AV-Recording')) {
                            logger.warn(`Found orphaned audio file: ${file}, deleting`)
                            try {
                                await deleteAudioAndMetadata(`${directoryUri}${file}`)
                            } catch (error) {
                                logger.error(`Failed to delete orphaned file ${file}:`, error)
                            }
                        }
                    }
                }

                return audioStreamResults.filter(
                    (result): result is AudioRecording => result !== null
                )
            }
        } catch (error) {
            logger.error(`Failed to list audio files`, error)
            return []
        } finally {
            setReady(true)
        }
    }, [deleteAudioAndMetadata])


    const loadFiles = useCallback(async (removeOrphans: boolean) => {
        try {
            const loadedFiles = (await listAudioFiles(removeOrphans)) ?? []
            setFiles(loadedFiles)
        } catch (error) {
            logger.error(`Failed to refresh files`, error)
        }
    }, [listAudioFiles])

    const refreshFiles = useCallback(() => loadFiles(true), [loadFiles])

    const removeFile = useCallback(
        async (audioRecording: AudioRecording) => {
            try {
                if (isWeb) {
                    // First, revoke any blob URL to prevent memory leaks
                    if (audioRecording.fileUri?.startsWith('blob:')) {
                        try {
                            URL.revokeObjectURL(audioRecording.fileUri)
                            logger.debug(`Revoked blob URL for ${audioRecording.filename}`)
                        } catch (error) {
                            logger.warn(`Failed to revoke blob URL for ${audioRecording.filename}`, error)
                        }
                    }
                    
                    // Determine the correct file extension based on compression
                    const fileExtension = audioRecording.compression?.format || 'wav'
                    const baseFilename = audioRecording.filename.replace(/\.(wav|mp3|opus|aac)$/, '')
                    const fullFilename = `${baseFilename}.${fileExtension}`
                    
                    logger.debug(`Using filename ${fullFilename} for deletion based on compression format: ${fileExtension}`)
                    
                    // Then delete the file from IndexedDB
                    await deleteAudioAndMetadata(fullFilename)
                    
                    // Verify the file was actually deleted by checking IndexedDB directly
                    const records = await listIndexedDBAudioFiles()
                    const fileStillExists = records.some((record) => 
                        record.metadata.filename === audioRecording.filename || 
                        record.fileName === fullFilename
                    )
                    
                    if (fileStillExists) {
                        logger.warn(`File ${fullFilename} still exists in IndexedDB after deletion attempt`)
                        // Try one more direct deletion
                        await deleteAudioFile({ fileName: fullFilename })
                        
                        // Also try with the original filename as fallback
                        if (fullFilename !== audioRecording.filename) {
                            await deleteAudioFile({ fileName: audioRecording.filename })
                        }
                    }
                    
                    // Finally update the UI regardless of verification result
                    setFiles((prevFiles) => prevFiles.filter((file) => file.filename !== audioRecording.filename))
                    
                    // Show success message
                    logger.debug(`Successfully removed file ${audioRecording.filename} from UI`)
                } else {
                    await deleteAudioAndMetadata(audioRecording.fileUri)
                    // For native platforms, we still need to refresh files
                    await refreshFiles()
                }
            } catch (error) {
                logger.error(`Failed to remove file: ${audioRecording.filename || audioRecording.fileUri}`, error)
                throw error // Re-throw to allow proper error handling in UI
            }
        },
        [deleteAudioAndMetadata, refreshFiles]
    )

    // Deletes only the given recordings: the native document directory also holds downloaded models
    const deleteFiles = useCallback(async (recordings: AudioRecording[]): Promise<DeleteFilesResult> => {
        const batchId = String(Date.now())
        const stored = new Map(
            isWeb ? (await listIndexedDBAudioFiles()).map((record) => [record.fileName, record]) : []
        )
        const cleared = new Set<string>()
        let undoSteps: (() => Promise<void>)[] = []
        let failed = 0

        // One at a time: a storage worker error rejects every delete that is still pending
        for (const recording of recordings) {
            const { filename, fileUri } = recording
            try {
                // A recording that is already gone loses its row without being counted
                if (isWeb) {
                    const record = stored.get(storageKeys.current.get(fileUri) ?? '')
                    // Another tab may have saved a new recording under the same name
                    if (
                        record?.metadata.createdAt === recording.createdAt &&
                        record?.metadata.size === recording.size
                    ) {
                        await deleteAudioFile({ fileName: record.fileName })
                        undoSteps.push(() => restoreAudioFile(record))
                    }
                    storageKeys.current.delete(fileUri)
                    URL.revokeObjectURL(fileUri)
                } else {
                    const moved = await trashRecording(recording, batchId)
                    if (moved.length > 0) {
                        undoSteps.push(() => restoreRecording(moved))
                    }
                }
                cleared.add(fileUri)
            } catch (error) {
                failed += 1
                logger.error(`Failed to delete recording: ${filename}`, error)
            }
        }

        setFiles((prevFiles) => prevFiles.filter((file) => !cleared.has(file.fileUri)))

        const purge = () => {
            undoSteps = []
            if (!isWeb) void emptyTrash(batchId)
        }
        let purgeTimer = setTimeout(purge, UNDO_WINDOW_MS)

        const restore = async (): Promise<RestoreFilesResult> => {
            const steps = undoSteps
            if (steps.length === 0) return { restored: 0, failed: 0 }
            clearTimeout(purgeTimer)
            undoSteps = []
            const failedSteps: typeof steps = []
            for (const step of steps) {
                try {
                    await step()
                } catch (error) {
                    failedSteps.push(step)
                    logger.error('Failed to restore a recording', error)
                }
            }
            // Keep orphans: a recording in progress has no metadata yet
            await loadFiles(false)
            if (failedSteps.length > 0) {
                // Keep what is left for another try
                undoSteps = failedSteps
                purgeTimer = setTimeout(purge, UNDO_WINDOW_MS)
            } else {
                purge()
            }
            return {
                restored: steps.length - failedSteps.length,
                failed: failedSteps.length,
            }
        }

        return { removed: undoSteps.length, failed, restore }
    }, [loadFiles])

    useEffect(() => {
        // Recordings deleted just before the app was closed
        if (!isWeb) void emptyTrash()
    }, [])

    useEffect(() => {
        refreshFiles()
    }, [refreshFiles])

    useEffect(() => {
        setTotalAudioStorageSize(calculateTotalAudioStorageSize(files))
    }, [files, calculateTotalAudioStorageSize])

    return (
        <AudioFilesContext.Provider
            value={{
                ready,
                files,
                totalAudioStorageSize,
                refreshFiles,
                removeFile,
                deleteFiles,
            }}
        >
            {children}
        </AudioFilesContext.Provider>
    )
}

export const useAudioFiles = () => useContext(AudioFilesContext)
