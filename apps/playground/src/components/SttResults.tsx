import React, { useEffect, useMemo, useState } from 'react'

import { StyleSheet, View } from 'react-native'

import type { AppTheme } from '@siteed/design-system'
import { Button, Text, useTheme } from '@siteed/design-system'

import type { EngineSummary } from '../sttBenchmark/runner'

const COPY_LABEL = 'Copy results'

const getStyles = (theme: AppTheme) =>
    StyleSheet.create({
        panel: { gap: 12, padding: 16, borderRadius: 16, backgroundColor: theme.colors.surface },
        title: { fontSize: 20, fontWeight: '700', color: theme.colors.onSurface },
        body: { color: theme.colors.onSurfaceVariant },
        card: { gap: 10, padding: 14, borderRadius: 12, backgroundColor: theme.colors.surfaceVariant },
        name: { fontSize: 16, fontWeight: '600', color: theme.colors.onSurface },
        figures: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 28, rowGap: 10 },
        value: { fontSize: 24, lineHeight: 30, fontWeight: '700', color: theme.colors.onSurface },
        small: { fontSize: 13, color: theme.colors.onSurfaceVariant },
        errorText: { color: theme.colors.error },
        row: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
    })

function Figure({ value, label }: { value: string; label: string }) {
    const theme = useTheme()
    const styles = useMemo(() => getStyles(theme), [theme])
    return (
        <View>
            <Text style={styles.value}>{value}</Text>
            <Text style={styles.small}>{label}</Text>
        </View>
    )
}

function ResultCard({ summary }: { summary: EngineSummary }) {
    const theme = useTheme()
    const styles = useMemo(() => getStyles(theme), [theme])
    const { engineId, engineName, error, fileSpeed, liveSpeed, previewWer, receipt } = summary
    const peak = receipt?.memory.file_peak_mib
    return (
        <View style={styles.card} testID={`stt-result-${engineId}`}>
            <Text style={styles.name}>{engineName}</Text>
            {receipt && previewWer !== null && fileSpeed !== null ? (
                <View style={styles.figures}>
                    <Figure value={`${(previewWer * 100).toFixed(1)}%`} label="word errors, estimate" />
                    <Figure value={`${fileSpeed.toFixed(1)}x`} label="real time" />
                    {liveSpeed === null ? null : <Figure value={`${liveSpeed.toFixed(1)}x`} label="streaming" />}
                    <Figure value={`${(receipt.cold_load_ms / 1000).toFixed(1)} s`} label="to load" />
                    {peak == null ? null : <Figure value={`${Math.round(peak)} MiB`} label="peak memory" />}
                </View>
            ) : (
                <Text style={styles.errorText}>{error}</Text>
            )}
        </View>
    )
}

interface SttResultsProps {
    summaries: EngineSummary[]
    running: boolean
    onCopy: () => Promise<boolean>
    onExport: () => void
}

/** The runs of this device, the most accurate engine first. */
export function SttResults({ summaries, running, onCopy, onExport }: SttResultsProps) {
    const theme = useTheme()
    const styles = useMemo(() => getStyles(theme), [theme])
    const [copyLabel, setCopyLabel] = useState(COPY_LABEL)

    useEffect(() => {
        if (copyLabel === COPY_LABEL) return
        const timer = setTimeout(() => setCopyLabel(COPY_LABEL), 2000)
        return () => clearTimeout(timer)
    }, [copyLabel])

    if (summaries.length === 0) return null
    const ranked = [...summaries].sort((a, b) => (a.previewWer ?? Infinity) - (b.previewWer ?? Infinity))
    const clips = summaries.find((summary) => summary.receipt)?.receipt?.file.clips.length
    return (
        <View style={styles.panel} testID="stt-results">
            <Text style={styles.title}>{running ? 'Results so far' : 'Your results'}</Text>
            {clips === undefined ? null : (
                <Text style={styles.body}>
                    {clips} clips on this device, most accurate first. At 10x real time, 10 seconds of audio take 1
                    second. The word errors are counted in a simpler way than for the published results, so they can differ a little.
                </Text>
            )}
            {ranked.map((summary) => (
                <ResultCard key={summary.engineId} summary={summary} />
            ))}
            {running ? null : (
                <View style={styles.row}>
                    <Button
                        mode="contained"
                        textColor="#ffffff"
                        disabled={clips === undefined}
                        onPress={() => void onCopy().then((copied) => setCopyLabel(copied ? 'Copied' : 'Could not copy'))}
                        testID="stt-copy"
                    >
                        {copyLabel}
                    </Button>
                    <Button mode="outlined" disabled={clips === undefined} onPress={onExport} testID="stt-export">
                        Export JSON
                    </Button>
                </View>
            )}
        </View>
    )
}
