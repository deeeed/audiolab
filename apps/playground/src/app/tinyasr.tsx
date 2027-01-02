import React, { useEffect, useMemo } from 'react'
import { StyleSheet, View } from 'react-native'

import type { AppTheme } from '@siteed/design-system'
import { Button, Notice, ScreenWrapper, Text, useTheme } from '@siteed/design-system'

import { setAgenticPageState } from '../agentic-bridge'
import { useScreenHeader } from '../hooks/useScreenHeader'
import { useTinyAsrDemo } from '../hooks/useTinyAsrDemo'

const getStyles = (theme: AppTheme) =>
    StyleSheet.create({
        container: {
            gap: theme.spacing.gap,
            paddingHorizontal: theme.padding.s,
            paddingBottom: theme.padding.l,
            paddingTop: theme.padding.s,
        },
        section: {
            gap: theme.spacing.gap,
            padding: theme.padding.s,
            borderRadius: theme.roundness,
            backgroundColor: theme.colors.surface,
        },
        title: { fontSize: 18, fontWeight: '700', color: theme.colors.onSurface },
        body: { color: theme.colors.onSurfaceVariant },
        row: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.gap },
        metric: {
            flexGrow: 1,
            minWidth: 130,
            padding: theme.padding.s,
            borderRadius: theme.roundness,
            backgroundColor: theme.colors.surfaceVariant,
        },
        metricLabel: { fontSize: 12, color: theme.colors.onSurfaceVariant },
        metricValue: { fontSize: 18, fontWeight: '700', color: theme.colors.onSurface },
        transcript: {
            minHeight: 96,
            padding: theme.padding.s,
            borderRadius: theme.roundness,
            backgroundColor: theme.colors.primaryContainer,
        },
        transcriptText: { fontSize: 16, color: theme.colors.onPrimaryContainer },
    })

export default function TinyAsrScreen() {
    const theme = useTheme()
    const styles = useMemo(() => getStyles(theme), [theme])
    const demo = useTinyAsrDemo()
    const { error, load, loadMs, phase, result, startListening, status, stopListening, transcribeSample, transcript } = demo
    const ready = phase === 'ready'

    useScreenHeader({ title: 'TinyASR', backBehavior: { fallbackUrl: '/more' } })

    useEffect(() => {
        setAgenticPageState({ error, loadMs, phase, result, status, transcript })
    }, [error, loadMs, phase, result, status, transcript])

    return (
        <ScreenWrapper withScrollView useInsets={false} contentContainerStyle={styles.container} testID="tinyasr-screen">
            <View style={styles.section}>
                <Text style={styles.title}>English on this device</Text>
                <Text style={styles.body}>
                    The first load downloads 37 MB. After that, transcription works offline and no audio leaves the device.
                </Text>
                {loadMs === null ? (
                    <Button
                        mode="contained"
                        loading={phase === 'loading'}
                        disabled={phase === 'loading'}
                        onPress={() => void load()}
                        testID="tinyasr-load"
                    >
                        Load model
                    </Button>
                ) : (
                    <View style={styles.row}>
                        <Button mode="contained" disabled={!ready} onPress={() => void transcribeSample(false)} testID="tinyasr-file">
                            Transcribe sample
                        </Button>
                        <Button mode="outlined" disabled={!ready} onPress={() => void transcribeSample(true)} testID="tinyasr-live-file">
                            Stream sample
                        </Button>
                        {phase === 'starting' || phase === 'listening' || phase === 'stopping' ? (
                            <Button
                                mode="contained"
                                disabled={phase === 'stopping'}
                                onPress={() => void stopListening()}
                                testID="tinyasr-stop"
                            >
                                Stop
                            </Button>
                        ) : (
                            <Button mode="outlined" disabled={!ready} onPress={() => void startListening()} testID="tinyasr-mic">
                                Use microphone
                            </Button>
                        )}
                    </View>
                )}
                {status ? <Text style={styles.body}>{status}</Text> : null}
                {error ? <Notice type="error" title="TinyASR failed" message={error} /> : null}
            </View>

            <View style={styles.section}>
                <Text style={styles.title}>Transcript</Text>
                <View style={styles.transcript}>
                    <Text style={styles.transcriptText} testID="tinyasr-transcript">
                        {transcript || (phase === 'listening' ? 'Listening…' : 'Nothing transcribed yet.')}
                    </Text>
                </View>
                <View style={styles.row}>
                    <View style={styles.metric}>
                        <Text style={styles.metricLabel}>Load time</Text>
                        <Text style={styles.metricValue}>{loadMs === null ? '–' : `${Math.round(loadMs)} ms`}</Text>
                    </View>
                    <View style={styles.metric}>
                        <Text style={styles.metricLabel}>Speed{result ? `, ${result.source}` : ''}</Text>
                        <Text style={styles.metricValue}>{result ? `${result.speed.toFixed(1)}x real time` : '–'}</Text>
                    </View>
                    <View style={styles.metric}>
                        <Text style={styles.metricLabel}>Audio</Text>
                        <Text style={styles.metricValue}>{result ? `${(result.audioMs / 1000).toFixed(1)} s` : '–'}</Text>
                    </View>
                </View>
            </View>
        </ScreenWrapper>
    )
}
