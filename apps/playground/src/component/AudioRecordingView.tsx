// playground/src/component/AudioRecording.tsx
import React, { useCallback, useMemo, useState } from 'react'

import { useFont } from '@shopify/react-native-skia'
import * as FileSystem from 'expo-file-system/legacy'
import * as Sharing from 'expo-sharing'
import { type LayoutChangeEvent, StyleSheet, View } from 'react-native'
import { ActivityIndicator, IconButton, Text } from 'react-native-paper'

import type {
    AppTheme } from '@siteed/design-system'
import {
    Button,
    useModal,
    useTheme,
    useToast,
} from '@siteed/design-system'
import type {
    AudioAnalysis,
    AudioFeaturesOptions,
    AudioRecording,
    Chunk,
    DataPoint,
} from '@siteed/audio-studio'
import { AudioVisualizer, MelSpectrogramVisualizer, useLiveMelSpectrogram } from '@siteed/audio-ui'

import { baseLogger } from '../config'
import { useAudio } from '../hooks/useAudio'
import { formatBytes, formatDuration, isWeb } from '../utils/utils'
import { SegmentAnalyzer } from './features/SegmentAnalyzer'
import { FeatureSelection } from './FeatureSelection'
import { RecordingStats } from './RecordingStats'
import { SegmentDurationSelector } from './SegmentDurationSelector'
import Transcript from './Transcript'

import type { SelectedAudioVisualizerProps } from './AudioRecordingConfigForm'
import type { SegmentDuration } from './SegmentDurationSelector'

const logger = baseLogger.extend('AudioRecording')

const getStyles = ({
    isPlaying,
    theme,
}: {
    isPlaying: boolean
    theme: AppTheme
}) => {
    return StyleSheet.create({
        container: {
            padding: theme.padding.m,
            backgroundColor: theme.colors.surface,
            borderRadius: 12,
            marginHorizontal: theme.margin.s,
            elevation: 2,
            shadowColor: theme.colors.shadow,
            shadowOffset: { width: 0, height: 2 },
            shadowOpacity: 0.1,
            shadowRadius: 4,
        },
        header: {
            flexDirection: 'row',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginBottom: 12,
        },
        titleContainer: {
            flex: 1,
        },
        title: {
            fontSize: 18,
            fontWeight: 'bold',
            color: theme.colors.onSurface,
        },
        subtitle: {
            fontSize: 14,
            color: theme.colors.onSurfaceVariant,
            marginTop: 4,
        },
        playbackContainer: {
            flexDirection: 'row',
            alignItems: 'center',
            gap: 12,
            marginVertical: 12,
            backgroundColor: theme.colors.surfaceVariant,
            padding: 12,
            borderRadius: 8,
        },
        formatBadge: {
            paddingHorizontal: 8,
            paddingVertical: 4,
            borderRadius: 4,
            backgroundColor: theme.colors.secondaryContainer,
        },
        formatText: {
            color: theme.colors.onSecondaryContainer,
            fontSize: 12,
            fontWeight: '600',
        },
        actionButtons: {
            flexDirection: 'row',
            flexWrap: 'wrap',
            gap: 8,
            marginTop: 12,
        },
        primaryActions: {
            flexDirection: 'row',
            gap: 8,
            flex: 1,
        },
        secondaryActions: {
            flexDirection: 'row',
            gap: 8,
        },
        detailText: {
            fontSize: 16,
            marginBottom: 5,
        },
        positionText: {
            fontSize: 16,
            marginBottom: 5,
            fontWeight: isPlaying ? 'bold' : 'normal',
        },
        attributeContainer: {
            flexDirection: 'row',
            alignItems: 'center',
            gap: 5,
            paddingVertical: 4,
        },
        label: { 
            fontWeight: 'bold',
            color: theme.colors.secondary,
        },
        value: { 
            color: theme.colors.text,
        },
        infoSection: {
            backgroundColor: theme.colors.surface,
            borderRadius: 8,
            // padding: theme.padding.s,
            marginVertical: 8,
        },
        compressionRate: {
            alignSelf: 'flex-end',
            paddingHorizontal: 8,
            paddingVertical: 4,
            borderRadius: 4,
            fontSize: 12,
            fontWeight: '600',
            backgroundColor: theme.colors.successContainer,
            color: theme.colors.success,
            marginTop: 4,
        },
        buttonGroups: {
            marginTop: 16,
        },
        segmentDurationContainer: {
            marginBottom: 12,
        },
        compactContainer: {
            flexDirection: 'row',
            alignItems: 'center',
            gap: 8,
            paddingVertical: 6,
            paddingHorizontal: 8,
            backgroundColor: theme.colors.surface,
            borderRadius: 8,
            marginHorizontal: theme.margin.s,
        },
        compactInfo: {
            flex: 1,
            minWidth: 0,
        },
        compactTitle: {
            fontWeight: '600',
            color: theme.colors.onSurface,
        },
        compactMeta: {
            flexDirection: 'row',
            flexWrap: 'wrap',
            columnGap: 12,
        },
        compactMetaText: {
            color: theme.colors.onSurfaceVariant,
        },
        compactActions: {
            flexDirection: 'row',
        },
        compactButton: {
            margin: 0,
        },
    })
}

export interface AudioRecordingViewProps {
    recording: AudioRecording
    audioAnalysis?: AudioAnalysis
    actionText?: string
    visualConfig?: SelectedAudioVisualizerProps
    showTranscript?: boolean
    extractAnalysis?: boolean
    resetTrigger?: unknown
    onActionPress?: () => void
    onDelete?: () => Promise<void>
    /** One-line row for lists: no expandable stats, analysis or transcript. */
    compact?: boolean
    testID?: string
}
export const AudioRecordingView = ({
    recording,
    actionText,
    audioAnalysis: _audioAnalysis,
    extractAnalysis,
    visualConfig,
    showTranscript,
    onActionPress,
    onDelete,
    compact,
    testID,
}: AudioRecordingViewProps) => {
    const { show } = useToast()
    const audioUri = recording.fileUri
    const font = useFont(require('@assets/Roboto/Roboto-Regular.ttf'), 10)
    const theme = useTheme()
    const [selectedDataPoint, setSelectedDataPoint] = useState<DataPoint>()
    
    // New state for analysis configuration
    const [segmentDuration, setSegmentDuration] = useState<SegmentDuration>(100) // 100ms default
    const [features, setFeatures] = useState<AudioFeaturesOptions>({
        mfcc: false,
        energy: false,
        zcr: false,
        spectralCentroid: false,
        spectralFlatness: false,
        spectralRolloff: false,
        spectralBandwidth: false,
        chromagram: false,
        tempo: false,
        hnr: false,
        melSpectrogram: true,
        spectralContrast: false,
        tonnetz: false,
        pitch: false,
        crc32: true,
    })

    const {
        isPlaying,
        audioAnalysis: actualAnalysis,
        processing,
        position,
        play,
        pause,
        updatePlaybackOptions,
    } = useAudio({
        audioUri,
        recording,
        options: {
            extractAnalysis: extractAnalysis,
            analysisOptions: {
                segmentDurationMs: segmentDuration,
                features: features,
            },
        },
    })
    const [activeFormat, setActiveFormat] = useState<'wav' | 'compressed'>(
        recording.compression ? 'compressed' : 'wav'
    )

    const [vizMode, setVizMode] = useState<'waveform' | 'melSpectrogram'>('waveform')
    const [containerWidth, setContainerWidth] = useState(300)
    const handleMelLayout = useCallback((e: LayoutChangeEvent) => {
        const w = e.nativeEvent.layout.width
        if (w > 0) setContainerWidth(w)
    }, [])

    const audioAnalysis = actualAnalysis ?? _audioAnalysis
    const liveMelData = useLiveMelSpectrogram(audioAnalysis, Infinity)

    const styles = useMemo(
        () => getStyles({ isPlaying, theme }),
        [isPlaying, theme]
    )
    const { openDrawer } = useModal()

    // Add this theme configuration
    const visualizerTheme = useMemo(() => ({
        buttonText: {
            color: theme.colors.primary,
        },
        timeRuler: {
            labelColor: theme.colors.text,
            tickColor: theme.colors.text,
        },
        dottedLineColor: theme.colors.outline,
        yAxis: {
            labelColor: theme.colors.text,
            tickColor: theme.colors.text,
        },
        container: {
            backgroundColor: theme.colors.surfaceVariant,
            borderRadius: 20,
            padding: 5,
        },
        text: { 
            color: theme.colors.text, 
        },
        canvasContainer: {
            backgroundColor: theme.colors.surfaceVariant,
            borderRadius: 20,
        },
    }), [theme])

    const handleShare = async (fileUri: string = audioUri) => {
        if (!fileUri) {
            show({ type: 'error', message: 'No file to share' })
            return
        }

        try {
            const isAvailable = await Sharing.isAvailableAsync()
            if (!isAvailable) {
                alert('Sharing is not available on your platform')
                return
            }

            await Sharing.shareAsync(fileUri)
        } catch (error) {
            logger.error('Error sharing the audio file:', error)
            show({ type: 'error', message: 'Failed to share the file' })
        }
    }

    const handleSaveToDisk = async (fileUri: string = recording.fileUri, isCompressed = false) => {
        if (!isWeb) {
            logger.warn('Save to disk is only supported on web')
            return
        }

        const a = document.createElement('a')
        a.href = fileUri
        const suffix = isCompressed ? '_compressed' : ''
        a.download = `rec_${recording.fileUri}${suffix}_${recording?.sampleRate ?? 'NOSAMPLE'}_${recording?.bitDepth ?? 'NOBITDEPTH'}.${isCompressed ? recording.compression?.mimeType?.split('/')[1] : 'wav'}`
        a.click()
    }

    const handlePlayPause = async () => {
        try {
            if (isPlaying) {
                pause()
            } else {
                // Get the appropriate URI based on format
                let audioUriToPlay = activeFormat === 'compressed' && recording.compression?.compressedFileUri
                    ? recording.compression.compressedFileUri
                    : recording.fileUri

                if (isWeb) {
                    // On web audio uri is always inside recording.fileUri (even the compressed one)
                    audioUriToPlay = recording.fileUri
                    // For web, directly use the blob URL without file:// prefix
                    const cleanUri = audioUriToPlay.replace('file://', '')
                    logger.debug(`Playing web audio from: ${cleanUri}`)
                    await play({ audioUri: cleanUri })
                } else {
                    // For native platforms, ensure proper file:// prefix
                    const formattedUri = audioUriToPlay.startsWith('file://')
                        ? audioUriToPlay
                        : `file://${audioUriToPlay}`

                    // Remove any double file:// prefixes
                    const cleanUri = formattedUri.replace(/^file:\/\/file:\/\//, 'file://')
                    
                    logger.debug(`Playing native audio from: ${cleanUri}`)
                    
                    // Verify file exists before playing
                    const fileInfo = await FileSystem.getInfoAsync(cleanUri)
                    if (!fileInfo.exists) {
                        // Try alternative path format
                        const alternativePath = cleanUri.replace('file://', '')
                        const alternativeFileInfo = await FileSystem.getInfoAsync(alternativePath)
                        if (!alternativeFileInfo.exists) {
                            throw new Error(`File does not exist at either path:\n${cleanUri}\n${alternativePath}`)
                        }
                        logger.debug(`File exists at alternative path with size: ${alternativeFileInfo.size} bytes`)
                        await play({ audioUri: alternativePath })
                    } else {
                        logger.debug(`File exists with size: ${fileInfo.size} bytes`)
                        await play({ audioUri: cleanUri })
                    }
                }
            }
        } catch (error) {
            logger.error('Error playing audio:', error)
            show({ 
                type: 'error', 
                message: `Failed to play audio file: ${error instanceof Error ? error.message : 'Unknown error'}`,
            })
        }
    }

    const handleOnSeekEnd = async (newtime: number) => {
        try {
            logger.log('Seeking to:', newtime)

            if (isPlaying) {
                await pause()
            }
            await updatePlaybackOptions({ position: newtime * 1000 })
        } catch (error) {
            logger.error('Error seeking audio:', error)
            show({ type: 'error', message: 'Failed to seek audio' })
        }
    }

    const handleSelection = ({
        dataPoint,
        index,
    }: {
        dataPoint: DataPoint
        index: number
    }) => {
        logger.log(`Selected data point index=${index}`, dataPoint)
        setSelectedDataPoint(dataPoint)
    }

    const handleTranscriptSelection = async ({ chunk }: { chunk: Chunk }) => {
        try {
            logger.log(`Selected transcript chunk`, chunk)
            await updatePlaybackOptions({ position: chunk.timestamp[0] * 1000 })
        } catch (error) {
            logger.error('Error seeking audio:', error)
            show({ type: 'error', message: 'Failed to seek audio' })
        }
    }

    const handleExport = () => {
        const isCompressed = activeFormat === 'compressed'
        const fileUri = isCompressed ? recording.compression?.compressedFileUri : recording.fileUri
        return isWeb ? handleSaveToDisk(fileUri, isCompressed) : handleShare(fileUri)
    }

    if (compact) {
        const { compression } = recording
        return (
            <View style={styles.compactContainer} testID={testID}>
                <IconButton
                    mode="contained"
                    icon={isPlaying ? 'pause' : 'play'}
                    size={22}
                    onPress={handlePlayPause}
                    style={styles.compactButton}
                    accessibilityLabel={isPlaying ? 'Pause' : 'Play'}
                />
                <View style={styles.compactInfo}>
                    <Text variant="bodyMedium" numberOfLines={1} style={styles.compactTitle}>
                        {recording.filename}
                    </Text>
                    <View style={styles.compactMeta}>
                        <Text variant="bodySmall" numberOfLines={1} style={styles.compactMetaText}>
                            {new Date(recording.createdAt ?? Date.now()).toLocaleString()}
                        </Text>
                        <Text variant="bodySmall" numberOfLines={1} style={styles.compactMetaText}>
                            {[
                                formatDuration(recording.durationMs),
                                formatBytes(compression?.size ?? recording.size, 1),
                                (compression?.format ?? 'wav').toUpperCase(),
                            ].join(' · ')}
                        </Text>
                    </View>
                </View>
                <View style={styles.compactActions}>
                    {onActionPress && (
                        <IconButton
                            icon="waveform"
                            size={22}
                            onPress={onActionPress}
                            style={styles.compactButton}
                            accessibilityLabel={actionText ?? 'Visualize'}
                        />
                    )}
                    <IconButton
                        icon={isWeb ? 'download' : 'share'}
                        size={22}
                        onPress={handleExport}
                        style={styles.compactButton}
                        accessibilityLabel={isWeb ? 'Save' : 'Share'}
                    />
                    {onDelete && (
                        <IconButton
                            icon="delete"
                            size={22}
                            iconColor={theme.colors.error}
                            onPress={onDelete}
                            style={styles.compactButton}
                            accessibilityLabel="Delete"
                        />
                    )}
                </View>
            </View>
        )
    }

    return (
        <View style={styles.container} testID={testID}>
            <View style={styles.header}>
                <View style={styles.titleContainer}>
                    <Text style={styles.title}>{recording.filename}</Text>
                    <Text style={styles.subtitle}>
                        {new Date(recording.createdAt ?? Date.now()).toLocaleString()}
                    </Text>
                </View>
                {recording.compression?.compressedFileUri && (
                    <View style={styles.formatBadge}>
                        <Text style={styles.formatText}>
                            {recording.compression.format.toUpperCase()}
                        </Text>
                    </View>
                )}
            </View>

            <RecordingStats
                duration={recording.durationMs}
                size={recording.size}
                sampleRate={recording.sampleRate}
                bitDepth={recording.bitDepth}
                channels={recording.channels}
                compression={recording.compression}
            />

            <View style={styles.playbackContainer}>
                <Button
                    mode="contained"
                    onPress={handlePlayPause}
                    style={{ flex: 1 }}
                    icon={isPlaying ? 'pause' : 'play'}
                >
                    {isPlaying ? 'Pause' : (isWeb ? 'Play' : `Play ${activeFormat === 'compressed' ? '(Compressed)' : ''}`)}
                </Button>
                
                {recording.compression?.compressedFileUri && !isWeb && (
                    <Button
                        mode="outlined"
                        onPress={() => setActiveFormat(activeFormat === 'wav' ? 'compressed' : 'wav')}
                        icon="swap-horizontal"
                    >
                        {activeFormat === 'wav' ? 'OPUS' : 'WAV'}
                    </Button>
                )}
            </View>

            <View style={styles.actionButtons}>
                <View style={styles.primaryActions}>
                    {onActionPress && (
                        <Button
                            mode="contained-tonal"
                            onPress={onActionPress}
                            style={{ flex: 1 }}
                            icon="waveform"
                        >
                            {actionText ?? 'Visualize'}
                        </Button>
                    )}
                </View>

                <View style={styles.secondaryActions}>
                    {!isWeb && (
                        <Button
                            mode="outlined"
                            onPress={handleExport}
                            icon="share"
                        >
                            Share
                        </Button>
                    )}

                    {isWeb && (
                        <Button
                            mode="outlined"
                            onPress={handleExport}
                            icon="download"
                        >
                            Save
                        </Button>
                    )}

                    {onDelete && (
                        <Button
                            mode="outlined"
                            buttonColor={theme.colors.errorContainer}
                            textColor={theme.colors.error}
                            onPress={onDelete}
                            icon="delete"
                        >
                            {''}
                        </Button>
                    )}
                </View>
            </View>

            {extractAnalysis && (
                <View style={{ marginTop: 20, gap: 10 }}>
                    <Button
                        mode="outlined"
                        icon="equalizer"
                        onPress={async () => {
                            const newFeatures = await openDrawer<AudioFeaturesOptions>({
                                initialData: features,
                                containerType: 'scrollview',
                                footerType: 'confirm_cancel',
                                render: ({ state, onChange }) => (
                                    <FeatureSelection
                                        features={state.data}
                                        onChange={onChange}
                                    />
                                ),
                            })
                            if(newFeatures) {
                                setFeatures(newFeatures)
                            }
                        }}
                    >
                        Audio Features Extraction
                    </Button>
                    <View style={styles.segmentDurationContainer}>
                        <SegmentDurationSelector
                            value={segmentDuration}
                            onChange={(newDuration) => {
                                setSegmentDuration(newDuration)
                                setSelectedDataPoint(undefined)
                            }}
                            maxDurationMs={recording.durationMs}
                        />
                    </View>
                </View>
            )}

            {processing && <View style={{ justifyContent: 'center', alignItems: 'center', marginVertical: 20 }}><ActivityIndicator /></View>}

            {!processing && audioAnalysis && (
                <View style={styles.infoSection} onLayout={handleMelLayout}>
                    <View style={{ flexDirection: 'row', marginBottom: 8, gap: 8 }}>
                        <Button
                            mode={vizMode === 'waveform' ? 'contained' : 'outlined'}
                            onPress={() => setVizMode('waveform')}
                            compact
                        >
                            Waveform
                        </Button>
                        <Button
                            mode={vizMode === 'melSpectrogram' ? 'contained' : 'outlined'}
                            onPress={() => setVizMode('melSpectrogram')}
                            compact
                            disabled={!liveMelData}
                        >
                            Mel Spectrogram
                        </Button>
                    </View>
                    {vizMode === 'waveform' ? (
                        <AudioVisualizer
                            {...visualConfig}
                            playing={isPlaying}
                            font={font ?? undefined}
                            onSelection={handleSelection}
                            currentTime={position / 1000}
                            resetTrigger={audioAnalysis}
                            audioData={audioAnalysis}
                            onSeekEnd={handleOnSeekEnd}
                            disableTapSelection={false}
                            enableInertia
                            theme={visualizerTheme}
                        />
                    ) : (
                        <MelSpectrogramVisualizer
                            data={liveMelData}
                            width={containerWidth}
                            height={200}
                        />
                    )}
                </View>
            )}

            {selectedDataPoint && (
                <View>
                    <SegmentAnalyzer
                        dataPoint={selectedDataPoint}
                        fileUri={audioUri}
                        sampleRate={recording.sampleRate}
                        onError={(error) => show({ 
                            type: 'error', 
                            message: error.message, 
                        })}
                        analysisConfig={{
                            segmentDurationMs: segmentDuration,
                            features,
                        }}
                    />
                </View>
            )}

            {showTranscript && recording.transcripts && (
                <Transcript
                    transcribedData={recording.transcripts}
                    currentTimeMs={position}
                    onSelectChunk={handleTranscriptSelection}
                />
            )}
        </View>
    )
}
