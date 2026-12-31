import assert from 'node:assert/strict'
import { test } from 'node:test'

import { fraction, reduceProgress, startProgress, stepDetail, type ProgressEvent } from './progress'

test('events only change their own engine', () => {
    const events: ProgressEvent[] = [
        { type: 'audio', done: 10, total: 10 },
        { type: 'step', engineId: 'a', step: 'download', done: 5e6, total: 35e6 },
        { type: 'clip', engineId: 'a', step: 'file', done: 1, total: 10, text: 'hello', wordErrors: 0.1, speed: 12 },
        { type: 'finished', engineId: 'a', failed: false },
        { type: 'step', engineId: 'b', step: 'load', done: 0, total: 1 },
        { type: 'finished', engineId: 'b', failed: true },
    ]
    const { audio, engines } = events.reduce(reduceProgress, startProgress(['a', 'b', 'c'], 10))
    assert.deepEqual(audio, { done: 10, total: 10 })
    assert.deepEqual(engines.map((engine) => engine.state), ['done', 'failed', 'waiting'])
    assert.equal(engines[0].latest?.text, 'hello')
    assert.deepEqual(engines[0].counts.download, { done: 5e6, total: 35e6 })
    assert.equal(engines[1].step, 'load')
    const [live] = reduceProgress({ audio, engines }, { type: 'step', engineId: 'a', step: 'live', done: 0, total: 2 }).engines
    assert.equal(live.latest, null)
})

test('details use the unit of the step', () => {
    assert.equal(stepDetail('download', { done: 5.21e6, total: 35.4e6 }), '5.2 of 35 MB')
    assert.equal(stepDetail('rest', { done: 32, total: 60 }), '28 s left')
    assert.equal(stepDetail('file', { done: 3, total: 10 }), '3 of 10 clips')
    assert.equal(stepDetail('live', undefined), '')
})

test('a fraction stays between 0 and 1', () => {
    assert.equal(fraction({ done: 0, total: 0 }), 0)
    assert.equal(fraction({ done: 12, total: 10 }), 1)
})
