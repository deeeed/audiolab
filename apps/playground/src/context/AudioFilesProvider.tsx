// playground/src/context/AudioFilesProvider.tsx
import React, {
    createContext,
    useCallback,
    useContext,
    useEffect,
    useState,
} from 'react'

import * as FileSystem from 'expo-file-system/legacy'

import type { AudioRecording } from '@siteed/audio-studio'
import { getLogger } from '@siteed/react-native-logger'

import {
    deleteAudioFile,
    listAudioFiles as listIndexedDBAudioFiles,
} from '../utils/indexedDB'
import { isWeb } from '../utils/utils'

export interface ClearFilesResult {
    removed: number
    failed: number
}

interface AudioFilesContextValue {
    ready: boolean
    files: AudioRecording[]
    totalAudioStorageSize: number
    refreshFiles: () => Promise<void>
    removeFile: (audioRecording: AudioRecording) => Promise<void>
    clearFiles: () => Promise<ClearFilesResult>
}

const AudioFilesContext = createContext<AudioFilesContextValue>({
    ready: false,
    files: [],
    totalAudioStorageSize: 0,
    refreshFiles: async () => {},
    removeFile: async () => {},
    clearFiles: async () => ({ removed: 0, failed: 0 }),
})

const logger = getLogger('AudioFilesProvider')

export const AudioFilesProvider = ({
    children,
}: {
    children: React.ReactNode
}) => {
    const [files, setFiles] = useState<AudioRecording[]>([])
    const [ready, setReady] = useState<boolean>(false)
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

    const listAudioFiles = useCallback(async () => {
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
                for (const file of fileList) {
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
        } finally {
            setReady(true)
        }
    }, [deleteAudioAndMetadata])


    const refreshFiles = useCallback(async () => {
        try {
            const loadedFiles = await listAudioFiles()
            setFiles(loadedFiles)
        } catch (error) {
            logger.error(`Failed to refresh files`, error)
        }
    }, [listAudioFiles])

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

    const clearFiles = useCallback(async (): Promise<ClearFilesResult> => {
        let total = files.length
        const failedBaseNames = new Set<string>()

        if (isWeb) {
            const records = await listIndexedDBAudioFiles()
            total = records.length

            // One at a time: a worker error rejects every delete that is still pending
            for (const { fileName } of records) {
                try {
                    await deleteAudioFile({ fileName })
                } catch (error) {
                    logger.error(`Failed to delete file: ${fileName}`, error)
                }
            }
        } else {
            const directoryUri = FileSystem.documentDirectory
            if (!directoryUri) {
                throw new Error(`No directoryUri found`)
            }

            // The document directory also holds downloaded models, so only touch recordings
            const fileList = await FileSystem.readDirectoryAsync(directoryUri)
            const audioFiles = fileList.filter((file) => /\.(wav|mp3|opus|aac)$/.test(file))
            const metadataFiles = fileList.filter((file) => file.endsWith('.json'))

            await Promise.all(
                audioFiles.map(async (file) => {
                    try {
                        await FileSystem.deleteAsync(`${directoryUri}${file}`, { idempotent: true })
                    } catch (error) {
                        failedBaseNames.add(file.replace(/\.[^.]+$/, ''))
                        logger.error(`Failed to delete file: ${file}`, error)
                    }
                })
            )
            // Keep the metadata of audio that could not be deleted, so it stays listed
            await Promise.all(
                metadataFiles
                    .filter((file) => !failedBaseNames.has(file.replace(/\.json$/, '')))
                    .map(async (file) => {
                        try {
                            await FileSystem.deleteAsync(`${directoryUri}${file}`, { idempotent: true })
                        } catch (error) {
                            logger.error(`Failed to delete file: ${file}`, error)
                        }
                    })
            )
        }

        // Count from storage rather than trusting each delete call
        const remaining = await listAudioFiles()
        files.forEach(({ fileUri }) => {
            if (fileUri?.startsWith('blob:')) {
                URL.revokeObjectURL(fileUri)
            }
        })
        setFiles(remaining)

        return {
            removed: Math.max(0, total - remaining.length),
            // Audio without metadata is not listed, so count its failures too
            failed: Math.max(remaining.length, failedBaseNames.size),
        }
    }, [listAudioFiles, files])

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
                clearFiles,
            }}
        >
            {children}
        </AudioFilesContext.Provider>
    )
}

export const useAudioFiles = () => useContext(AudioFilesContext)
