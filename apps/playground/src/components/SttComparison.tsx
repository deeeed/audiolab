import React, { useMemo } from 'react'
import { StyleSheet, View } from 'react-native'

import type { AppTheme } from '@siteed/design-system'
import { Text, useTheme } from '@siteed/design-system'

// Written by benchmarks/stt/stt.py from the published receipts.
import published from '../../../../benchmarks/stt/comparison.json'
import type { EngineSummary } from '../sttBenchmark/runner'
import { ENGINES, type SttEngineInfo } from '../sttBenchmark/suite'

interface Row {
    engine_id: string
    device: string
    tier: string
    package_version: string
    accelerator: string
    runtime: string
    wer_percent: number
    file_rtfx: number | null
    live_rtfx: number | null
    cold_load_ms: number | null
    file_peak_mib: number | null
    receipt_sha256: string
}

const PUBLISHED: Row[] = published.rows
const TIERS = ['this', 'phone', 'desktop', 'browser']

const getStyles = (theme: AppTheme) =>
    StyleSheet.create({
        section: {
            gap: theme.spacing.gap,
            padding: theme.padding.s,
            borderRadius: theme.roundness,
            backgroundColor: theme.colors.surface,
        },
        title: { fontSize: 18, fontWeight: '700', color: theme.colors.onSurface },
        body: { color: theme.colors.onSurfaceVariant },
        engine: {
            gap: 6,
            padding: theme.padding.s,
            borderRadius: theme.roundness,
            backgroundColor: theme.colors.surfaceVariant,
        },
        name: { fontWeight: '700', color: theme.colors.onSurface },
        small: { fontSize: 12, color: theme.colors.onSurfaceVariant },
    })

function thisDevice({ engineId, fileSpeed, liveSpeed, previewWer, receipt }: EngineSummary): Row[] {
    if (!receipt || previewWer === null) return []
    return [
        {
            engine_id: engineId,
            device: `This device, ${receipt.file.clips.length} clips, preview`,
            tier: 'this',
            package_version: receipt.engine.package_version,
            accelerator: receipt.engine.accelerator,
            runtime: receipt.engine.runtime,
            wer_percent: previewWer * 100,
            file_rtfx: fileSpeed,
            live_rtfx: liveSpeed,
            cold_load_ms: receipt.cold_load_ms,
            file_peak_mib: receipt.memory.file_peak_mib,
            receipt_sha256: 'this-device',
        },
    ]
}

function figures(row: Row, engine: SttEngineInfo): string {
    const live = engine.segmentation === 'whole-clip' ? 'live' : `live, ${engine.segmentation}`
    return [
        `${row.wer_percent.toFixed(1)}% word errors`,
        row.file_rtfx === null ? 'speed withheld, computer was busy' : `${row.file_rtfx.toFixed(1)}x (file, ${engine.segmentation})`,
        row.live_rtfx === null ? null : `${row.live_rtfx.toFixed(1)}x (${live})`,
        row.cold_load_ms === null ? null : `loads in ${Math.round(row.cold_load_ms)} ms`,
        row.file_peak_mib === null ? null : `${Math.round(row.file_peak_mib)} MiB at most`,
    ]
        .filter(Boolean)
        .join(' · ')
}

/** Published results of other devices, with the runs of this one on top. */
export function SttComparison({ summaries }: { summaries: EngineSummary[] }) {
    const theme = useTheme()
    const styles = useMemo(() => getStyles(theme), [theme])
    const rows = [...summaries.flatMap(thisDevice), ...PUBLISHED]
    const engines = ENGINES.filter((engine) => rows.some((row) => row.engine_id === engine.id))
    if (engines.length === 0) return null
    return (
        <View style={styles.section} testID="stt-comparison">
            <Text style={styles.title}>Phone or computer</Text>
            <Text style={styles.body}>
                Published results on the same 200 clips, with the runs of this device on top. Speed is
                audio time divided by compute time.
            </Text>
            {engines.map((engine) => (
                <View key={engine.id} style={styles.engine} testID={`stt-compare-${engine.id}`}>
                    <Text style={styles.name}>
                        {engine.name}, {Math.round(engine.model.files.reduce((sum, file) => sum + file.bytes, 0) / 1e6)} MB
                    </Text>
                    {rows
                        .filter((row) => row.engine_id === engine.id)
                        .sort((a, b) => TIERS.indexOf(a.tier) - TIERS.indexOf(b.tier) || a.device.localeCompare(b.device))
                        .map((row) => (
                            <View key={`${row.device}-${row.receipt_sha256}`}>
                                <Text style={styles.body}>{row.device}</Text>
                                <Text style={styles.small}>{figures(row, engine)}</Text>
                                <Text style={styles.small}>
                                    {[...new Set([/^\d/.test(row.package_version) ? `${engine.package} ${row.package_version}` : row.package_version, row.runtime, row.accelerator.toUpperCase()])].join(', ')}
                                </Text>
                            </View>
                        ))}
                </View>
            ))}
            <Text style={styles.body}>
                This benchmark tests English only. TinyASR has a separate file for each group of languages. The one here covers
                English, Russian and Ukrainian, so its size says nothing about models that pack dozens of languages in one file.
            </Text>
        </View>
    )
}
