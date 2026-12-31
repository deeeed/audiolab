import { MaterialIcons } from '@expo/vector-icons'
import {
    Canvas,
    Group,
    Path,
    Rect,
    RoundedRect,
} from '@shopify/react-native-skia'
import React, { useMemo } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'

import {
    buildMirrorWavePaths,
    buildWaveformRegions,
    buildWavePath,
    type WaveformVariant,
} from './waveformPaths'
import {
    useWaveformLayout,
    type WaveformAmplitudeScale,
    type WaveformLayoutBar,
} from '../hooks/useWaveformLayout'
import type { WaveformPoint } from '../types/waveform'

/** How the waveform is drawn. Shared with `ChatRecordWidget`. */
export interface WaveformDisplayOptions {
    /**
     * Multiplier applied to the scaled amplitude before it is clamped to the
     * height. Default 1. Any other value also draws `silent` points at
     * `minBarHeight`, so that background noise is not amplified.
     */
    sensitivity?: number
    /**
     * Height of the quietest points, and thickness of the baseline that
     * 'mirror-wave' shows on silence. Default 1 for 'bars', 2 for the waves.
     */
    minBarHeight?: number
    /** Corner radius of the bars. Default 0. Only for 'bars'. */
    barRadius?: number
    /** Curves between points instead of straight segments. Default true. */
    smoothing?: boolean
    /** Line width. Default 2 for 'wave', 1.5 for 'mirror-wave'. */
    strokeWidth?: number
    /** Opacity of the 'mirror-wave' fill. Default 0.32. */
    fillOpacity?: number
    /** Draws a 1px rule across the center, behind the waveform. */
    centerLineColor?: string
}

export interface WaveformPreviewProps extends WaveformDisplayOptions {
    /** Shape of the waveform. Default 'bars'. */
    variant?: WaveformVariant
    dataPoints: WaveformPoint[]
    width: number
    height: number
    barColor?: string
    silentBarColor?: string
    backgroundColor?: string
    gap?: number
    showPlayButton?: boolean
    isPlaying?: boolean
    onPlayPress?: () => void
    playButtonBackgroundColor?: string
    playButtonIconColor?: string
    amplitudeScale?: WaveformAmplitudeScale
    /**
     * Optional fixed amplitude range. When supplied, bars are normalized
     * against this range instead of the running peak of `dataPoints`. Use
     * `{ min: 0, max: 1 }` for live recording so a sudden loud sample
     * doesn't rescale every previously-rendered bar (the auto-peak default
     * makes "same dB look different at different times").
     */
    amplitudeRange?: { min: number; max: number }
    /**
     * Optional voice mask, one boolean per dataPoint. When supplied it
     * overrides the per-point `silent` flag for coloring: true → barColor
     * (voice), false → silentBarColor (non-voice). Lengths that don't match
     * `dataPoints.length` are ignored.
     */
    voiceMask?: boolean[]
    /**
     * Fraction of the waveform that is "behind" the playhead (0-1). Bars
     * whose center falls within `playedRatio * width` are painted with
     * `playedBarColor` / `playedSilentBarColor` instead of the regular
     * pair, giving a Spotify-style progress fill without needing a moving
     * playhead line.
     */
    playedRatio?: number
    /** Color for played voice bars. No effect when `playedRatio` is unset. */
    playedBarColor?: string
    /** Color for played silent / non-voice bars. Defaults to playedBarColor. */
    playedSilentBarColor?: string
    testID?: string
}

const DEFAULT_BAR_COLOR = '#7C3AED'
const DEFAULT_SILENT_BAR_COLOR = '#C4B5FD'

/**
 * Counted back from the last point, since live windows can start with padding
 * whose ids do not follow the audio.
 */
function wavePhase(dataPoints: WaveformPoint[]): number {
    const last = dataPoints.length - 1
    const id = dataPoints[last]?.id
    return typeof id === 'number' && Number.isInteger(id) ? id - last : 0
}

export function WaveformPreview({
    dataPoints,
    width,
    height,
    barColor = DEFAULT_BAR_COLOR,
    silentBarColor = DEFAULT_SILENT_BAR_COLOR,
    backgroundColor = 'transparent',
    gap = 1,
    showPlayButton = false,
    isPlaying = false,
    onPlayPress,
    playButtonBackgroundColor = 'rgba(255,255,255,0.92)',
    playButtonIconColor = DEFAULT_BAR_COLOR,
    amplitudeScale = 'sqrt',
    amplitudeRange,
    voiceMask,
    playedRatio,
    playedBarColor,
    playedSilentBarColor,
    variant = 'bars',
    sensitivity,
    minBarHeight = variant === 'bars' ? 1 : 2,
    barRadius = 0,
    smoothing = true,
    strokeWidth = variant === 'wave' ? 2 : 1.5,
    fillOpacity = 0.32,
    centerLineColor,
    testID = 'waveform-preview',
}: WaveformPreviewProps) {
    const { bars } = useWaveformLayout({
        width,
        height,
        dataPoints,
        gap,
        amplitudeScale,
        amplitudeRange,
        minBarHeight,
        sensitivity,
        flattenSilence: variant === 'bars' ? undefined : true,
    })
    const centerY = height / 2
    const useVoiceMask =
        Array.isArray(voiceMask) && voiceMask.length === bars.length
    const playedX =
        typeof playedRatio === 'number' && playedBarColor
            ? Math.max(0, Math.min(1, playedRatio)) * width
            : -1
    const resolvedPlayedSilent = playedSilentBarColor ?? playedBarColor

    const isInactive = (bar: WaveformLayoutBar) =>
        useVoiceMask ? !voiceMask[bar.index] : bar.silent
    const resolveColor = (inactive: boolean, played: boolean) => {
        if (!played) return inactive ? silentBarColor : barColor
        return inactive
            ? (resolvedPlayedSilent ?? silentBarColor)
            : (playedBarColor ?? barColor)
    }

    const phase = wavePhase(dataPoints)
    const wavePaths = useMemo(() => {
        const options = {
            bars,
            width,
            height,
            minBarHeight,
            strokeWidth,
            smoothing,
        }
        if (variant === 'wave') {
            return { fill: '', stroke: buildWavePath({ ...options, phase }) }
        }
        return variant === 'mirror-wave' ? buildMirrorWavePaths(options) : null
    }, [
        variant,
        bars,
        width,
        height,
        minBarHeight,
        strokeWidth,
        smoothing,
        phase,
    ])

    const renderBars = () =>
        bars.map((bar) => {
            const barCenter = bar.x + bar.width / 2
            const isPlayed = playedX >= 0 && barCenter <= playedX
            const rect = {
                x: bar.x,
                y: centerY - bar.height / 2,
                width: bar.width,
                height: bar.height,
                color: resolveColor(isInactive(bar), isPlayed),
            }
            return barRadius > 0 ? (
                <RoundedRect
                    key={bar.index}
                    {...rect}
                    r={Math.min(barRadius, bar.width / 2, bar.height / 2)}
                />
            ) : (
                <Rect key={bar.index} {...rect} />
            )
        })

    const renderWave = () => {
        if (!wavePaths?.stroke) return null
        return buildWaveformRegions({
            inactive: bars.map(isInactive),
            width,
            height,
            playedX,
        }).map(({ inactive, played, clip }) => {
            const color = resolveColor(inactive, played)
            return (
                <Group key={`${inactive}-${played}`} clip={clip}>
                    {wavePaths.fill ? (
                        <Path
                            path={wavePaths.fill}
                            color={color}
                            opacity={fillOpacity}
                        />
                    ) : null}
                    {strokeWidth > 0 ? (
                        <Path
                            path={wavePaths.stroke}
                            color={color}
                            style="stroke"
                            strokeWidth={strokeWidth}
                            strokeJoin="round"
                        />
                    ) : null}
                </Group>
            )
        })
    }

    return (
        <View
            testID={testID}
            style={[styles.container, { width, height, backgroundColor }]}
        >
            <Canvas style={{ width, height }} testID={`${testID}-canvas`}>
                {centerLineColor ? (
                    <Rect
                        x={0}
                        y={centerY - 0.5}
                        width={width}
                        height={1}
                        color={centerLineColor}
                    />
                ) : null}
                {variant === 'bars' ? renderBars() : renderWave()}
            </Canvas>
            {showPlayButton ? (
                <Pressable
                    onPress={onPlayPress}
                    style={[
                        styles.playButton,
                        { backgroundColor: playButtonBackgroundColor },
                    ]}
                    testID={`${testID}-play-btn`}
                    accessibilityRole="button"
                    accessibilityLabel={isPlaying ? 'Pause' : 'Play'}
                >
                    <MaterialIcons
                        name={isPlaying ? 'pause' : 'play-arrow'}
                        size={22}
                        color={playButtonIconColor}
                    />
                </Pressable>
            ) : null}
        </View>
    )
}

const styles = StyleSheet.create({
    container: {
        position: 'relative',
        overflow: 'hidden',
    },
    playButton: {
        position: 'absolute',
        top: '50%',
        left: '50%',
        width: 36,
        height: 36,
        marginLeft: -18,
        marginTop: -18,
        borderRadius: 18,
        alignItems: 'center',
        justifyContent: 'center',
    },
})
