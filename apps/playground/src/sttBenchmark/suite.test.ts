import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { countWordErrors, ENGINES, enginesFor, MANIFEST, MANIFEST_SHA256, pickClips } from './suite'

test('engines.json carries the checksum of manifest.json', () => {
    const bytes = readFileSync('../../benchmarks/stt/manifest.json')
    assert.equal(MANIFEST_SHA256, createHash('sha256').update(bytes).digest('hex'))
})

test('the full run has every clip and short runs are spread out', () => {
    assert.deepEqual(pickClips(200), MANIFEST.clips)
    const few = pickClips(10)
    assert.equal(new Set(few.map((clip) => clip.id)).size, 10)
    assert.ok(new Set(few.map((clip) => clip.id.split('-')[0])).size > 5)
    // Short runs still have clips for live mode.
    assert.ok(few.some((clip) => MANIFEST.live_clip_ids.includes(clip.id)))
})

test('web never claims the phone models of Moonshine', () => {
    const web = enginesFor('web').map((engine) => engine.id)
    assert.deepEqual(web, ['tinyasr-int4', 'parakeet-tdt-110m-int8', 'parakeet-ctc-110m-int8', 'moonshine-tiny-web', 'moonshine-tiny-web-whole', 'moonshine-base-web', 'moonshine-base-web-whole'])
    assert.equal(enginesFor('ios').length, 11)
    assert.equal(new Set(ENGINES.map((engine) => engine.id)).size, ENGINES.length)
})

test('word errors ignore case and punctuation', () => {
    assert.deepEqual(countWordErrors('STUFF IT INTO YOU', 'Stuff it, into you.'), { errors: 0, words: 4 })
    assert.deepEqual(countWordErrors('HE HOPED', 'Yeah. He hopped'), { errors: 2, words: 2 })
    assert.deepEqual(countWordErrors('HE HOPED', ''), { errors: 2, words: 2 })
})
