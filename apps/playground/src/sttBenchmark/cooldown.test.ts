import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { cooldown, START_SIGNAL } from './cooldown'

test('the start signal comes once, after the whole rest', async () => {
    const events: string[] = []
    const startedAt = Date.now()
    let signalledAt = 0
    await cooldown(2, { signal: new AbortController().signal, onStatus: (message) => events.push(message) }, () => {
        signalledAt = Date.now()
        events.push('start')
    })
    events.push('transcribe')
    assert.deepEqual(events, ['Cooling down, 2 s left', 'Cooling down, 1 s left', 'start', 'transcribe'])
    assert.ok(signalledAt - startedAt >= 1990)
})

test('without a rest the signal still comes', async () => {
    let signals = 0
    await cooldown(0, { signal: new AbortController().signal, onStatus: () => {} }, () => (signals += 1))
    assert.equal(signals, 1)
})

test('a run cancelled during the rest never signals', async () => {
    const controller = new AbortController()
    let signals = 0
    await assert.rejects(
        cooldown(1, { signal: controller.signal, onStatus: () => controller.abort() }, () => (signals += 1)),
        /Cancelled/,
    )
    assert.equal(signals, 0)
})

test('run_web.mjs waits for the same signal', () => {
    assert.ok(readFileSync('../../benchmarks/stt/web_sampling.mjs', 'utf8').includes(`'${START_SIGNAL}'`))
})
