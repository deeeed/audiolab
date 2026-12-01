/**
 * The chunks a web MediaRecorder produces during one recording: every chunk, for the
 * final file, and the ones not yet sent to onAudioStream.
 */
export class CompressedChunks {
    private all: Blob[] = []
    private pending: Blob[] = []
    private bytes = 0

    get size(): number {
        return this.bytes
    }

    push(chunk: Blob): void {
        if (chunk.size === 0) return
        this.all.push(chunk)
        this.pending.push(chunk)
        this.bytes += chunk.size
    }

    /** Joins and clears the chunks not yet sent, or returns undefined if there are none. */
    takePending(): Blob | undefined {
        if (this.pending.length === 0) return undefined
        const data = new Blob(this.pending, { type: this.pending[0].type })
        this.pending = []
        return data
    }

    /** Every chunk so far, as the recording's file. */
    toBlob(type: string): Blob | undefined {
        return this.all.length > 0 ? new Blob(this.all, { type }) : undefined
    }

    list(): Blob[] {
        return [...this.all]
    }

    /** Puts a previous recorder's chunks ahead of this one's, after a device switch. */
    prepend(chunks: Blob[]): void {
        this.all = [...chunks, ...this.all]
        this.bytes = this.all.reduce((size, chunk) => size + chunk.size, 0)
    }

    clear(): void {
        this.all = []
        this.pending = []
        this.bytes = 0
    }
}
