import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { test } from 'node:test'

import { decodeFlac, encodeWav } from './flac'
import { sha256 } from './sha256'

test('sha256 matches node for lengths around the block size', () => {
    for (const length of [0, 1, 55, 56, 63, 64, 65, 1000]) {
        const data = Uint8Array.from({ length }, (_, index) => (index * 31) & 255)
        assert.equal(sha256(data), createHash('sha256').update(data).digest('hex'))
    }
})

test('a hand-made verbatim FLAC frame decodes to its samples', () => {
    const samples = [0, 1, -1, 32767, -32768, 1234, -4321, 7]
    const head = [0x66, 0x4c, 0x61, 0x43, 0x80, 0, 0, 34]
    // STREAMINFO: sizes (10 bytes), 16000 Hz, 1 channel, 16 bits, 8 samples, MD5
    const info = [0, 8, 0, 8, 0, 0, 0, 0, 0, 0, 0x03, 0xe8, 0x00, 0xf0, 0, 0, 0, 8, ...Array<number>(16).fill(0)]
    const frame = [0xff, 0xf8, 0x65, 0x08, 0, samples.length - 1, 0, 0x02]
    const body = samples.flatMap((value) => [(value >> 8) & 255, value & 255])
    const decoded = decodeFlac(Uint8Array.from([...head, ...info, ...frame, ...body, 0, 0]))
    assert.equal(decoded.sampleRate, 16000)
    assert.deepEqual(Array.from(decoded.samples), samples)
    assert.equal(encodeWav(decoded).length, 44 + samples.length * 2)
})

// STT_BENCH_FLAC_DIR=<unpacked test-clean clips as ID.flac> checks the decoder on real speech.
const directory = process.env.STT_BENCH_FLAC_DIR
test('real clips decode to the pinned WAV files', { skip: !directory }, () => {
    const manifest = JSON.parse(readFileSync('../../benchmarks/stt/manifest.json', 'utf8')) as {
        clips: { id: string; wav_sha256: string }[]
    }
    let checked = 0
    for (const clip of manifest.clips) {
        const path = `${directory}/${clip.id}.flac`
        if (!existsSync(path)) continue
        assert.equal(sha256(encodeWav(decodeFlac(new Uint8Array(readFileSync(path))))), clip.wav_sha256, clip.id)
        checked += 1
    }
    assert.ok(checked > 0)
})
