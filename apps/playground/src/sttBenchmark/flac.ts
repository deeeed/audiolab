/**
 * Decodes the 16-bit mono FLAC files of LibriSpeech, bit for bit, so a clip can be checked against
 * the pinned checksum on every platform. Platform decoders differ or are missing. Not a general decoder.
 */
export interface FlacAudio {
    sampleRate: number
    samples: Int16Array
}

const BLOCK_SIZES = [0, 192, 576, 1152, 2304, 4608, 0, 0, 256, 512, 1024, 2048, 4096, 8192, 16384, 32768]
const FIXED_COEFFICIENTS = [[], [1], [2, -1], [3, -3, 1], [4, -6, 4, -1]]

class BitReader {
    private position = 0

    constructor(
        private readonly bytes: Uint8Array,
        byteOffset: number,
    ) {
        this.position = byteOffset * 8
    }

    get done(): boolean {
        return this.position >= this.bytes.length * 8
    }

    unsigned(count: number): number {
        let value = 0
        let left = count
        while (left > 0) {
            if (this.done) throw new Error('FLAC data ends early')
            const available = 8 - (this.position & 7)
            const take = Math.min(available, left)
            const bits = (this.bytes[this.position >> 3] >> (available - take)) & ((1 << take) - 1)
            value = value * (1 << take) + bits
            this.position += take
            left -= take
        }
        return value
    }

    signed(count: number): number {
        const value = this.unsigned(count)
        return value >= 2 ** (count - 1) ? value - 2 ** count : value
    }

    unary(): number {
        let zeros = 0
        while (this.unsigned(1) === 0) zeros += 1
        return zeros
    }

    align(): void {
        this.position = (this.position + 7) & ~7
    }
}

function readResidual(reader: BitReader, out: Int32Array, blockSize: number, order: number): void {
    const method = reader.unsigned(2)
    if (method > 1) throw new Error('Unsupported FLAC residual')
    const parameterBits = method === 0 ? 4 : 5
    const escape = method === 0 ? 15 : 31
    const partitions = 1 << reader.unsigned(4)
    let index = order
    for (let partition = 0; partition < partitions; partition += 1) {
        const end = ((partition + 1) * blockSize) / partitions
        const parameter = reader.unsigned(parameterBits)
        if (parameter === escape) {
            const bits = reader.unsigned(5)
            for (; index < end; index += 1) out[index] = bits === 0 ? 0 : reader.signed(bits)
        } else {
            for (; index < end; index += 1) {
                const value = reader.unary() * 2 ** parameter + reader.unsigned(parameter)
                out[index] = value % 2 === 0 ? value / 2 : -(value + 1) / 2
            }
        }
    }
}

function predict(out: Int32Array, blockSize: number, coefficients: number[], shift: number): void {
    const order = coefficients.length
    const divisor = 2 ** shift
    for (let index = order; index < blockSize; index += 1) {
        let sum = 0
        for (let lag = 0; lag < order; lag += 1) sum += coefficients[lag] * out[index - 1 - lag]
        out[index] += Math.floor(sum / divisor)
    }
}

function readSubframe(reader: BitReader, blockSize: number, sampleBits: number): Int32Array {
    const out = new Int32Array(blockSize)
    if (reader.unsigned(1) !== 0) throw new Error('Invalid FLAC subframe')
    const type = reader.unsigned(6)
    const wasted = reader.unsigned(1) ? reader.unary() + 1 : 0
    const bits = sampleBits - wasted
    if (type === 0) {
        out.fill(reader.signed(bits))
    } else if (type === 1) {
        for (let index = 0; index < blockSize; index += 1) out[index] = reader.signed(bits)
    } else if (type >= 8 && type <= 12) {
        const order = type - 8
        for (let index = 0; index < order; index += 1) out[index] = reader.signed(bits)
        readResidual(reader, out, blockSize, order)
        predict(out, blockSize, FIXED_COEFFICIENTS[order], 0)
    } else if (type >= 32) {
        const order = type - 31
        for (let index = 0; index < order; index += 1) out[index] = reader.signed(bits)
        const precision = reader.unsigned(4) + 1
        const shift = reader.signed(5)
        const coefficients = Array.from({ length: order }, () => reader.signed(precision))
        readResidual(reader, out, blockSize, order)
        predict(out, blockSize, coefficients, shift)
    } else {
        throw new Error(`Unsupported FLAC subframe ${type}`)
    }
    if (wasted > 0) for (let index = 0; index < blockSize; index += 1) out[index] *= 2 ** wasted
    return out
}

export function decodeFlac(bytes: Uint8Array): FlacAudio {
    if (String.fromCharCode(...bytes.subarray(0, 4)) !== 'fLaC') throw new Error('Not a FLAC file')
    const header = new BitReader(bytes, 8)
    header.unsigned(80) // block and frame sizes
    const sampleRate = header.unsigned(20)
    const channels = header.unsigned(3) + 1
    const sampleBits = header.unsigned(5) + 1
    const total = header.unsigned(36)
    if (channels !== 1 || sampleBits !== 16) throw new Error('Expected 16-bit mono FLAC')

    let offset = 4
    for (let last = false; !last; ) {
        last = (bytes[offset] & 0x80) !== 0
        offset += 4 + ((bytes[offset + 1] << 16) | (bytes[offset + 2] << 8) | bytes[offset + 3])
    }

    const samples = new Int16Array(total)
    const reader = new BitReader(bytes, offset)
    for (let written = 0; written < total; ) {
        if (reader.unsigned(14) !== 0x3ffe) throw new Error('Lost the FLAC frame sync')
        reader.unsigned(2)
        const sizeCode = reader.unsigned(4)
        const rateCode = reader.unsigned(4)
        reader.unsigned(8) // channel layout, sample size
        // The frame number is coded like UTF-8.
        const lead = reader.unsigned(8)
        for (let mask = 0x40; lead & 0x80 && lead & mask; mask >>= 1) reader.unsigned(8)
        const blockSize =
            sizeCode === 6
                ? reader.unsigned(8) + 1
                : sizeCode === 7
                  ? reader.unsigned(16) + 1
                  : BLOCK_SIZES[sizeCode]
        if (rateCode >= 12) reader.unsigned(rateCode === 12 ? 8 : 16)
        reader.unsigned(8) // CRC-8. The checksum of the whole clip is checked instead.
        samples.set(readSubframe(reader, blockSize, sampleBits), written)
        written += blockSize
        reader.align()
        reader.unsigned(16) // CRC-16
    }
    return { sampleRate, samples }
}

/** The same bytes that benchmarks/stt/download_clips.py writes. */
export function encodeWav({ sampleRate, samples }: FlacAudio): Uint8Array {
    const bytes = new Uint8Array(44 + samples.length * 2)
    const view = new DataView(bytes.buffer)
    const text = (at: number, value: string) => {
        for (let index = 0; index < value.length; index += 1) bytes[at + index] = value.charCodeAt(index)
    }
    text(0, 'RIFF')
    view.setUint32(4, 36 + samples.length * 2, true)
    text(8, 'WAVEfmt ')
    view.setUint32(16, 16, true)
    view.setUint16(20, 1, true)
    view.setUint16(22, 1, true)
    view.setUint32(24, sampleRate, true)
    view.setUint32(28, sampleRate * 2, true)
    view.setUint16(32, 2, true)
    view.setUint16(34, 16, true)
    text(36, 'data')
    view.setUint32(40, samples.length * 2, true)
    for (let index = 0; index < samples.length; index += 1) view.setInt16(44 + index * 2, samples[index], true)
    return bytes
}
