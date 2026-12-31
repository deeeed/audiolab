import React, { useEffect, useMemo, useRef, useState } from 'react'

import { Ionicons } from '@expo/vector-icons'
import { useLocalSearchParams } from 'expo-router'
import { Platform, Pressable, StyleSheet, View } from 'react-native'

import type { AppTheme } from '@siteed/design-system'
import { Button, LabelSwitch, Notice, ScreenWrapper, Text, useTheme } from '@siteed/design-system'

import { setAgenticPageState } from '../agentic-bridge'
import { NEAREST_DEVICE, SttComparison } from '../components/SttComparison'
import { SttLiveResults } from '../components/SttLiveResults'
import { SttResults } from '../components/SttResults'
import { SttRun } from '../components/SttRun'
import { useScreenHeader } from '../hooks/useScreenHeader'
import { useSttBenchmark, type RunMode } from '../hooks/useSttBenchmark'
import { MANIFEST, downloadBytes, type SttEngineInfo } from '../sttBenchmark/suite'

const SIZES = [
    { label: 'Quick', clips: 10 },
    { label: 'Short', clips: 40 },
    { label: 'Full', clips: MANIFEST.clips.length },
]
// These run at the speed of speech, so the length of the recordings is the length of the test.
const LIVE_SIZES = [
    { label: '25 seconds', clips: 3 },
    { label: '1.5 minutes', clips: 10 },
    { label: '6 minutes', clips: MANIFEST.live_clip_ids.length },
]
const MODES: { mode: RunMode; name: string; detail: string }[] = [
    { mode: 'recordings', name: 'Recordings', detail: 'As fast as it can' },
    { mode: 'live', name: 'Live', detail: 'At speaking speed' },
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

type Params = Partial<Record<'autorun' | 'mode' | 'engines' | 'clips' | 'live' | 'cooldown' | 'clipsUrl' | 'collect', string>>

export default function SttBenchmarkScreen() {
    const theme = useTheme()
    const styles = useMemo(() => getStyles(theme), [theme])
    const params = useLocalSearchParams<Params>()
    const {
        cancel,
        caption,
        copyLiveResults,
        copyResults,
        engines: allEngines,
        error,
        exportReceipts,
        finishedRuns,
        liveSummaries,
        progress,
        run,
        running,
        soundBlocked,
        stopping,
        summaries,
    } = useSttBenchmark()
    const [mode, setMode] = useState<RunMode>(params.mode === 'live' ? 'live' : 'recordings')
    const isLive = mode === 'live'
    const engines = isLive ? allEngines.filter((engine) => engine.streaming) : allEngines
    const [selected, setSelected] = useState<string[]>(() => params.engines?.split(',') ?? [allEngines[0].id])
    const [clipCounts, setClipCounts] = useState(() => ({
        recordings: Number(params.clips) || SIZES[0].clips,
        live: Number(params.clips) || LIVE_SIZES[0].clips,
    }))
    const clipCount = clipCounts[mode]
    // Browsers only allow sound after a press, and a run that starts by itself has none.
    const [sound, setSound] = useState(params.autorun !== '1')
    // Slow, because the audio goes in piece by piece, so a visitor has to ask for it.
    const [live, setLive] = useState(params.live === undefined ? params.autorun === '1' : params.live !== '0')
    const startedRef = useRef(false)
    const [device, setDevice] = useState(NEAREST_DEVICE)

    useScreenHeader({ title: 'Speech-to-Text Benchmark', backBehavior: { fallbackUrl: '/more' } })

    const settings = {
        mode,
        sound,
        engineIds: engines.map(({ id }) => id).filter((id) => selected.includes(id)),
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
        setAgenticPageState({ mode, error, finishedRuns, running, progress, selected, clipCount, live, summaries, liveSummaries })
    }, [clipCount, error, finishedRuns, live, liveSummaries, mode, progress, running, selected, summaries])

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

            {soundBlocked ? (
                <Notice type="warning" title="No sound" message="The recordings could not be played out loud. The test itself is not affected." />
            ) : null}

            {progress ? (
                <SttRun
                    engines={chosen}
                    progress={progress}
                    tests={isLive ? ['live'] : live ? ['file', 'live'] : ['file']}
                    caption={caption}
                    restS={settings.cooldownS}
                    restFirst={settings.restFirst && !isLive}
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

            <SttLiveResults
                summaries={liveSummaries}
                running={running}
                clipsUrl={params.clipsUrl}
                onCopy={copyLiveResults}
            />

            {progress ? null : (
                <View style={styles.panel} testID="stt-setup">
                    <View style={styles.group}>
                        <Text style={styles.title}>{summaries.length + liveSummaries.length > 0 ? 'Run it again' : 'Test speech-to-text on this device'}</Text>
                        <Text style={styles.body}>
                            {isLive
                                ? 'The recordings play at normal speed, and you watch the words appear. You see how soon they come and whether the engine keeps up with the speaker.'
                                : 'Each engine transcribes the same recordings here, without a server. You see how accurate and how fast it is.'}
                        </Text>
                    </View>

                    <View style={styles.sizes} accessibilityRole="radiogroup">
                        {MODES.map((item) => (
                            <Pressable
                                key={item.mode}
                                accessibilityRole="radio"
                                accessibilityState={{ checked: mode === item.mode }}
                                onPress={() => setMode(item.mode)}
                                style={[styles.option, styles.size, mode === item.mode && styles.optionOn]}
                                testID={`stt-mode-${item.mode}`}
                            >
                                <Text style={styles.subtitle}>{item.name}</Text>
                                <Text style={styles.body}>{item.detail}</Text>
                            </Pressable>
                        ))}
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
                                {isLive
                                    ? 'In a browser, only TinyASR works live. The phone app also has Zipformer and two Moonshine models.'
                                    : 'Whisper, Zipformer, Parakeet 0.6B and the larger Moonshine models only run in the phone app.'}
                            </Text>
                        ) : null}
                    </View>

                    <View style={styles.group}>
                        <Text style={styles.subtitle}>Number of clips</Text>
                        <View style={styles.sizes} accessibilityRole="radiogroup">
                            {(isLive ? LIVE_SIZES : SIZES).map(({ label, clips }) => (
                                <Pressable
                                    key={clips}
                                    accessibilityRole="radio"
                                    accessibilityState={{ checked: clipCount === clips }}
                                    onPress={() => setClipCounts((previous) => ({ ...previous, [mode]: clips }))}
                                    style={[styles.option, styles.size, clipCount === clips && styles.optionOn]}
                                    testID={`stt-clips-${clips}`}
                                >
                                    <Text style={styles.subtitle}>{clips}</Text>
                                    <Text style={styles.body}>{label}</Text>
                                </Pressable>
                            ))}
                        </View>
                        {isLive ? (
                            <LabelSwitch label="Play the recordings out loud" value={sound} onValueChange={setSound} />
                        ) : canStream ? (
                            <LabelSwitch label="Also test streaming speed (slower)" value={live} onValueChange={setLive} />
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
