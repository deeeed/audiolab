import React, { useEffect, useMemo, useState } from 'react'

import { Ionicons } from '@expo/vector-icons'
import { StyleSheet, View } from 'react-native'

import type { AppTheme } from '@siteed/design-system'
import { Button, Text, useTheme } from '@siteed/design-system'

import {
    fraction,
    stepDetail,
    type Count,
    type EngineProgress,
    type RunProgress,
    type StepId,
} from '../sttBenchmark/progress'
import type { Caption } from '../sttBenchmark/live'
import { seconds } from '../sttBenchmark/liveStats'
import type { SttEngineInfo } from '../sttBenchmark/suite'

type Mark = 'waiting' | 'running' | 'done' | 'failed'

const STEP_LABELS: Record<StepId, string> = {
    download: 'Get the model',
    rest: 'Cool down',
    load: 'Load the model',
    file: 'Transcribe recordings',
    live: 'Transcribe live',
}
const STEP_ORDER: StepId[] = ['download', 'rest', 'load', 'file', 'live']
const ICONS: Record<Mark, React.ComponentProps<typeof Ionicons>['name']> = {
    waiting: 'ellipse-outline',
    running: 'play-circle',
    done: 'checkmark-circle',
    failed: 'alert-circle',
}

const getStyles = (theme: AppTheme) =>
    StyleSheet.create({
        panel: {
            gap: 16,
            padding: 16,
            borderRadius: 16,
            backgroundColor: theme.colors.surface,
        },
        header: { flexDirection: 'row', alignItems: 'center', gap: 12 },
        grow: { flex: 1 },
        title: { fontSize: 20, fontWeight: '700', color: theme.colors.onSurface },
        body: { color: theme.colors.onSurfaceVariant },
        numbers: { color: theme.colors.onSurfaceVariant, fontVariant: ['tabular-nums'] },
        engine: {
            gap: 10,
            padding: 14,
            borderRadius: 12,
            borderWidth: 1,
            borderColor: theme.colors.outlineVariant,
        },
        engineActive: { borderColor: theme.colors.primary },
        engineName: { flex: 1, fontSize: 16, fontWeight: '600', color: theme.colors.onSurface },
        step: { gap: 6 },
        stepRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
        stepLabel: { flex: 1, color: theme.colors.onSurfaceVariant },
        stepLabelActive: { color: theme.colors.onSurface, fontWeight: '600' },
        track: {
            height: 6,
            marginLeft: 26,
            overflow: 'hidden',
            borderRadius: 3,
            backgroundColor: theme.colors.surfaceVariant,
        },
        fill: { height: 6, borderRadius: 3, backgroundColor: theme.colors.primary },
        latest: { gap: 4, padding: 12, borderRadius: 8, backgroundColor: theme.colors.surfaceVariant },
        caption: { gap: 10, padding: 14, borderRadius: 8, backgroundColor: theme.colors.surfaceVariant },
        captionText: { minHeight: 84, fontSize: 20, lineHeight: 28, color: theme.colors.onSurface },
        captionTrack: { height: 4, overflow: 'hidden', borderRadius: 2, backgroundColor: theme.colors.outlineVariant },
        captionFill: { height: 4, backgroundColor: theme.colors.primary },
        latestText: { fontSize: 15, lineHeight: 21, color: theme.colors.onSurface },
    })

function Elapsed() {
    const theme = useTheme()
    const styles = useMemo(() => getStyles(theme), [theme])
    const [seconds, setSeconds] = useState(0)
    useEffect(() => {
        const startedAt = Date.now()
        const timer = setInterval(() => setSeconds(Math.floor((Date.now() - startedAt) / 1000)), 1000)
        return () => clearInterval(timer)
    }, [])
    return (
        <Text style={styles.numbers}>
            {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}
        </Text>
    )
}

function Step({ label, mark, count, detail }: { label: string; mark: Mark; count?: Count; detail: string }) {
    const theme = useTheme()
    const styles = useMemo(() => getStyles(theme), [theme])
    const color =
        mark === 'failed' ? theme.colors.error : mark === 'waiting' ? theme.colors.outline : theme.colors.primary
    return (
        <View style={styles.step}>
            <View style={styles.stepRow}>
                <Ionicons name={ICONS[mark]} size={18} color={color} />
                <Text style={[styles.stepLabel, mark === 'running' && styles.stepLabelActive]}>{label}</Text>
                <Text style={styles.numbers}>{detail}</Text>
            </View>
            {mark === 'running' && count ? (
                <View
                    style={styles.track}
                    accessibilityRole="progressbar"
                    accessibilityLabel={label}
                    accessibilityValue={{ min: 0, max: 100, now: Math.round(fraction(count) * 100) }}
                >
                    <View style={[styles.fill, { width: `${fraction(count) * 100}%` }]} />
                </View>
            ) : null}
        </View>
    )
}

/** The words as the engine writes them, while the recording plays. */
function LiveCaption({ caption }: { caption: Caption }) {
    const theme = useTheme()
    const styles = useMemo(() => getStyles(theme), [theme])
    const { backlogMs, durationMs, finalTextMs, heardMs, text } = caption
    return (
        <View style={styles.caption} testID="stt-caption">
            <Text style={[styles.captionText, !text && styles.body]}>{text || 'Listening'}</Text>
            <View style={styles.captionTrack}>
                <View style={[styles.captionFill, { width: `${Math.min(100, (heardMs / durationMs) * 100)}%` }]} />
            </View>
            <Text style={styles.numbers}>
                {finalTextMs === null
                    ? `${(heardMs / 1000).toFixed(1)} of ${(durationMs / 1000).toFixed(1)} s heard, ${seconds(backlogMs)} waiting`
                    : `Finished ${seconds(finalTextMs)} after the end`}
            </Text>
        </View>
    )
}

function stepMark(progress: EngineProgress, step: StepId): Mark {
    if (progress.state === 'done') return 'done'
    if (progress.step === null) return 'waiting'
    const distance = STEP_ORDER.indexOf(step) - STEP_ORDER.indexOf(progress.step)
    if (distance < 0) return 'done'
    if (distance > 0) return 'waiting'
    return progress.state === 'failed' ? 'failed' : 'running'
}

interface EngineCardProps {
    engine: SttEngineInfo
    progress: EngineProgress
    steps: StepId[]
    caption: Caption | null
}

function EngineCard({ engine, progress, steps, caption }: EngineCardProps) {
    const theme = useTheme()
    const styles = useMemo(() => getStyles(theme), [theme])
    const { counts, latest, state } = progress
    const running = state === 'running'
    return (
        <View style={[styles.engine, running && styles.engineActive]} testID={`stt-progress-${engine.id}`}>
            <View style={styles.stepRow}>
                <Text style={styles.engineName}>{engine.name}</Text>
                <Text style={styles.numbers}>
                    {state === 'waiting' ? 'Up next' : null}
                    {state === 'failed' ? 'Failed' : null}
                    {state === 'done' ? 'Done' : null}
                </Text>
            </View>
            {running
                ? steps.map((step) => {
                      const mark = stepMark(progress, step)
                      return (
                          <Step
                              key={step}
                              label={STEP_LABELS[step]}
                              mark={mark}
                              count={step === 'load' ? undefined : counts[step]}
                              detail={mark === 'waiting' ? '' : stepDetail(step, counts[step])}
                          />
                      )
                  })
                : null}
            {running && caption ? <LiveCaption caption={caption} /> : null}
            {running && latest ? (
                <View style={styles.latest}>
                    <Text style={styles.latestText} numberOfLines={3}>
                        {latest.text ? `“${latest.text}”` : 'No words heard'}
                    </Text>
                    <Text style={styles.numbers}>
                        About {(latest.wordErrors * 100).toFixed(1)}% word errors, {latest.speed.toFixed(1)}x real time so far
                    </Text>
                </View>
            ) : null}
        </View>
    )
}

interface SttRunProps {
    engines: SttEngineInfo[]
    progress: RunProgress
    /** The recordings all at once, streamed, or both. */
    tests: ('file' | 'live')[]
    /** Set while a recording plays in a live test. */
    caption: Caption | null
    /** The first engine only rests in runs that get published. */
    restS: number
    restFirst: boolean
    stopping: boolean
    onCancel: () => void
}

/** What the benchmark is doing right now. */
export function SttRun({ engines, progress, tests, caption, restS, restFirst, stopping, onCancel }: SttRunProps) {
    const theme = useTheme()
    const styles = useMemo(() => getStyles(theme), [theme])
    const { audio } = progress
    const audioReady = audio.done >= audio.total
    const finished = progress.engines.filter(({ state }) => state === 'done' || state === 'failed').length
    const stepsOf = (engine: SttEngineInfo, index: number): StepId[] =>
        STEP_ORDER.filter((step) => {
            if (step === 'rest') return restS > 0 && (index > 0 || restFirst)
            if (step === 'live') return tests.includes('live') && engine.streaming
            return step !== 'file' || tests.includes('file')
        })
    return (
        <View style={styles.panel} testID="stt-progress">
            <View style={styles.header}>
                <View style={styles.grow}>
                    <Text style={styles.title}>
                        {audioReady
                            ? `Testing engine ${Math.min(finished + 1, engines.length)} of ${engines.length}`
                            : 'Getting the recordings'}
                    </Text>
                    <Elapsed />
                </View>
                <Button mode="outlined" disabled={stopping} onPress={onCancel} testID="stt-cancel">
                    {stopping ? 'Stopping' : 'Cancel'}
                </Button>
            </View>
            <Step
                label="Get the recordings"
                mark={audioReady ? 'done' : 'running'}
                count={audio}
                detail={stepDetail('file', audio)}
            />
            {progress.engines.map((item, index) => {
                const engine = engines.find(({ id }) => id === item.engineId)
                return engine ? (
                    <EngineCard key={engine.id} engine={engine} progress={item} steps={stepsOf(engine, index)} caption={caption} />
                ) : null
            })}
            <Text style={styles.body}>Keep this screen open. Other apps and tabs can slow the test down.</Text>
        </View>
    )
}
