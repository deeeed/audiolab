import React, { useEffect, useMemo, useRef, useState } from 'react'

import { Ionicons } from '@expo/vector-icons'
import { Pressable, StyleSheet, View } from 'react-native'

import type { AppTheme } from '@siteed/design-system'
import { Button, Text, useTheme } from '@siteed/design-system'

import { prepareClip } from '../sttBenchmark/files'
import type { LiveSummary } from '../sttBenchmark/live'
import { seconds, type LiveClipResult } from '../sttBenchmark/liveStats'
import { openSound, type ClipSound } from '../sttBenchmark/sound'
import type { SttClip } from '../sttBenchmark/suite'

const COPY_LABEL = 'Copy results'

const getStyles = (theme: AppTheme) =>
    StyleSheet.create({
        panel: { gap: 12, padding: 16, borderRadius: 16, backgroundColor: theme.colors.surface },
        title: { fontSize: 20, fontWeight: '700', color: theme.colors.onSurface },
        body: { color: theme.colors.onSurfaceVariant },
        card: { gap: 12, padding: 14, borderRadius: 12, backgroundColor: theme.colors.surfaceVariant },
        name: { fontSize: 16, fontWeight: '600', color: theme.colors.onSurface },
        figures: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 28, rowGap: 10 },
        value: { fontSize: 24, lineHeight: 30, fontWeight: '700', color: theme.colors.onSurface },
        small: { fontSize: 13, color: theme.colors.onSurfaceVariant },
        errorText: { color: theme.colors.error },
        clip: { flexDirection: 'row', gap: 12 },
        play: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
        clipText: { flex: 1, gap: 4 },
        heard: { fontSize: 15, lineHeight: 21, color: theme.colors.onSurface },
        row: { flexDirection: 'row' },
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

/** Plays one recording at a time. */
function useClipSound(clipsUrl?: string) {
    const [playingId, setPlayingId] = useState<string | null>(null)
    const [failed, setFailed] = useState(false)
    const currentRef = useRef<{ sound?: ClipSound; timer?: ReturnType<typeof setTimeout> } | null>(null)
    const stop = () => {
        clearTimeout(currentRef.current?.timer)
        currentRef.current?.sound?.close()
        currentRef.current = null
    }
    useEffect(() => stop, [])
    const toggle = async (key: string, clip: SttClip) => {
        const wasPlaying = playingId === key
        stop()
        setFailed(false)
        setPlayingId(wasPlaying ? null : key)
        if (wasPlaying) return
        const mine: NonNullable<typeof currentRef.current> = {}
        currentRef.current = mine
        try {
            const sound = await openSound(await prepareClip(clip, clipsUrl), () => {
                if (currentRef.current !== mine) return
                stop()
                setPlayingId(null)
                setFailed(true)
            })
            // Another press, or leaving the screen, came first.
            if (currentRef.current !== mine) return sound.close()
            mine.sound = sound
            sound.play()
            mine.timer = setTimeout(() => {
                stop()
                setPlayingId(null)
            }, clip.duration_s * 1000 + 300)
        } catch {
            if (currentRef.current !== mine) return
            currentRef.current = null
            setPlayingId(null)
            setFailed(true)
        }
    }
    return { failed, playingId, toggle }
}

function ClipRow({ result, playing, onPlay }: { result: LiveClipResult; playing: boolean; onPlay: () => void }) {
    const theme = useTheme()
    const styles = useMemo(() => getStyles(theme), [theme])
    const { clip, errors, text, words } = result
    return (
        <View style={styles.clip}>
            <Pressable
                accessibilityRole="button"
                accessibilityLabel={playing ? 'Stop the recording' : 'Play the recording'}
                onPress={onPlay}
                style={styles.play}
                testID={`stt-play-${clip.id}`}
            >
                <Ionicons name={playing ? 'stop-circle' : 'play-circle'} size={36} color={theme.colors.primary} />
            </Pressable>
            <View style={styles.clipText}>
                <Text style={styles.heard}>{text || 'No words heard'}</Text>
                <Text style={styles.small}>
                    {errors === 0 ? `All ${words} words right` : `${errors} word ${errors === 1 ? 'error' : 'errors'} in ${words} words`}
                </Text>
                {errors === 0 ? null : <Text style={styles.small}>Correct text: {clip.reference.toLowerCase()}</Text>}
            </View>
        </View>
    )
}

interface SttLiveResultsProps {
    summaries: LiveSummary[]
    running: boolean
    clipsUrl?: string
    onCopy: () => Promise<boolean>
}

/** The live tests of this device. */
export function SttLiveResults({ summaries, running, clipsUrl, onCopy }: SttLiveResultsProps) {
    const theme = useTheme()
    const styles = useMemo(() => getStyles(theme), [theme])
    const { failed, playingId, toggle } = useClipSound(clipsUrl)
    const [copyLabel, setCopyLabel] = useState(COPY_LABEL)

    useEffect(() => {
        if (copyLabel === COPY_LABEL) return
        const timer = setTimeout(() => setCopyLabel(COPY_LABEL), 2000)
        return () => clearTimeout(timer)
    }, [copyLabel])

    if (summaries.length === 0) return null
    const clips = summaries.find(({ figures }) => figures)?.clips.length
    return (
        <View style={styles.panel} testID="stt-live-results">
            <Text style={styles.title}>{running ? 'Live results so far' : 'Your live results'}</Text>
            {clips === undefined ? null : (
                <Text style={styles.body}>
                    {clips} recordings at the speed of speech. The first two times are for a typical recording. “Most audio
                    waiting” is the worst moment: speech the engine had not worked through yet. An engine that keeps up can
                    still hold words back until it is sure of them.
                </Text>
            )}
            {summaries.map(({ engineId, engineName, clips: results, error, figures }) => (
                <View key={engineId} style={styles.card} testID={`stt-live-result-${engineId}`}>
                    <Text style={styles.name}>{engineName}</Text>
                    {figures ? (
                        <View style={styles.figures}>
                            <Figure value={figures.firstWordsMs === null ? 'None' : seconds(figures.firstWordsMs)} label="to the first words" />
                            <Figure value={seconds(figures.finalTextMs)} label="to finish after the end" />
                            <Figure value={seconds(figures.longestBacklogMs)} label="most audio waiting" />
                            <Figure value={`${(figures.wordErrors * 100).toFixed(1)}%`} label="word errors, estimate" />
                        </View>
                    ) : (
                        <Text style={styles.errorText}>{error}</Text>
                    )}
                    {/* Sound during a run would play over the test. */}
                    {running
                        ? null
                        : results.map((result) => {
                              const key = `${engineId} ${result.clip.id}`
                              return (
                                  <ClipRow
                                      key={key}
                                      result={result}
                                      playing={playingId === key}
                                      onPlay={() => void toggle(key, result.clip)}
                                  />
                              )
                          })}
                </View>
            ))}
            {failed ? <Text style={styles.errorText}>The recording could not be played.</Text> : null}
            {running ? null : (
                <View style={styles.row}>
                    <Button
                        mode="contained"
                        textColor="#ffffff"
                        disabled={clips === undefined}
                        onPress={() => void onCopy().then((copied) => setCopyLabel(copied ? 'Copied' : 'Could not copy'))}
                        testID="stt-live-copy"
                    >
                        {copyLabel}
                    </Button>
                </View>
            )}
        </View>
    )
}
