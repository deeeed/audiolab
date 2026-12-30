import assert from 'node:assert/strict'
import { test } from 'node:test'

import { measureOthers, START_SIGNAL, startedEngine } from './web_sampling.mjs'

const logged = (type, ...values) => ({ method: 'Runtime.consoleAPICalled', params: { type, args: values.map((value) => ({ value })) } })

test('only the start signal names an engine', () => {
    assert.equal(startedEngine(logged('log', START_SIGNAL, 'tinyasr-int4')), 'tinyasr-int4')
    assert.equal(startedEngine(logged('log', 'something else', 'tinyasr-int4')), null)
    assert.equal(startedEngine(logged('error', START_SIGNAL, 'tinyasr-int4')), null)
    assert.equal(startedEngine({ id: 1, result: {} }), null)
})

test('a cooldown before the signal does not dilute other programs', () => {
    // 45 s of rest, then 60 s in which others use 4 cores and Chrome uses 2.
    let time = 0
    const cpu = () => {
        const active = Math.max(0, time - 45)
        return { all: 6 * active, own: 2 * active }
    }
    const fromNavigation = measureOthers(cpu, () => time * 1000)
    time = 45
    const fromSignal = measureOthers(cpu, () => time * 1000)
    time = 105
    assert.equal(fromSignal(), 4)
    assert.equal(fromNavigation(), 2.29) // under the limit of 2.7, which is how a busy run could pass
})
