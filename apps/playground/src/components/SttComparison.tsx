import React, { memo, useMemo } from 'react'

import { Platform, Pressable, StyleSheet, View } from 'react-native'

import type { AppTheme } from '@siteed/design-system'
import { Text, useTheme } from '@siteed/design-system'

// Written by benchmarks/stt/stt.py from the published receipts.
import published from '../../../../benchmarks/stt/comparison.json'
import { ENGINES } from '../sttBenchmark/suite'

interface Row {
    engine_id: string
    device: string
    tier: string
    package_version: string
    accelerator: string
    wer_percent: number
    file_rtfx: number | null
    live_rtfx: number | null
    file_peak_mib: number | null
    receipt_sha256: string
}

const ROWS: Row[] = published.rows
const TIERS = ['phone', 'desktop', 'browser']
const DEVICES = [...new Map(ROWS.map((row) => [row.device, row.tier]))]
    .sort(([a, tierA], [b, tierB]) => TIERS.indexOf(tierA) - TIERS.indexOf(tierB) || a.localeCompare(b))
    .map(([device]) => device)
const NEAREST = { ios: 'iPhone', android: 'Pixel', web: 'Chrome' }[Platform.OS as string] ?? ''
export const NEAREST_DEVICE = DEVICES.find((name) => name.startsWith(NEAREST)) ?? DEVICES[0]

const getStyles = (theme: AppTheme) =>
    StyleSheet.create({
        panel: { gap: 12, padding: 16, borderRadius: 16, backgroundColor: theme.colors.surface },
        title: { fontSize: 20, fontWeight: '700', color: theme.colors.onSurface },
        body: { color: theme.colors.onSurfaceVariant },
        chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
        chip: {
            minHeight: 40,
            justifyContent: 'center',
            paddingHorizontal: 14,
            borderWidth: 1,
            borderRadius: 20,
            borderColor: theme.colors.outline,
        },
        chipOn: { borderColor: theme.colors.primary, backgroundColor: theme.colors.primary },
        chipText: { color: theme.colors.onSurface },
        // The theme's onPrimary is a purple that is hard to read on its blue.
        chipTextOn: { color: '#ffffff', fontWeight: '600' },
        line: {
            flexDirection: 'row',
            alignItems: 'center',
            gap: 8,
            paddingVertical: 10,
            borderBottomWidth: StyleSheet.hairlineWidth,
            borderBottomColor: theme.colors.outlineVariant,
        },
        engine: { flex: 1 },
        name: { fontWeight: '600', color: theme.colors.onSurface },
        small: { fontSize: 12, color: theme.colors.onSurfaceVariant },
        cell: { width: 54, textAlign: 'right', color: theme.colors.onSurface, fontVariant: ['tabular-nums'] },
        head: { width: 54, textAlign: 'right', fontSize: 12, color: theme.colors.onSurfaceVariant },
    })

function versionOf(row: Row, packageName: string): string {
    const version = /^\d/.test(row.package_version) ? `${packageName} ${row.package_version}` : row.package_version
    return version.replace('@siteed/', '') + (row.accelerator === 'cpu' ? '' : `, ${row.accelerator.toUpperCase()}`)
}

interface SttComparisonProps {
    device: string
    onDevice: (device: string) => void
}

/** Published results, one device at a time. Drawn once, so it costs nothing during a run. */
export const SttComparison = memo(function SttComparison({ device, onDevice }: SttComparisonProps) {
    const theme = useTheme()
    const styles = useMemo(() => getStyles(theme), [theme])
    const rows = ROWS.filter((row) => row.device === device).sort((a, b) => a.wer_percent - b.wer_percent)
    const hasMemory = rows.some((row) => row.file_peak_mib !== null)
    return (
        <View style={styles.panel} testID="stt-comparison">
            <Text style={styles.title}>Published results</Text>
            <Text style={styles.body}>200 clips in English, most accurate first. Speed is a multiple of real time.</Text>
            <View style={styles.chips} accessibilityRole="radiogroup">
                {DEVICES.map((name) => (
                    <Pressable
                        key={name}
                        accessibilityRole="radio"
                        accessibilityState={{ checked: name === device }}
                        onPress={() => onDevice(name)}
                        style={[styles.chip, name === device && styles.chipOn]}
                    >
                        <Text style={[styles.chipText, name === device && styles.chipTextOn]}>{name}</Text>
                    </Pressable>
                ))}
            </View>
            <View>
                <View style={styles.line}>
                    <Text style={[styles.engine, styles.small]}>Engine</Text>
                    <Text style={styles.head}>Errors</Text>
                    <Text style={styles.head}>Speed</Text>
                    <Text style={styles.head}>Live</Text>
                    {hasMemory ? <Text style={styles.head}>MiB</Text> : null}
                </View>
                {rows.map((row) => {
                    const engine = ENGINES.find(({ id }) => id === row.engine_id)
                    return (
                        <View key={row.receipt_sha256} style={styles.line} testID={`stt-compare-${row.engine_id}`}>
                            <View style={styles.engine}>
                                <Text style={styles.name}>{engine?.name ?? row.engine_id}</Text>
                                <Text style={styles.small}>{versionOf(row, engine?.package ?? '')}</Text>
                            </View>
                            <Text style={styles.cell}>{row.wer_percent.toFixed(1)}%</Text>
                            <Text style={styles.cell}>{row.file_rtfx === null ? '–' : `${row.file_rtfx.toFixed(1)}x`}</Text>
                            <Text style={styles.cell}>{row.live_rtfx === null ? '–' : `${row.live_rtfx.toFixed(1)}x`}</Text>
                            {hasMemory ? (
                                <Text style={styles.cell}>{row.file_peak_mib === null ? '–' : Math.round(row.file_peak_mib)}</Text>
                            ) : null}
                        </View>
                    )
                })}
            </View>
            <Text style={styles.small}>
                TinyASR has a separate file for each group of languages. The one here covers English, Russian and Ukrainian.
            </Text>
        </View>
    )
})
