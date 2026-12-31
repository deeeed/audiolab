import { useLocalSearchParams } from 'expo-router'
import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Platform, StyleSheet, View } from 'react-native'

import type { AppTheme } from '@siteed/design-system'
import { Button, LabelSwitch, Notice, ScreenWrapper, Text, useTheme } from '@siteed/design-system'

import { setAgenticPageState } from '../agentic-bridge'
import { SttComparison } from '../components/SttComparison'
import { useScreenHeader } from '../hooks/useScreenHeader'
import { useSttBenchmark } from '../hooks/useSttBenchmark'
import type { EngineSummary } from '../sttBenchmark/runner'
import { MANIFEST, downloadBytes } from '../sttBenchmark/suite'

const SIZES = [
    { label: 'Quick, 10 clips', clips: 10 },
    { label: 'Short, 40 clips', clips: 40 },
    { label: `Full, ${MANIFEST.clips.length} clips`, clips: MANIFEST.clips.length },
]

const COPY_LABEL = 'Copy results'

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
        result: {
            gap: 4,
            padding: theme.padding.s,
            borderRadius: theme.roundness,
            backgroundColor: theme.colors.surfaceVariant,
        },
        resultName: { fontWeight: '700', color: theme.colors.onSurface },
        errorText: { color: theme.colors.error },
    })

function ResultCard({ summary }: { summary: EngineSummary }) {
    const theme = useTheme()
    const styles = useMemo(() => getStyles(theme), [theme])
    const { receipt } = summary
    const peak = receipt?.memory.file_peak_mib
    return (
        <View style={styles.result} testID={`stt-result-${summary.engineId}`}>
            <Text style={styles.resultName}>{summary.engineName}</Text>
            {receipt && summary.previewWer !== null && summary.fileSpeed !== null ? (
                <>
                    <Text style={styles.body}>
                        {(summary.previewWer * 100).toFixed(1)}% word errors, preview
                    </Text>
                    <Text style={styles.body}>
                        {summary.fileSpeed.toFixed(1)}x real time
                        {summary.liveSpeed === null ? '' : `, live ${summary.liveSpeed.toFixed(1)}x`}
                    </Text>
                    <Text style={styles.body}>
                        Loaded in {Math.round(receipt.cold_load_ms)} ms
                        {peak == null ? '' : `, up to ${Math.round(peak)} MiB of memory`}
                    </Text>
                </>
            ) : (
                <Text style={styles.errorText}>{summary.error}</Text>
            )}
        </View>
    )
}

type Params = Partial<Record<'autorun' | 'engines' | 'clips' | 'live' | 'cooldown' | 'clipsUrl' | 'collect', string>>

export default function SttBenchmarkScreen() {
    const theme = useTheme()
    const styles = useMemo(() => getStyles(theme), [theme])
    const params = useLocalSearchParams<Params>()
    const { cancel, copyResults, engines, error, exportReceipts, finishedRuns, run, running, status, summaries } =
        useSttBenchmark()
    const [selected, setSelected] = useState<string[]>(() => params.engines?.split(',') ?? [engines[0].id])
    const [clipCount, setClipCount] = useState(() => Number(params.clips) || SIZES[0].clips)
    const [live, setLive] = useState(params.live !== '0')
    const [copyLabel, setCopyLabel] = useState(COPY_LABEL)
    const startedRef = useRef(false)

    useScreenHeader({ title: 'Speech-to-Text Benchmark', backBehavior: { fallbackUrl: '/more' } })

    const settings = {
        engineIds: selected,
        clipCount,
        live,
        cooldownS: params.cooldown ? Number(params.cooldown) || 0 : selected.length > 1 ? 60 : 0,
        clipsUrl: params.clipsUrl,
        collectUrl: params.collect,
    }

    // A link with autorun=1 starts the run, so a computer can drive a release build.
    useEffect(() => {
        if (params.autorun !== '1' || startedRef.current) return
        startedRef.current = true
        void run(settings)
    })

    useEffect(() => {
        setAgenticPageState({ error, finishedRuns, running, status, selected, clipCount, live, summaries })
    }, [clipCount, error, finishedRuns, live, running, selected, status, summaries])

    useEffect(() => {
        if (copyLabel === COPY_LABEL) return
        const timer = setTimeout(() => setCopyLabel(COPY_LABEL), 2000)
        return () => clearTimeout(timer)
    }, [copyLabel])

    const downloadMb = engines
        .filter((engine) => selected.includes(engine.id))
        .reduce((sum, engine) => sum + downloadBytes(engine) / 1e6, 0)
    const hasReceipts = summaries.some((summary) => summary.receipt)

    return (
        <ScreenWrapper withScrollView useInsets={false} contentContainerStyle={styles.container} testID="stt-benchmark-screen">
            <View style={styles.section}>
                <Text style={styles.title}>Engines</Text>
                <Text style={styles.body}>
                    Every engine transcribes the same recorded sentences on this device. For fair numbers, unplug the charger,
                    close other apps and keep this screen open.
                </Text>
                {engines.map((engine) => (
                    <LabelSwitch
                        key={engine.id}
                        label={`${engine.name}, ${Math.round(downloadBytes(engine) / 1e6)} MB`}
                        value={selected.includes(engine.id)}
                        disabled={running}
                        onValueChange={(on) =>
                            setSelected((previous) =>
                                on ? [...previous, engine.id] : previous.filter((id) => id !== engine.id),
                            )
                        }
                    />
                ))}
                {Platform.OS === 'web' ? (
                    <Text style={styles.body}>
                        To run Whisper, Moonshine small or medium, Sherpa-ONNX Zipformer or Parakeet TDT 0.6B v2 in this benchmark,
                        use the phone apps.
                    </Text>
                ) : null}
            </View>

            <View style={styles.section}>
                <Text style={styles.title}>Length</Text>
                <View style={styles.row}>
                    {SIZES.map(({ label, clips }) => (
                        <Button
                            key={clips}
                            mode={clipCount === clips ? 'contained' : 'outlined'}
                            disabled={running}
                            onPress={() => setClipCount(clips)}
                            testID={`stt-clips-${clips}`}
                        >
                            {label}
                        </Button>
                    ))}
                </View>
                <LabelSwitch label="Also test live transcription" value={live} disabled={running} onValueChange={setLive} />
                <Text style={styles.body}>Downloads up to {Math.round(downloadMb)} MB of models, plus the audio, the first time.</Text>
                <Button
                    mode="contained"
                    disabled={!running && selected.length === 0}
                    onPress={() => (running ? cancel() : void run(settings))}
                    testID={running ? 'stt-cancel' : 'stt-run'}
                >
                    {running ? 'Cancel' : 'Run benchmark'}
                </Button>
                {status ? <Text style={styles.body} testID="stt-status">{status}</Text> : null}
                {error ? <Notice type="error" title="Benchmark failed" message={error} /> : null}
            </View>

            {summaries.length > 0 ? (
                <View style={styles.section}>
                    <Text style={styles.title}>Results</Text>
                    {summaries.map((summary) => (
                        <ResultCard key={summary.engineId} summary={summary} />
                    ))}
                    <View style={styles.row}>
                        <Button
                            mode="contained"
                            disabled={running || !hasReceipts}
                            onPress={() => void copyResults().then((copied) => setCopyLabel(copied ? 'Copied' : 'Could not copy'))}
                            testID="stt-copy"
                        >
                            {copyLabel}
                        </Button>
                        <Button mode="outlined" disabled={running || !hasReceipts} onPress={() => void exportReceipts()} testID="stt-export">
                            Export JSON
                        </Button>
                    </View>
                </View>
            ) : null}

            <SttComparison summaries={summaries} />
        </ScreenWrapper>
    )
}
