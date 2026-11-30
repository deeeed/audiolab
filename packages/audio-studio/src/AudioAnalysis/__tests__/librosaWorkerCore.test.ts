import {
    openUrlSource,
    RangeFetch,
    readWavFrames,
    readWavLayout,
    wavFrameRange,
} from '../librosaWav'
import { computeLibrosaFeatures, pcmToMono } from '../librosaWorkerCore'

/** Builds a WAV with an extra chunk before `data`, like real recorders write. */
function wav(
    frames: number[][],
    sampleRate: number,
    bits: number,
    format: 1 | 3 | 0xfffe
): ArrayBuffer {
    const channels = frames[0].length
    const bytes = bits / 8
    const fmtSize = format === 0xfffe ? 40 : 16
    const dataSize = frames.length * channels * bytes
    const buffer = new ArrayBuffer(12 + 8 + fmtSize + 8 + 2 + 8 + dataSize)
    const view = new DataView(buffer)
    const tag = (at: number, s: string) =>
        [...s].forEach((ch, i) => view.setUint8(at + i, ch.charCodeAt(0)))
    tag(0, 'RIFF')
    view.setUint32(4, buffer.byteLength - 8, true)
    tag(8, 'WAVE')
    tag(12, 'fmt ')
    view.setUint32(16, fmtSize, true)
    view.setUint16(20, format, true)
    view.setUint16(22, channels, true)
    view.setUint32(24, sampleRate, true)
    view.setUint16(34, bits, true)
    if (format === 0xfffe) view.setUint16(20 + 24, 1, true) // PCM sub-format
    let at = 20 + fmtSize
    tag(at, 'LIST')
    view.setUint32(at + 4, 2, true)
    at += 10
    tag(at, 'data')
    view.setUint32(at + 4, dataSize, true)
    at += 8
    for (const frame of frames) {
        for (const v of frame) {
            if (format === 3) view.setFloat32(at, v, true)
            else if (bits === 16) view.setInt16(at, v, true)
            else if (bits === 24) {
                view.setUint8(at, v & 0xff)
                view.setUint8(at + 1, (v >> 8) & 0xff)
                view.setInt8(at + 2, v >> 16)
            }
            at += bytes
        }
    }
    return buffer
}

function reader(buffer: ArrayBuffer) {
    const reads: { offset: number; length: number }[] = []
    const read = async (offset: number, length: number) => {
        reads.push({ offset, length })
        return buffer.slice(offset, offset + length)
    }
    return { read, reads, byteLength: buffer.byteLength }
}

async function readRange(
    buffer: ArrayBuffer,
    startMs: number,
    endMs: number | null,
    maxDurationMs: number
) {
    const { read, byteLength } = reader(buffer)
    const layout = await readWavLayout(read, byteLength)
    const range = wavFrameRange(layout, startMs, endMs, maxDurationMs)
    const bytes = await readWavFrames(read, layout, range)
    return {
        samples: pcmToMono(bytes, layout.format, layout.bits, layout.channels),
        sampleRate: layout.sampleRate,
    }
}

describe('WAV range reading', () => {
    it('mixes 16-bit stereo to mono with libsndfile scaling', async () => {
        const buffer = wav(
            [
                [16384, 0],
                [-32768, -32768],
            ],
            16000,
            16,
            1
        )
        const { samples, sampleRate } = await readRange(buffer, 0, null, 30000)
        expect(sampleRate).toBe(16000)
        expect(Array.from(samples)).toEqual([0.25, -1])
    })

    it('reads 24-bit extensible and 32-bit float', async () => {
        const pcm24 = wav([[-4194304], [4194304]], 8000, 24, 0xfffe)
        expect(
            Array.from((await readRange(pcm24, 0, null, 1000)).samples)
        ).toEqual([-0.5, 0.5])
        const f32 = wav([[0.125], [-0.75]], 8000, 32, 3)
        expect(
            Array.from((await readRange(f32, 0, null, 1000)).samples)
        ).toEqual([0.125, -0.75])
    })

    it('reads only the requested range', async () => {
        const frames = Array.from({ length: 1000 }, (_, i) => [i])
        const { samples } = await readRange(
            wav(frames, 1000, 16, 1),
            100,
            103,
            1000
        )
        expect(Array.from(samples).map((v) => v * 32768)).toEqual([
            100, 101, 102,
        ])
    })

    it('stops at the data chunk, ignoring trailing chunks', async () => {
        const base = wav([[100], [200]], 1000, 16, 1)
        const withTail = new Uint8Array(base.byteLength + 12)
        withTail.set(new Uint8Array(base), 0)
        withTail.set([76, 73, 83, 84, 4, 0, 0, 0, 1, 2, 3, 4], base.byteLength)
        const { samples } = await readRange(withTail.buffer, 0, null, 1000)
        expect(Array.from(samples).map((v) => v * 32768)).toEqual([100, 200])
    })

    it('rejects ranges over the cap without reading samples', async () => {
        const buffer = wav([[0], [0], [0]], 1, 16, 1)
        const { read, reads, byteLength } = reader(buffer)
        const layout = await readWavLayout(read, byteLength)
        expect(() => wavFrameRange(layout, 0, null, 2000)).toThrow(
            'at most 2000 ms'
        )
        // Only RIFF, chunk headers and fmt were read; never the data chunk body.
        expect(
            reads.every((r) => r.offset + r.length <= layout.dataOffset)
        ).toBe(true)
        expect(() => wavFrameRange(layout, -1, null, 5000)).toThrow(
            'Invalid time range'
        )
        expect(() => wavFrameRange(layout, 2000, 1000, 5000)).toThrow(
            'Invalid time range'
        )
    })

    it('rejects non-WAV and unsupported encodings', async () => {
        const blank = reader(new ArrayBuffer(64))
        await expect(
            readWavLayout(blank.read, blank.byteLength)
        ).rejects.toThrow('WAV input only')
        const alaw = wav([[0]], 8000, 16, 1)
        new DataView(alaw).setUint16(20, 6, true)
        const r = reader(alaw)
        await expect(readWavLayout(r.read, r.byteLength)).rejects.toThrow(
            'Unsupported'
        )
    })
})

/** A fetch that serves `buffer`, honouring Range unless `ignoreRange`; counts body bytes. */
function server(
    buffer: ArrayBuffer,
    ignoreRange = false,
    hideTotal = false,
    refuseRange = false
) {
    const served = { bytes: 0, requests: 0 }
    const fetchFn: RangeFetch = async (_uri, init) => {
        served.requests++
        const range = init.headers.Range
        if (range && refuseRange) throw new TypeError('Failed to fetch')
        const m = range && /bytes=(\d+)-(\d+)/.exec(range)
        if (!m || ignoreRange) {
            served.bytes += buffer.byteLength
            return new Response(buffer, { status: 200 })
        }
        const start = Number(m[1])
        const end = Math.min(Number(m[2]) + 1, buffer.byteLength)
        served.bytes += end - start
        return new Response(buffer.slice(start, end), {
            status: 206,
            headers: {
                'Content-Range': `bytes ${start}-${end - 1}/${
                    hideTotal ? '*' : buffer.byteLength
                }`,
            },
        })
    }
    return { fetchFn, served }
}

describe('openUrlSource', () => {
    // 20 s of 16-bit mono at 8 kHz = 320 kB, larger than the header probe.
    const frames = Array.from({ length: 160000 }, (_, i) => [i % 1000])
    const big = wav(frames, 8000, 16, 1)

    it('downloads only the header probe and the requested range', async () => {
        const { fetchFn, served } = server(big)
        const source = await openUrlSource('https://x/a.wav', fetchFn)
        const layout = await readWavLayout(source.read, source.byteLength)
        const range = wavFrameRange(layout, 15000, 16000, 30000)
        const bytes = await readWavFrames(source.read, layout, range)
        expect(bytes.byteLength).toBe(16000)
        expect(served.bytes).toBe(65536 + 16000)
        expect(new DataView(bytes).getInt16(0, true)).toBe(120000 % 1000)
    })

    it('rejects an over-cap range after downloading only the probe', async () => {
        const { fetchFn, served } = server(big)
        const source = await openUrlSource('https://x/a.wav', fetchFn)
        const layout = await readWavLayout(source.read, source.byteLength)
        expect(() => wavFrameRange(layout, 0, null, 10000)).toThrow(
            'at most 10000 ms'
        )
        expect(served).toEqual({ bytes: 65536, requests: 1 })
    })

    it('falls back to one full download when Range is ignored', async () => {
        const { fetchFn, served } = server(big, true)
        const source = await openUrlSource('https://x/a.wav', fetchFn)
        const layout = await readWavLayout(source.read, source.byteLength)
        const range = wavFrameRange(layout, 0, 1000, 30000)
        expect(
            (await readWavFrames(source.read, layout, range)).byteLength
        ).toBe(16000)
        expect(served).toEqual({ bytes: big.byteLength, requests: 1 })
    })

    it('reads the whole body when the total size is hidden', async () => {
        // An unset data size (streamed WAV) must still resolve to the real end.
        const streamed = big.slice(0)
        new DataView(streamed).setUint32(
            new Uint8Array(streamed).findIndex(
                (_, i, a) =>
                    a[i] === 100 &&
                    a[i + 1] === 97 &&
                    a[i + 2] === 116 &&
                    a[i + 3] === 97
            ) + 4,
            0,
            true
        )
        const { fetchFn, served } = server(streamed, false, true)
        const source = await openUrlSource('https://x/a.wav', fetchFn)
        const layout = await readWavLayout(source.read, source.byteLength)
        const range = wavFrameRange(layout, 0, null, 30000)
        expect(range.frameCount).toBe(160000)
        expect(served.bytes).toBe(65536 + big.byteLength)
    })

    it('retries without Range when the ranged request is refused', async () => {
        const { fetchFn, served } = server(big, false, false, true)
        const source = await openUrlSource('https://x/a.wav', fetchFn)
        expect(source.byteLength).toBe(big.byteLength)
        expect(served.requests).toBe(2)
    })
})

describe('worker source', () => {
    it('core functions run when rebuilt from their source text', () => {
        // Mirrors how the worker source is assembled from toString().
        // eslint-disable-next-line no-new-func
        const rebuilt = new Function(
            `return [${pcmToMono.toString()}, ${computeLibrosaFeatures.toString()}]`
        )() as [typeof pcmToMono, typeof computeLibrosaFeatures]
        const bytes = new Int16Array([16384, -16384]).buffer
        expect(Array.from(rebuilt[0](bytes, 1, 16, 1))).toEqual([0.5, -0.5])
    })
})
