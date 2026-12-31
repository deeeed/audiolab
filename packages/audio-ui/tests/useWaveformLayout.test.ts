import assert from 'node:assert/strict'
import { test } from 'node:test'

import { computeWaveformLayout } from '../src/hooks/useWaveformLayout.ts'

const HEIGHT = 34
const RANGE = { min: 0, max: 1 }

function heights(
    points: { amplitude: number; silent?: boolean }[],
    options: Partial<Parameters<typeof computeWaveformLayout>[0]> = {}
): number[] {
    return computeWaveformLayout({
        width: 280,
        height: HEIGHT,
        dataPoints: points,
        amplitudeRange: RANGE,
        ...options,
    }).bars.map((bar) => bar.height)
}

function assertClose(actual: number | undefined, expected: number) {
    assert.ok(
        actual !== undefined && Math.abs(actual - expected) < 1e-9,
        `${actual} is not ${expected}`
    )
}

const SPEECH = [{ amplitude: 0.01 }, { amplitude: 0.04 }, { amplitude: 0.08 }]

test('scales mobile speech in each amplitude scale', () => {
    const expected = {
        linear: [1, 0.04 * HEIGHT, 0.08 * HEIGHT],
        sqrt: [0.1 * HEIGHT, 0.2 * HEIGHT, Math.sqrt(0.08) * HEIGHT],
        log: [0.01, 0.04, 0.08].map(
            (value) => ((Math.log10(value) + 4) / 4) * HEIGHT
        ),
    }
    for (const scale of ['linear', 'sqrt', 'log'] as const) {
        const actual = heights(SPEECH, { amplitudeScale: scale })
        actual.forEach((value, i) => assertClose(value, expected[scale][i]!))
    }
})

test('sensitivity multiplies the scaled amplitude and clamps at the height', () => {
    const [low, , high] = heights(SPEECH, { sensitivity: 3 })
    assertClose(low, 0.3 * HEIGHT)
    assertClose(high, 3 * Math.sqrt(0.08) * HEIGHT)
    assert.deepEqual(heights([{ amplitude: 1 }], { sensitivity: 3 }), [HEIGHT])
    assert.deepEqual(heights([{ amplitude: 5 }]), [HEIGHT])
})

test('applies sensitivity before clamping amplitudes above the range', () => {
    const points = [{ amplitude: 0.2 }, { amplitude: 0.4 }]
    const options = {
        amplitudeRange: { min: 0, max: 0.2 },
        amplitudeScale: 'linear' as const,
        sensitivity: 0.5,
    }
    assert.deepEqual(heights(points, options), [HEIGHT / 2, HEIGHT])
})

test('ignores a sensitivity that is not finite and positive', () => {
    const expected = heights(SPEECH)
    for (const sensitivity of [0, -2, NaN, Infinity]) {
        assert.deepEqual(heights(SPEECH, { sensitivity }), expected)
    }
})

test('keeps silent points at minBarHeight once sensitivity is set', () => {
    const noise = [{ amplitude: 0.04, silent: true }]
    assert.deepEqual(heights(noise, { sensitivity: 3, minBarHeight: 2 }), [2])
    assert.deepEqual(heights(noise, { flattenSilence: true }), [1])
})

test('leaves silent points as they were by default', () => {
    assertClose(heights([{ amplitude: 0.04, silent: true }])[0], 0.2 * HEIGHT)
})

test('uses minBarHeight for zero and invalid amplitudes', () => {
    const points = [{ amplitude: 0 }, { amplitude: NaN }, { amplitude: -1 }]
    assert.deepEqual(heights(points, { minBarHeight: 2 }), [2, 2, 2])
})

test('returns no bars without points or room', () => {
    assert.deepEqual(heights([]), [])
    assert.deepEqual(heights(SPEECH, { height: 0 }), [])
})
