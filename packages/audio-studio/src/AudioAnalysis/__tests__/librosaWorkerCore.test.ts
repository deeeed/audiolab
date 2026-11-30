import { computeLibrosaFeatures, readWavRange } from '../librosaWorkerCore'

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

describe('readWavRange', () => {
    it('mixes 16-bit stereo to mono with libsndfile scaling', () => {
        const buffer = wav(
            [
                [16384, 0],
                [-32768, -32768],
            ],
            16000,
            16,
            1
        )
        const { samples, sampleRate } = readWavRange(buffer, 0, null, 30000)
        expect(sampleRate).toBe(16000)
        expect(Array.from(samples)).toEqual([0.25, -1])
    })

    it('reads 24-bit extensible and 32-bit float', () => {
        const pcm24 = wav([[-4194304], [4194304]], 8000, 24, 0xfffe)
        expect(Array.from(readWavRange(pcm24, 0, null, 1000).samples)).toEqual([
            -0.5, 0.5,
        ])
        const f32 = wav([[0.125], [-0.75]], 8000, 32, 3)
        expect(Array.from(readWavRange(f32, 0, null, 1000).samples)).toEqual([
            0.125, -0.75,
        ])
    })

    it('reads only the requested range', () => {
        const frames = Array.from({ length: 1000 }, (_, i) => [i])
        const { samples } = readWavRange(
            wav(frames, 1000, 16, 1),
            100,
            103,
            1000
        )
        expect(Array.from(samples).map((v) => v * 32768)).toEqual([
            100, 101, 102,
        ])
    })

    it('rejects ranges over the cap before converting samples', () => {
        const buffer = wav([[0], [0], [0]], 1, 16, 1)
        expect(() => readWavRange(buffer, 0, null, 2000)).toThrow(
            'at most 2000 ms'
        )
        expect(() => readWavRange(buffer, -1, null, 5000)).toThrow(
            'Invalid time range'
        )
        expect(() => readWavRange(buffer, 2000, 1000, 5000)).toThrow(
            'Invalid time range'
        )
    })

    it('rejects non-WAV and unsupported encodings', () => {
        expect(() => readWavRange(new ArrayBuffer(64), 0, null, 1000)).toThrow(
            'WAV input only'
        )
        const alaw = wav([[0]], 8000, 16, 1)
        new DataView(alaw).setUint16(20, 6, true)
        expect(() => readWavRange(alaw, 0, null, 1000)).toThrow('Unsupported')
    })
})

describe('worker source', () => {
    it('core functions run when rebuilt from their source text', () => {
        // Mirrors how the worker source is assembled from toString().
        // eslint-disable-next-line no-new-func
        const rebuilt = new Function(
            `return [${readWavRange.toString()}, ${computeLibrosaFeatures.toString()}]`
        )() as [typeof readWavRange, typeof computeLibrosaFeatures]
        const buffer = wav([[16384], [-16384]], 16000, 16, 1)
        expect(Array.from(rebuilt[0](buffer, 0, null, 1000).samples)).toEqual([
            0.5, -0.5,
        ])
    })
})
