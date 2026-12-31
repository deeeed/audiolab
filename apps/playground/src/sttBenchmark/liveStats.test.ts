import assert from 'node:assert/strict'
import { test } from 'node:test'

import { liveFigures, scoreLiveClip, seconds } from './liveStats'
import { shareLiveText, SHARE_URL } from './share'

const clip = { id: 'a', duration_s: 4, wav_sha256: '', hf_row: 0, reference: 'ONE TWO THREE FOUR' }

test('the finished text is timed from the end of the recording', () => {
    const result = scoreLiveClip(clip, { text: 'one two tree four', wall_ms: 4350, first_text_ms: 900 }, 120)
    assert.equal(result.finalTextMs, 350)
    assert.equal(result.errors, 1)
    assert.equal(result.words, 4)
})

test('times are the median, the backlog is the worst, and a clip without words has no first words', () => {
    const score = (wall_ms: number, first_text_ms: number | null, behind: number) =>
        scoreLiveClip(clip, { text: first_text_ms === null ? '' : 'one two three four', wall_ms, first_text_ms }, behind)
    const figures = liveFigures([score(4100, 500, 40), score(4300, 700, 900), score(9000, null, 60)])
    assert.deepEqual(figures, { wordErrors: 4 / 12, firstWordsMs: 600, finalTextMs: 300, longestBacklogMs: 900 })
    assert.equal(liveFigures([score(4100, null, 40)]).firstWordsMs, null)
    assert.equal(
        shareLiveText('Pixel 6a, Android 16', 3, [{ engineName: 'TinyASR', figures }]).split('\n').slice(3).join('\n'),
        `TinyASR: first words after 0.60 s, finished 0.30 s after the end, 0.90 s of audio waiting at most, 33.3% word errors\n\n${SHARE_URL}?mode=live`,
    )
})

test('seconds', () => {
    assert.equal(seconds(42), '0.04 s')
    assert.equal(seconds(1234), '1.2 s')
})
