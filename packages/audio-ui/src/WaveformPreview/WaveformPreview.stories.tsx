import type { Meta, StoryObj } from '@storybook/react-webpack5'
import React, { useState } from 'react'
import { Text, View } from 'react-native'

import { WaveformPreview } from './WaveformPreview'
import { SPEECH_AMPLITUDE_RANGE } from '../AudioPlayerWidget/amplitudePresets'
import type { WaveformPoint } from '../types/waveform'

const meta: Meta<typeof WaveformPreview> = {
    title: 'AudioUI/WaveformPreview',
    component: WaveformPreview,
    tags: ['autodocs'],
    decorators: [
        (Story) => (
            <View style={{ padding: 16, backgroundColor: '#f5f5f5' }}>
                <Story />
            </View>
        ),
    ],
    argTypes: {
        amplitudeScale: {
            control: 'select',
            options: ['linear', 'sqrt', 'log'],
            description:
                'Bar-height scaling. `sqrt` (default) is perceptually accurate for speech; `linear` is a peak-meter look; `log` lifts whisper-quiet content.',
        },
        variant: {
            control: 'select',
            options: ['bars', 'wave', 'mirror-wave'],
        },
        sensitivity: {
            control: { type: 'range', min: 0.5, max: 4, step: 0.1 },
        },
        minBarHeight: { control: { type: 'range', min: 0, max: 8, step: 1 } },
        barRadius: { control: { type: 'range', min: 0, max: 4, step: 0.5 } },
        strokeWidth: { control: { type: 'range', min: 0, max: 4, step: 0.5 } },
        fillOpacity: { control: { type: 'range', min: 0, max: 1, step: 0.02 } },
        smoothing: { control: 'boolean' },
        gap: { control: { type: 'range', min: 0, max: 4, step: 1 } },
        showPlayButton: { control: 'boolean' },
        isPlaying: { control: 'boolean' },
    },
}

export default meta

type Story = StoryObj<typeof WaveformPreview>

const POINT_COUNT = 96
const DURATION_MS = 24_000

function createDemoPoints(): WaveformPoint[] {
    return Array.from({ length: POINT_COUNT }, (_, index) => {
        const progress = index / Math.max(1, POINT_COUNT - 1)
        const envelope = 0.35 + 0.55 * Math.abs(Math.sin(progress * Math.PI * 3))
        const detail = 0.18 * Math.abs(Math.sin(index * 1.7))
        const amplitude = Math.min(1, envelope + detail)
        const silent = index % 12 < 3 || (index > 54 && index < 64)
        const startTimeMs = Math.round(progress * DURATION_MS)
        const endTimeMs = Math.round(((index + 1) / POINT_COUNT) * DURATION_MS)
        return {
            id: index,
            amplitude: silent ? amplitude * 0.18 : amplitude,
            rms: silent ? 0.006 : amplitude * 0.52,
            dB: silent ? -56 : -8 - amplitude * 12,
            silent,
            startTime: startTimeMs,
            endTime: endTimeMs,
            startTimeMs,
            endTimeMs,
            samples: 512,
            speech: { isActive: !silent, speakerId: index % 2 },
        }
    })
}

const dataPoints = createDemoPoints()
const voiceMask = dataPoints.map((point) => !point.silent)

export const Default: Story = {
    args: {
        dataPoints,
        width: 480,
        height: 64,
    },
}

export const WithPlayButton: Story = {
    args: {
        ...Default.args,
        height: 72,
        showPlayButton: true,
        isPlaying: false,
    },
}

export const VoiceMaskColoring: Story = {
    args: {
        ...Default.args,
        voiceMask,
        barColor: '#7C3AED',
        silentBarColor: '#DDD6FE',
    },
    parameters: {
        docs: {
            description: {
                story: 'When `voiceMask` is supplied, bars are colored by voice activity instead of the amplitude-threshold `silent` flag — the right shape for VAD output.',
            },
        },
    },
}

export const LinearScale: Story = {
    args: {
        ...Default.args,
        amplitudeScale: 'linear',
    },
    parameters: {
        docs: {
            description: {
                story: 'Peak-meter look. Silent bars render as ~3px specks because the scale is physics-accurate. Use this when faithfulness to amplitude matters more than perceptual readability.',
            },
        },
    },
}

const InteractiveStory = (args: React.ComponentProps<typeof WaveformPreview>) => {
    const [isPlaying, setIsPlaying] = useState(false)
    return (
        <WaveformPreview
            {...args}
            isPlaying={isPlaying}
            onPlayPress={() => setIsPlaying((value) => !value)}
        />
    )
}

export const Interactive: Story = {
    render: InteractiveStory,
    args: {
        ...WithPlayButton.args,
        showPlayButton: true,
    },
    parameters: {
        docs: {
            description: {
                story: 'Toggle the play button to see the icon swap between play / pause.',
            },
        },
    },
}

const STRIP_POINT_COUNT = 56

/** One point per 100 ms, at the levels a phone held in the hand records. */
function createStripPoints(
    amplitudeAt: (index: number) => number
): WaveformPoint[] {
    return Array.from({ length: STRIP_POINT_COUNT }, (_, index) => {
        const amplitude = amplitudeAt(index)
        return { id: index, amplitude, silent: amplitude < 0.008 }
    })
}

const roomNoise = (index: number) =>
    0.002 + 0.002 * Math.abs(Math.sin(index * 2.3))

/** Phrases with syllables between 0.01 and 0.08, separated by pauses. */
function handheldSpeech(index: number): number {
    const inPause = index % 19 > 14
    if (inPause) return roomNoise(index)
    const phrase = Math.sin(((index % 19) / 15) * Math.PI)
    const syllable = 0.35 + 0.65 * Math.abs(Math.sin(index * 1.15))
    return 0.01 + 0.07 * phrase * syllable
}

const silencePoints = createStripPoints(roomNoise)
const speechPoints = createStripPoints(handheldSpeech)
const loudPeakPoints = createStripPoints((index) => {
    const distance = Math.abs(index - 28)
    return distance < 5 ? 1 - distance * 0.18 : handheldSpeech(index)
})

const compactArgs = {
    dataPoints: speechPoints,
    width: 280,
    height: 34,
    amplitudeRange: SPEECH_AMPLITUDE_RANGE,
    sensitivity: 1.4,
    barColor: '#A78BFA',
    silentBarColor: '#6B7280',
    centerLineColor: 'rgba(255,255,255,0.08)',
}

const compactRows: {
    label: string
    props: Partial<React.ComponentProps<typeof WaveformPreview>>
}[] = [
    { label: 'Silence', props: { dataPoints: silencePoints } },
    { label: 'Handheld speech', props: { dataPoints: speechPoints } },
    { label: 'Loud peak', props: { dataPoints: loudPeakPoints } },
    {
        label: 'Speech, 45% played',
        props: {
            dataPoints: speechPoints,
            playedRatio: 0.45,
            playedBarColor: '#34D399',
            playedSilentBarColor: '#065F46',
        },
    },
]

const CompactStory = (args: React.ComponentProps<typeof WaveformPreview>) => (
    <View style={{ padding: 16, gap: 12, backgroundColor: '#111827' }}>
        {compactRows.map(({ label, props }) => (
            <View key={label} style={{ gap: 4 }}>
                <Text style={{ color: '#9CA3AF', fontSize: 11 }}>{label}</Text>
                <WaveformPreview
                    {...args}
                    backgroundColor="#1F2937"
                    {...props}
                />
            </View>
        ))}
    </View>
)

export const CompactBars: Story = {
    render: CompactStory,
    args: { ...compactArgs, variant: 'bars', gap: 2, barRadius: 1.5 },
}

export const CompactWave: Story = {
    render: CompactStory,
    args: { ...compactArgs, variant: 'wave' },
}

export const CompactMirrorWave: Story = {
    render: CompactStory,
    args: { ...compactArgs, variant: 'mirror-wave' },
}
