import assert from 'node:assert/strict'
import { test } from 'node:test'

import { LiveClock, SAMPLE_RATE } from './liveClock'

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const clip = new Float32Array(SAMPLE_RATE / 2)

function paced(signal = new AbortController().signal) {
    const backlogs: number[] = []
    const clock = new LiveClock({ signal, onStart: () => undefined, onPiece: (_text, _heard, backlog) => backlogs.push(backlog) })
    return { backlogs, clock }
}

test('a paced clip takes as long as its audio', async () => {
    const { backlogs, clock } = paced()
    await clock.feed(clip, () => Promise.resolve(''))
    const { first_text_ms, wall_ms } = clock.result('')
    assert.ok(wall_ms >= 495 && wall_ms < 700, `${wall_ms}`)
    assert.equal(first_text_ms, null)
    assert.equal(backlogs.length, 5)
})

test('the backlog never counts more audio than the clip has', async () => {
    const { backlogs, clock } = paced()
    await clock.feed(clip, async () => {
        await wait(200)
        return 'word'
    })
    assert.ok(clock.result('word').wall_ms >= 1000)
    assert.ok(Math.max(...backlogs) <= 300, `${backlogs.join()}`)
    assert.equal(backlogs.at(-1), 0)
})

test('words that arrive after the end count when they arrive', async () => {
    const { clock } = paced()
    await clock.feed(clip, () => Promise.resolve(''))
    const finished = clock.result('')
    await wait(60)
    clock.saw('late')
    await wait(60)
    const settled = clock.settled('late')
    assert.equal(finished.first_text_ms, null)
    assert.ok(settled.first_text_ms !== null && settled.first_text_ms >= finished.wall_ms + 55)
    assert.equal(settled.wall_ms, settled.first_text_ms)
})

test('a cancelled clip stops at the next piece', async () => {
    const abort = new AbortController()
    const { backlogs, clock } = paced(abort.signal)
    setTimeout(() => abort.abort(), 150)
    await assert.rejects(clock.feed(clip, () => Promise.resolve('')), /Cancelled/)
    assert.equal(backlogs.length, 1)
})

test('without a pace the clip runs as fast as it can', async () => {
    const clock = new LiveClock()
    await clock.feed(clip, () => Promise.resolve('word'))
    const { first_text_ms, wall_ms } = clock.result('word')
    assert.ok(wall_ms < 100)
    assert.ok(first_text_ms !== null && first_text_ms >= 100 && first_text_ms < 200)
})
