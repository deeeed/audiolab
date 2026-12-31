import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
    buildMirrorWavePaths,
    buildWaveformRegions,
    buildWavePath,
} from '../src/WaveformPreview/waveformPaths.ts'

const WIDTH = 280
const HEIGHT = 34
const CENTER = HEIGHT / 2

function options(heights: number[], strokeWidth = 1.5) {
    return {
        bars: heights.map((height) => ({ height })),
        width: WIDTH,
        height: HEIGHT,
        minBarHeight: 2,
        strokeWidth,
    }
}

/** Every coordinate pair, control points included: they bound the curve. */
function points(path: string): [number, number][] {
    const values = (path.match(/-?\d+(\.\d+)?/g) ?? []).map(Number)
    assert.equal(values.length % 2, 0)
    return Array.from({ length: values.length / 2 }, (_, index) => [
        values[index * 2]!,
        values[index * 2 + 1]!,
    ])
}

const LOUD = [2, 12, 34, 34, 7, 2, 2, 21, 34, 3]

test('draws nothing without points or room', () => {
    assert.equal(buildWavePath(options([])), '')
    assert.equal(buildMirrorWavePaths(options([])), null)
    assert.equal(buildWavePath({ ...options([5]), width: 0 }), '')
    assert.equal(buildMirrorWavePaths({ ...options([5]), height: 0 }), null)
})

test('draws a single point across the full width', () => {
    const wave = points(buildWavePath(options([34], 2)))
    assert.deepEqual(wave[0], [0, CENTER])
    assert.deepEqual(wave.at(-1), [WIDTH, CENTER])
    assert.ok(wave.some(([x, y]) => x === WIDTH / 2 && y === 1))

    const mirror = buildMirrorWavePaths(options([34]))!
    const xs = points(mirror.stroke).map(([x]) => x)
    assert.equal(Math.min(...xs), 0)
    assert.equal(Math.max(...xs), WIDTH)
})

test('is flat on silence', () => {
    const silence = options([2, 2, 2, 2, 2])
    for (const [, y] of points(buildWavePath(silence))) {
        assert.equal(y, CENTER)
    }
    const mirror = buildMirrorWavePaths(silence)!
    const ys = new Set(points(mirror.fill).map(([, y]) => y))
    assert.deepEqual([...ys].sort(), [CENTER - 0.25, CENTER + 0.25])
})

test('mirrors the envelope around the center', () => {
    const { stroke, fill } = buildMirrorWavePaths(options(LOUD))!
    const [, top, bottom] = stroke.split('M')
    const reflected = points(top!).map(([x, y]) => [x, HEIGHT - y])
    const actual = points(bottom!)
    assert.equal(actual.length, reflected.length)
    actual.forEach(([x, y], index) => {
        assert.equal(x, reflected[index]![0])
        assert.ok(Math.abs(y - reflected[index]![1]!) < 0.002)
    })
    assert.ok(fill.endsWith('Z'))
})

test('keeps the stroke inside the canvas', () => {
    for (const smoothing of [true, false]) {
        for (const strokeWidth of [0, 1.5, 4, 60]) {
            const input = { ...options(LOUD, strokeWidth), smoothing }
            const mirror = buildMirrorWavePaths(input)!
            const inset = Math.min(CENTER, strokeWidth / 2)
            const all = [buildWavePath(input), mirror.fill, mirror.stroke]
            for (const [x, y] of all.flatMap(points)) {
                assert.ok(x >= 0 && x <= WIDTH, `x ${x}`)
                assert.ok(y >= inset && y <= HEIGHT - inset, `y ${y}`)
            }
        }
    }
})

test('smoothing switches between curves and straight segments', () => {
    assert.match(buildWavePath(options(LOUD)), /C/)
    const straight = buildWavePath({ ...options(LOUD), smoothing: false })
    assert.doesNotMatch(straight, /C/)
})

test('a peak keeps its side when the window rolls', () => {
    const sideOf = (path: string, x: number) =>
        Math.sign(points(path).find((point) => point[0] === x)![1] - CENTER)
    const before = buildWavePath({ ...options([2, 2, 34, 2]), phase: 10 })
    const after = buildWavePath({ ...options([2, 34, 2, 2]), phase: 11 })
    assert.equal(sideOf(before, 175), sideOf(after, 105))
})

test('splits regions by silence and playback without gaps', () => {
    const regions = buildWaveformRegions({
        inactive: [false, false, true, true],
        width: 100,
        height: 10,
        playedX: 25,
    })
    assert.deepEqual(regions, [
        { inactive: false, played: true, clip: 'M0 0H25V10H0Z' },
        { inactive: false, played: false, clip: 'M25 0H50V10H25Z' },
        { inactive: true, played: false, clip: 'M50 0H100V10H50Z' },
    ])
})

test('is a single region when the whole waveform has one color', () => {
    const input = { inactive: [false, false], width: 100, height: 10 }
    const clip = 'M0 0H100V10H0Z'
    assert.deepEqual(buildWaveformRegions(input), [
        { inactive: false, played: false, clip },
    ])
    assert.deepEqual(buildWaveformRegions({ ...input, playedX: 100 }), [
        { inactive: false, played: true, clip },
    ])
})

test('treats an unknown playback position as not played', () => {
    const input = { inactive: [false], width: 100, height: 10 }
    assert.deepEqual(
        buildWaveformRegions({ ...input, playedX: NaN }),
        buildWaveformRegions(input)
    )
})

test('covers a fractional width at full playback', () => {
    const regions = buildWaveformRegions({
        inactive: [false],
        width: 280.33,
        height: 10,
        playedX: 280.33,
    })
    assert.deepEqual(regions, [
        { inactive: false, played: true, clip: 'M0 0H280.33V10H0Z' },
    ])
})
