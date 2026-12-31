// playground/src/app/(tabs)/files.tsx
import { useCallback, useEffect, useMemo, useState } from 'react'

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
} from '@siteed/design-system'
import { getLogger } from '@siteed/react-native-logger'

import { AudioRecordingView } from '../../component/AudioRecordingView'
import { useAudioFiles } from '../../context/AudioFilesProvider'
import { useDeleteRecordings } from '../../hooks/useDeleteRecordings'
import { countRecordings, formatBytes, isWeb } from '../../utils/utils'
const logger = getLogger('FilesScreen')

const getStyles = ({ theme, insets }: { theme: AppTheme, insets?: { bottom: number, top: number } }) => {
    return StyleSheet.create({
        container: {
            flex: 1,
            backgroundColor: theme.colors.background,
        },
        contentContainer: {
            gap: 6,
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
        },
        confirmText: {
            color: theme.colors.error,
        },
    })
}

const FilesScreen = () => {
    const [confirmVisible, setConfirmVisible] = useState(false)
    const [clearing, setClearing] = useState(false)
    const deleteRecordings = useDeleteRecordings()
    const router = useRouter()
    const theme = useTheme()
    const { bottom, top } = useSafeAreaInsets()
    const styles = useMemo(() => getStyles({ theme, insets: { bottom, top } }), [theme, bottom, top])

    const {
        ready,
        files,
        totalAudioStorageSize,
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

    // Enter and Space cancel until the user moves to the other button
    useEffect(() => {
        if (!confirmVisible || !isWeb) return
        let frame = 0
        // The dialog mounts a few frames after it is made visible
        const focusCancel = () => {
            const button = document.querySelector<HTMLElement>(
                '[data-testid="clear-directory-dialog-cancel-button"]'
            )
            if (button) button.focus()
            else frame = requestAnimationFrame(focusCancel)
        }
        focusCancel()
        return () => cancelAnimationFrame(frame)
    }, [confirmVisible])

    const handleClear = useCallback(async () => {
        setConfirmVisible(false)
        setClearing(true)
        await deleteRecordings(files)
        setClearing(false)
    }, [deleteRecordings, files])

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
                        onDelete={() => deleteRecordings([item])}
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
                    notice={`This deletes ${countRecordings(files.length)} (${formatBytes(totalAudioStorageSize)}) from this device. You can undo it for a few seconds.`}
                    confirmButton={{
                        label: 'Delete all',
                        onPress: handleClear,
                        mode: 'text',
                        labelStyle: styles.confirmText,
                    }}
                    cancelButton={{ mode: 'contained' }}
                    onDismiss={() => setConfirmVisible(false)}
                    dialogStyle={styles.dialog}
                />
            </Portal>
        </View>
    )
}

export default FilesScreen
