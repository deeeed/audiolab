import { seconds, type LiveFigures } from './liveStats'

export const SHARE_URL = 'https://deeeed.github.io/audiolab/playground/stt-benchmark'

// Edge also says Chrome, and Android also says Linux, so the order matters.
const BROWSERS: [string, RegExp][] = [
    ['Edge', /Edg(?:A|iOS)?\/(\d+)/],
    ['Firefox', /(?:Firefox|FxiOS)\/(\d+)/],
    ['Chrome', /(?:Chrome|CriOS)\/(\d+)/],
    ['Safari', /Version\/(\d+).*Safari/],
]
const SYSTEMS = ['iPhone', 'iPad', 'Android', 'Windows', 'Mac OS X', 'Linux']

export function describeBrowser(userAgent: string): { name: string; version: string; os: string } {
    const os = SYSTEMS.find((system) => userAgent.includes(system)) ?? 'unknown'
    for (const [browser, pattern] of BROWSERS) {
        const version = pattern.exec(userAgent)?.[1]
        if (version) return { name: `${browser} ${version}`, version, os }
    }
    return { name: 'Browser', version: 'unknown', os }
}

export interface SharedResult {
    engineName: string
    /** From 0 to 1. */
    wordErrors: number
    speed: number
}

export function shareText(device: string, clipCount: number, results: SharedResult[]): string {
    return [
        `Speech-to-text benchmark, ${clipCount} clips, preview scoring`,
        device,
        '',
        ...results.map(
            ({ engineName, wordErrors, speed }) =>
                `${engineName}: ${(wordErrors * 100).toFixed(1)}% word errors, ${speed.toFixed(1)}x real time`,
        ),
        '',
        SHARE_URL,
    ].join('\n')
}

export function shareLiveText(device: string, clipCount: number, results: { engineName: string; figures: LiveFigures }[]): string {
    return [
        `Live speech-to-text benchmark, ${clipCount} recordings at the speed of speech, preview scoring`,
        device,
        '',
        ...results.map(({ engineName, figures }) => {
            const first = figures.firstWordsMs === null ? 'no words' : `first words after ${seconds(figures.firstWordsMs)}`
            return `${engineName}: ${first}, finished ${seconds(figures.finalTextMs)} after the end, ${seconds(figures.longestBacklogMs)} of audio waiting at most, ${(figures.wordErrors * 100).toFixed(1)}% word errors`
        }),
        '',
        `${SHARE_URL}?mode=live`,
    ].join('\n')
}
