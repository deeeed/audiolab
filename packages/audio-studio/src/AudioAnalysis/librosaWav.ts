// Header-first WAV range reading for web extraction: only the header and the
// requested sample bytes are read, never the whole file.

/** Reads `length` bytes at `offset` (fewer at the end of the source). */
export type ByteReader = (
    offset: number,
    length: number
) => Promise<ArrayBuffer>

export interface WavLayout {
    /** 1 = integer PCM, 3 = IEEE float (WAVE_FORMAT_EXTENSIBLE resolved). */
    format: number
    bits: number
    channels: number
    sampleRate: number
    dataOffset: number
    /** Data chunk bytes, bounded by the source size. */
    dataSize: number
}

const WAV_ONLY =
    'extractLibrosaFeatures on web supports WAV input only; convert other formats to WAV first'

function tag(view: DataView, offset: number): string {
    return String.fromCharCode(
        view.getUint8(offset),
        view.getUint8(offset + 1),
        view.getUint8(offset + 2),
        view.getUint8(offset + 3)
    )
}

/** Walks the RIFF chunks up to `data`; rejects non-WAV and unsupported encodings. */
export async function readWavLayout(
    read: ByteReader,
    byteLength: number
): Promise<WavLayout> {
    const riff = new DataView(await read(0, 12))
    if (
        riff.byteLength < 12 ||
        tag(riff, 0) !== 'RIFF' ||
        tag(riff, 8) !== 'WAVE'
    ) {
        throw new Error(WAV_ONLY)
    }
    let fmt: DataView | null = null
    let offset = 12
    while (offset + 8 <= byteLength) {
        const header = new DataView(await read(offset, 8))
        if (header.byteLength < 8) break
        const id = tag(header, 0)
        const size = header.getUint32(4, true)
        const body = offset + 8
        if (id === 'fmt ') {
            fmt = new DataView(await read(body, Math.min(size, 40)))
        } else if (id === 'data') {
            if (!fmt || fmt.byteLength < 16) break
            let format = fmt.getUint16(0, true)
            if (format === 0xfffe && fmt.byteLength >= 26) {
                format = fmt.getUint16(24, true)
            }
            const bits = fmt.getUint16(14, true)
            const channels = fmt.getUint16(2, true)
            const sampleRate = fmt.getUint32(4, true)
            const supported =
                (format === 1 && [8, 16, 24, 32].includes(bits)) ||
                (format === 3 && (bits === 32 || bits === 64))
            if (!supported || channels < 1 || sampleRate <= 0) {
                throw new Error(
                    `Unsupported WAV encoding (format ${format}, ${bits}-bit); use PCM or float WAV`
                )
            }
            // Streaming writers may leave the size unset; bound it by the source.
            const dataSize = Math.min(size || Infinity, byteLength - body)
            return {
                format,
                bits,
                channels,
                sampleRate,
                dataOffset: body,
                dataSize,
            }
        }
        offset = body + size + (size & 1)
    }
    throw new Error(WAV_ONLY)
}

/**
 * Resolves `[startMs, endMs)` to whole frames of `layout`, rejecting invalid
 * ranges and ranges over `maxDurationMs` before any sample is read.
 */
export function wavFrameRange(
    layout: WavLayout,
    startMs: number,
    endMs: number | null,
    maxDurationMs: number
): { startFrame: number; frameCount: number } {
    const frameBytes = (layout.bits / 8) * layout.channels
    const total = Math.floor(layout.dataSize / frameBytes)
    const startFrame = Math.floor((startMs / 1000) * layout.sampleRate)
    const endFrame =
        endMs === null
            ? total
            : Math.min(total, Math.floor((endMs / 1000) * layout.sampleRate))
    if (!(startMs >= 0) || startFrame >= endFrame) {
        throw new Error('Invalid time range')
    }
    const durationMs = ((endFrame - startFrame) / layout.sampleRate) * 1000
    if (durationMs > maxDurationMs) {
        throw new Error(
            `Audio range is ${Math.round(durationMs)} ms; at most ${maxDurationMs} ms can be analysed per call. Pass startTimeMs/endTimeMs.`
        )
    }
    return { startFrame, frameCount: endFrame - startFrame }
}

/** Reads the sample bytes of a range resolved by {@link wavFrameRange}. */
export function readWavFrames(
    read: ByteReader,
    layout: WavLayout,
    range: { startFrame: number; frameCount: number }
): Promise<ArrayBuffer> {
    const frameBytes = (layout.bits / 8) * layout.channels
    return read(
        layout.dataOffset + range.startFrame * frameBytes,
        range.frameCount * frameBytes
    )
}

/** A random-access view of the web input. */
export interface WavSource {
    read: ByteReader
    byteLength: number
}

/** The subset of `fetch` used for range reads. */
export type RangeFetch = (
    uri: string,
    init: { headers: Record<string, string> }
) => Promise<Response>

function blobSource(blob: Blob): WavSource {
    return {
        read: (offset, length) =>
            blob.slice(offset, offset + length).arrayBuffer(),
        byteLength: blob.size,
    }
}

/** Header probe size: one request covers the RIFF chunks of typical files. */
const PROBE_BYTES = 65536

/**
 * Opens a URL for range reads. Servers that honour HTTP `Range` (206) are
 * read in pieces, so only the header and the requested samples are
 * downloaded; otherwise the response is kept once as a Blob and sliced.
 */
export async function openUrlSource(
    uri: string,
    fetchFn: RangeFetch = fetch
): Promise<WavSource> {
    const fetchWhole = async (): Promise<WavSource> => {
        const response = await fetchFn(uri, { headers: {} })
        if (!response.ok) {
            throw new Error(`Failed to fetch fileUri: ${response.statusText}`)
        }
        return blobSource(await response.blob())
    }
    let probe: Response
    try {
        probe = await fetchFn(uri, {
            headers: { Range: `bytes=0-${PROBE_BYTES - 1}` },
        })
    } catch {
        // e.g. a cross-origin server whose CORS policy refuses a Range header.
        return fetchWhole()
    }
    if (!probe.ok) {
        throw new Error(`Failed to fetch fileUri: ${probe.statusText}`)
    }
    if (probe.status !== 206) return blobSource(await probe.blob())
    const total = Number(
        /\/(\d+)\s*$/.exec(probe.headers.get('Content-Range') ?? '')?.[1]
    )
    // Range reads need the file size; a cross-origin response may hide it.
    if (!Number.isFinite(total)) return fetchWhole()
    const head = await probe.arrayBuffer()
    return {
        read: async (offset, length) => {
            if (offset + length <= head.byteLength) {
                return head.slice(offset, offset + length)
            }
            const response = await fetchFn(uri, {
                headers: { Range: `bytes=${offset}-${offset + length - 1}` },
            })
            if (response.status !== 206) {
                throw new Error(
                    `Range request for fileUri failed (HTTP ${response.status})`
                )
            }
            return response.arrayBuffer()
        },
        byteLength: total,
    }
}
