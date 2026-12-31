// playground/src/app/(tabs)/files.tsx
import { useCallback, useMemo, useState } from 'react'

import { useFocusEffect, useRouter } from 'expo-router'
import { FlatList, StyleSheet, View } from 'react-native'
import { Portal, Text } from 'react-native-paper'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import type {
    AppTheme } from '@siteed/design-system'
import {
    Button,
    ConfirmDialog,
    RefreshControl,
    Result,
    ScreenWrapper,
    Skeleton,
    useTheme,
    useToast,
} from '@siteed/design-system'
import type { AudioRecording } from '@siteed/audio-studio'
import { getLogger } from '@siteed/react-native-logger'


import { AudioRecordingView } from '../../component/AudioRecordingView'
import { useAudioFiles } from '../../context/AudioFilesProvider'
import { formatBytes } from '../../utils/utils'
const logger = getLogger('FilesScreen')

const getStyles = ({ theme, insets }: { theme: AppTheme, insets?: { bottom: number, top: number } }) => {
    return StyleSheet.create({
        container: {
            flex: 1,
            backgroundColor: theme.colors.background,
        },
        contentContainer: {
            gap: theme.spacing.gap ?? 10,
            paddingHorizontal: theme.padding.s,
            paddingBottom: (insets?.bottom ?? 0) + 16,
            paddingTop: 0,
        },
        headerContainer: {
            flexDirection: 'row',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 8,
            paddingHorizontal: theme.margin.s,
            paddingTop: 10,
        },
        summary: {
            flexShrink: 1,
            color: theme.colors.onSurfaceVariant,
        },
        listContainer: {
            flex: 1,
            backgroundColor: theme.colors.background,
        },
        // The dialog centers itself, so its default side margin would push it off narrow screens
        dialog: {
            width: '90%',
            marginHorizontal: 0,
        },
        clearButton: {
            backgroundColor: theme.dark ? '#CF6679' : 'red',
            borderRadius: 4,
        },
        clearButtonText: {
            color: theme.dark ? '#000' : 'white',
        }
    })
}

const countRecordings = (count: number) =>
    `${count} recording${count === 1 ? '' : 's'}`

const FilesScreen = () => {
    const { show } = useToast()
    const [confirmVisible, setConfirmVisible] = useState(false)
    const [clearing, setClearing] = useState(false)
    const router = useRouter()
    const theme = useTheme()
    const { bottom, top } = useSafeAreaInsets()
    const styles = useMemo(() => getStyles({ theme, insets: { bottom, top } }), [theme, bottom, top])

    const {
        ready,
        files,
        totalAudioStorageSize,
        removeFile,
        clearFiles,
        refreshFiles,
    } = useAudioFiles()

    useFocusEffect(
        useCallback(() => {
            let isActive = true
            
            const loadFiles = async () => {
                if (isActive) {
                    logger.debug('Screen focused, refreshing files')
                    await refreshFiles()
                }
            }
            
            loadFiles()
            
            return () => {
                isActive = false
            }
        }, [refreshFiles])
    )

    const handleDelete = useCallback(
        async (recording: AudioRecording) => {
            logger.debug(`Deleting recording: ${recording.filename}`)
            try {
                await removeFile(recording)
                show({ type: 'success', message: 'Recording deleted' })
            } catch (error) {
                logger.error(
                    `Failed to delete recording: ${recording.filename}`,
                    error
                )
                show({ type: 'error', message: 'Failed to delete recording' })
            }
        },
        [removeFile, show]
    )

    const handleClear = useCallback(async () => {
        setConfirmVisible(false)
        setClearing(true)
        try {
            const { removed, failed } = await clearFiles()
            if (failed > 0) {
                show({
                    type: 'error',
                    message: `Removed ${countRecordings(removed)}`,
                    subMessage: `${failed} could not be removed. Try again.`,
                })
            } else {
                show({ type: 'success', message: `Removed ${countRecordings(removed)}` })
            }
        } catch (error) {
            logger.error('Failed to clear recordings', error)
            show({ type: 'error', message: 'Could not clear recordings. Try again.' })
        } finally {
            setClearing(false)
        }
    }, [clearFiles, show])

    if (!ready) {
        return (
            <ScreenWrapper style={styles.container}>
                <Skeleton
                    items={[
                        { circles: 1, bars: 3 },
                        { circles: 1, bars: 3 },
                    ]}
                />
            </ScreenWrapper>
        )
    }

    if (!files || files.length === 0) {
        return (
            <ScreenWrapper style={styles.container}>
                <Result
                    title="No recordings found"
                    status="info"
                    style={{ padding: 20 }}
                    buttonText="Record"
                    onButtonPress={() => {
                        router.navigate('/record')
                    }}
                />
            </ScreenWrapper>
        )
    }

    return (
        <View style={styles.listContainer}>
            <FlatList
                testID="files-list"
                data={files}
                keyExtractor={(item, index) => `${item.fileUri}_${index}`}
                contentContainerStyle={styles.contentContainer}
                refreshControl={
                    <RefreshControl refreshing={false} onRefresh={refreshFiles} />
                }
                ListHeaderComponent={
                    <View style={styles.headerContainer}>
                        <Text variant="bodyMedium" style={styles.summary} testID="files-summary">
                            {countRecordings(files.length)} · {formatBytes(totalAudioStorageSize)}
                        </Text>
                        <Button
                            testID="clear-directory-button"
                            onPress={() => setConfirmVisible(true)}
                            disabled={clearing}
                            loading={clearing}
                            style={styles.clearButton}
                            textColor={styles.clearButtonText.color}
                        >
                            Clear Directory
                        </Button>
                    </View>
                }
                renderItem={({ item }) => (
                    <AudioRecordingView
                        recording={item}
                        onDelete={() => handleDelete(item)}
                        onActionPress={() => {
                            router.navigate(`(recordings)/${item.filename}`)
                        }}
                        actionText="Visualize"
                        compact
                        testID="recording-row"
                    />
                )}
            />
            <Portal>
                <ConfirmDialog
                    testID="clear-directory-dialog"
                    visible={confirmVisible}
                    title="Clear all recordings?"
                    notice={`This permanently deletes ${countRecordings(files.length)} (${formatBytes(totalAudioStorageSize)}) from this device.`}
                    confirmButton={{
                        label: 'Delete all',
                        onPress: handleClear,
                        style: styles.clearButton,
                        labelStyle: styles.clearButtonText,
                    }}
                    onDismiss={() => setConfirmVisible(false)}
                    dialogStyle={styles.dialog}
                />
            </Portal>
        </View>
    )
}

export default FilesScreen
