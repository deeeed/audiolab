// Hermes has no crypto.subtle, and the clips and models have pinned checksums.
const ROUND = new Uint32Array(64)
const START = new Uint32Array(8)
for (let candidate = 2, found = 0; found < 64; candidate += 1) {
    let prime = true
    for (let divisor = 2; divisor * divisor <= candidate; divisor += 1) {
        if (candidate % divisor === 0) prime = false
    }
    if (!prime) continue
    if (found < 8) START[found] = (Math.sqrt(candidate) % 1) * 2 ** 32
    ROUND[found] = (Math.cbrt(candidate) % 1) * 2 ** 32
    found += 1
}

export function sha256(data: Uint8Array): string {
    const padded = new Uint8Array(((data.length + 72) >> 6) << 6)
    padded.set(data)
    padded[data.length] = 0x80
    const view = new DataView(padded.buffer)
    view.setUint32(padded.length - 8, Math.floor((data.length * 8) / 2 ** 32))
    view.setUint32(padded.length - 4, (data.length * 8) >>> 0)

    const state = Uint32Array.from(START)
    const words = new Uint32Array(64)
    for (let block = 0; block < padded.length; block += 64) {
        for (let index = 0; index < 16; index += 1) words[index] = view.getUint32(block + index * 4)
        for (let index = 16; index < 64; index += 1) {
            const a = words[index - 15]
            const b = words[index - 2]
            const s0 = ((a >>> 7) | (a << 25)) ^ ((a >>> 18) | (a << 14)) ^ (a >>> 3)
            const s1 = ((b >>> 17) | (b << 15)) ^ ((b >>> 19) | (b << 13)) ^ (b >>> 10)
            words[index] = words[index - 16] + s0 + words[index - 7] + s1
        }
        let [a, b, c, d, e, f, g, h] = state
        for (let index = 0; index < 64; index += 1) {
            const s1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7))
            const t1 = (h + s1 + ((e & f) ^ (~e & g)) + ROUND[index] + words[index]) | 0
            const s0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10))
            const t2 = (s0 + ((a & b) ^ (a & c) ^ (b & c))) | 0
            h = g
            g = f
            f = e
            e = (d + t1) | 0
            d = c
            c = b
            b = a
            a = (t1 + t2) | 0
        }
        const next = [a, b, c, d, e, f, g, h]
        for (let index = 0; index < 8; index += 1) state[index] += next[index]
    }
    return Array.from(state, (value) => value.toString(16).padStart(8, '0')).join('')
}
