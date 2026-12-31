import type { WaveformLayoutBar } from '../hooks/useWaveformLayout'

/**
 * - 'bars' (default): one rectangle per point.
 * - 'wave': a single stroked line swinging above and below the center.
 * - 'mirror-wave': a filled envelope mirrored around the center.
 */
export type WaveformVariant = 'bars' | 'wave' | 'mirror-wave'

export interface WaveformPathOptions {
    bars: Pick<WaveformLayoutBar, 'height'>[]
    width: number
    height: number
    /** Must match the value the bars were laid out with. */
    minBarHeight: number
    /** Peaks stop half a stroke short of the edges so they are not cut off. */
    strokeWidth: number
    /** Curves between points when true, straight segments when false. */
    smoothing?: boolean
}

export interface WavePathOptions extends WaveformPathOptions {
    /**
     * Side of the first point: even goes up, odd goes down. In a rolling window
     * pass the id the first point has when counting back from the last one, so
     * that a peak keeps its side when older points drop out.
     */
    phase?: number
}

export interface MirrorWavePaths {
    /** Closed envelope, for the fill. */
    fill: string
    /** Top and bottom edges without the vertical ends, for the stroke. */
    stroke: string
}

export interface WaveformRegion {
    inactive: boolean
    played: boolean
    /** Rectangles covered by this region, as an SVG path. */
    clip: string
}

interface Point {
    x: number
    y: number
}

const round = (value: number) => Math.round(value * 1000) / 1000
const coords = (x: number, y: number) => `${round(x)} ${round(y)}`

/**
 * Tangents of a monotone cubic: flat at every local extremum, so the curve
 * never leaves the range of its points.
 */
function tangents(points: Point[]): number[] {
    const slopes = points.slice(1).map((point, index) => {
        const previous = points[index]!
        return (point.y - previous.y) / (point.x - previous.x)
    })
    return points.map((_, index) => {
        const before = slopes[index - 1] ?? 0
        const after = slopes[index] ?? 0
        return before * after > 0 ? (2 * before * after) / (before + after) : 0
    })
}

/** Segments joining `points`, without the initial move. */
function segments(points: Point[], smoothing: boolean): string {
    const slopes = smoothing ? tangents(points) : []
    return points
        .slice(1)
        .map((point, index) => {
            if (!smoothing) return `L${coords(point.x, point.y)}`
            const previous = points[index]!
            const third = (point.x - previous.x) / 3
            const start = coords(
                previous.x + third,
                previous.y + slopes[index]! * third
            )
            const end = coords(
                point.x - third,
                point.y - slopes[index + 1]! * third
            )
            return `C${start} ${end} ${coords(point.x, point.y)}`
        })
        .join('')
}

function openPath(points: Point[], smoothing: boolean): string {
    const first = points[0]!
    return `M${coords(first.x, first.y)}${segments(points, smoothing)}`
}

/** Bar heights as levels: 0 at `minBarHeight`, 1 at the full height. */
function barLevels({
    bars,
    height,
    minBarHeight,
}: WaveformPathOptions): number[] {
    const range = height - minBarHeight
    return bars.map((bar) =>
        range > 0
            ? Math.max(0, Math.min(1, (bar.height - minBarHeight) / range))
            : 0
    )
}

function maxOffset({ height, strokeWidth }: WaveformPathOptions): number {
    return Math.max(0, (height - Math.max(0, strokeWidth)) / 2)
}

/** Points sit at the center of their time slot, like bars do. */
function slotCenter(index: number, count: number, width: number): number {
    return ((index + 0.5) / count) * width
}

function isEmpty({ bars, width, height }: WaveformPathOptions): boolean {
    return bars.length === 0 || width <= 0 || height <= 0
}

/** Path of the 'wave' variant. Empty string when there is nothing to draw. */
export function buildWavePath(options: WavePathOptions): string {
    if (isEmpty(options)) return ''
    const { width, height, smoothing = true, phase = 0 } = options
    const centerY = height / 2
    const reach = maxOffset(options)
    const levels = barLevels(options)
    const points = levels.map((level, index) => {
        const side = (index + phase) % 2 === 0 ? -1 : 1
        return {
            x: slotCenter(index, levels.length, width),
            y: centerY + side * level * reach,
        }
    })
    return openPath(
        [{ x: 0, y: centerY }, ...points, { x: width, y: centerY }],
        smoothing
    )
}

/** Paths of the 'mirror-wave' variant, or null when there is nothing to draw. */
export function buildMirrorWavePaths(
    options: WaveformPathOptions
): MirrorWavePaths | null {
    if (isEmpty(options)) return null
    const {
        width,
        height,
        minBarHeight,
        strokeWidth,
        smoothing = true,
    } = options
    const centerY = height / 2
    const reach = maxOffset(options)
    // The stroke counts towards the thickness, so the two edges merge into one
    // solid line on silence.
    const baseline = Math.min(
        reach,
        Math.max(0, minBarHeight - Math.max(0, strokeWidth)) / 2
    )
    const levels = barLevels(options)
    const offsets = levels.map((level, index) => ({
        x: slotCenter(index, levels.length, width),
        offset: baseline + level * (reach - baseline),
    }))
    const envelope = [
        { x: 0, offset: offsets[0]!.offset },
        ...offsets,
        { x: width, offset: offsets[offsets.length - 1]!.offset },
    ]
    const top = envelope.map(({ x, offset }) => ({ x, y: centerY - offset }))
    const bottom = envelope.map(({ x, offset }) => ({ x, y: centerY + offset }))
    const bottomReversed = [...bottom].reverse()
    const corner = bottomReversed[0]!

    return {
        fill: `${openPath(top, smoothing)}L${coords(corner.x, corner.y)}${segments(bottomReversed, smoothing)}Z`,
        stroke: openPath(top, smoothing) + openPath(bottom, smoothing),
    }
}

/**
 * Splits the canvas by color for the wave variants: voice or silence, played
 * or not. Edges are whole pixels, so neighbouring regions do not leave a seam.
 */
export function buildWaveformRegions({
    inactive,
    width,
    height,
    playedX = 0,
}: {
    /** One flag per point. */
    inactive: boolean[]
    width: number
    height: number
    playedX?: number
}): WaveformRegion[] {
    const regions = new Map<string, WaveformRegion>()
    const add = (
        from: number,
        to: number,
        flags: Pick<WaveformRegion, 'inactive' | 'played'>
    ) => {
        if (to <= from) return
        const key = `${flags.inactive}-${flags.played}`
        const region = regions.get(key) ?? { ...flags, clip: '' }
        region.clip += `M${from} 0H${to}V${height}H${from}Z`
        regions.set(key, region)
    }

    const count = inactive.length
    // NaN, from a ratio over a duration that is still 0, counts as not played.
    const playhead = playedX >= width ? width : Math.round(playedX) || 0
    let start = 0
    for (let index = 1; index <= count; index++) {
        const flag = inactive[index - 1]!
        if (index < count && inactive[index] === flag) continue
        const end =
            index === count ? width : Math.round((index / count) * width)
        add(start, Math.min(end, playhead), { inactive: flag, played: true })
        add(Math.max(start, playhead), end, { inactive: flag, played: false })
        start = end
    }
    return [...regions.values()]
}
