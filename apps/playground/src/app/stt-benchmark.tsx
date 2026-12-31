import React, { useEffect, useMemo, useRef, useState } from 'react'

import { Ionicons } from '@expo/vector-icons'
import { useLocalSearchParams } from 'expo-router'
import { Platform, Pressable, StyleSheet, View } from 'react-native'

import type { AppTheme } from '@siteed/design-system'
import { Button, LabelSwitch, Notice, ScreenWrapper, Text, useTheme } from '@siteed/design-system'

import { setAgenticPageState } from '../agentic-bridge'
import { NEAREST_DEVICE, SttComparison } from '../components/SttComparison'
import { SttResults } from '../components/SttResults'
import { SttRun } from '../components/SttRun'
import { useScreenHeader } from '../hooks/useScreenHeader'
import { useSttBenchmark } from '../hooks/useSttBenchmark'
import { MANIFEST, downloadBytes, type SttEngineInfo } from '../sttBenchmark/suite'

const SIZES = [
    { label: 'Quick', clips: 10 },
    { label: 'Short', clips: 40 },
    { label: 'Full', clips: MANIFEST.clips.length },
]
// Phones slow down when they get warm. A browser on a computer mostly does not.
const REST_S = Platform.OS === 'web' ? 0 : 60

const getStyles = (theme: AppTheme) =>
    StyleSheet.create({
        container: {
            width: '100%',
            maxWidth: 760,
            alignSelf: 'center',
            gap: 16,
            padding: 12,
            paddingBottom: 32,
        },
        panel: { gap: 16, padding: 16, borderRadius: 16, backgroundColor: theme.colors.surface },
        title: { fontSize: 20, fontWeight: '700', color: theme.colors.onSurface },
        subtitle: { fontSize: 16, fontWeight: '600', color: theme.colors.onSurface },
        body: { color: theme.colors.onSurfaceVariant },
        group: { gap: 8 },
        option: {
            flexDirection: 'row',
            alignItems: 'center',
            gap: 12,
            minHeight: 52,
            paddingHorizontal: 14,
            paddingVertical: 8,
            borderWidth: 1,
            borderRadius: 12,
            borderColor: theme.colors.outlineVariant,
        },
        optionOn: { borderColor: theme.colors.primary, backgroundColor: theme.colors.surfaceVariant },
        optionName: { flex: 1, fontSize: 16, color: theme.colors.onSurface },
        sizes: { flexDirection: 'row', gap: 8 },
        size: { flex: 1, flexDirection: 'column', justifyContent: 'center', gap: 0 },
    })

function EngineOption({ engine, on, onPress }: { engine: SttEngineInfo; on: boolean; onPress: () => void }) {
    const theme = useTheme()
    const styles = useMemo(() => getStyles(theme), [theme])
    return (
        <Pressable
            accessibilityRole="checkbox"
            accessibilityState={{ checked: on }}
            accessibilityLabel={engine.name}
            onPress={onPress}
            style={[styles.option, on && styles.optionOn]}
            testID={`stt-engine-${engine.id}`}
        >
            <Ionicons
                name={on ? 'checkbox' : 'square-outline'}
                size={22}
                color={on ? theme.colors.primary : theme.colors.outline}
            />
            <Text style={styles.optionName}>{engine.name}</Text>
            <Text style={styles.body}>{Math.round(downloadBytes(engine) / 1e6)} MB</Text>
        </Pressable>
    )
}

type Params = Partial<Record<'autorun' | 'engines' | 'clips' | 'live' | 'cooldown' | 'clipsUrl' | 'collect', string>>

export default function SttBenchmarkScreen() {
    const theme = useTheme()
    const styles = useMemo(() => getStyles(theme), [theme])
    const params = useLocalSearchParams<Params>()
    const { cancel, copyResults, engines, error, exportReceipts, finishedRuns, progress, run, running, stopping, summaries } =
        useSttBenchmark()
    const [selected, setSelected] = useState<string[]>(() => params.engines?.split(',') ?? [engines[0].id])
    const [clipCount, setClipCount] = useState(() => Number(params.clips) || SIZES[0].clips)
    // Slow, because the audio goes in piece by piece, so a visitor has to ask for it.
    const [live, setLive] = useState(params.live === undefined ? params.autorun === '1' : params.live !== '0')
    const startedRef = useRef(false)
    const [device, setDevice] = useState(NEAREST_DEVICE)

    useScreenHeader({ title: 'Speech-to-Text Benchmark', backBehavior: { fallbackUrl: '/more' } })

    const settings = {
        engineIds: selected,
        clipCount,
        live,
        cooldownS: params.cooldown === undefined ? REST_S : Number(params.cooldown) || 0,
        restFirst: params.cooldown !== undefined,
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
        setAgenticPageState({ error, finishedRuns, running, progress, selected, clipCount, live, summaries })
    }, [clipCount, error, finishedRuns, live, progress, running, selected, summaries])

    const chosen = engines.filter((engine) => selected.includes(engine.id))
    const downloadMb = Math.round(chosen.reduce((sum, engine) => sum + downloadBytes(engine) / 1e6, 0))
    const canStream = chosen.some((engine) => engine.streaming)
    const toggle = (id: string) =>
        setSelected((previous) => (previous.includes(id) ? previous.filter((other) => other !== id) : [...previous, id]))

    return (
        // The new key starts a run, and then its results, at the top of the page.
        <ScreenWrapper
            key={running ? 'run' : 'setup'}
            withScrollView
            useInsets={false}
            contentContainerStyle={styles.container}
            testID="stt-benchmark-screen"
        >
            {error ? <Notice type="error" title="Benchmark failed" message={error} /> : null}

            {progress ? (
                <SttRun
                    engines={chosen}
                    progress={progress}
                    live={live}
                    restS={settings.cooldownS}
                    restFirst={settings.restFirst}
                    stopping={stopping}
                    onCancel={cancel}
                />
            ) : null}

            <SttResults
                summaries={summaries}
                running={running}
                onCopy={copyResults}
                onExport={() => void exportReceipts()}
            />

            {progress ? null : (
                <View style={styles.panel} testID="stt-setup">
                    <View style={styles.group}>
                        <Text style={styles.title}>{summaries.length > 0 ? 'Run it again' : 'Test speech-to-text on this device'}</Text>
                        <Text style={styles.body}>
                            Each engine transcribes the same recordings here, without a server. You see how accurate and how
                            fast it is.
                        </Text>
                    </View>

                    <View style={styles.group}>
                        <Text style={styles.subtitle}>Engines</Text>
                        {engines.map((engine) => (
                            <EngineOption
                                key={engine.id}
                                engine={engine}
                                on={selected.includes(engine.id)}
                                onPress={() => toggle(engine.id)}
                            />
                        ))}
                        {Platform.OS === 'web' ? (
                            <Text style={styles.body}>
                                Whisper, Zipformer, Parakeet 0.6B and the larger Moonshine models only run in the phone app.
                            </Text>
                        ) : null}
                    </View>

                    <View style={styles.group}>
                        <Text style={styles.subtitle}>Number of clips</Text>
                        <View style={styles.sizes} accessibilityRole="radiogroup">
                            {SIZES.map(({ label, clips }) => (
                                <Pressable
                                    key={clips}
                                    accessibilityRole="radio"
                                    accessibilityState={{ checked: clipCount === clips }}
                                    onPress={() => setClipCount(clips)}
                                    style={[styles.option, styles.size, clipCount === clips && styles.optionOn]}
                                    testID={`stt-clips-${clips}`}
                                >
                                    <Text style={styles.subtitle}>{clips}</Text>
                                    <Text style={styles.body}>{label}</Text>
                                </Pressable>
                            ))}
                        </View>
                        {canStream ? (
                            <LabelSwitch label="Also test live transcription (slower)" value={live} onValueChange={setLive} />
                        ) : null}
                    </View>

                    <View style={styles.group}>
                        <Button
                            mode="contained"
                            textColor="#ffffff"
                            disabled={chosen.length === 0}
                            onPress={() => void run(settings)}
                            testID="stt-run"
                        >
                            {chosen.length === 0
                                ? 'Choose an engine'
                                : `Test ${chosen.length} ${chosen.length === 1 ? 'engine' : 'engines'}`}
                        </Button>
                        <Text style={styles.body}>
                            Downloads {downloadMb} MB of models and the recordings the first time.
                            {Platform.OS === 'web' ? '' : ' For fair numbers, unplug the charger and close other apps.'}
                        </Text>
                    </View>
                </View>
            )}

            <SttComparison device={device} onDevice={setDevice} />
        </ScreenWrapper>
    )
}
