import { CompressedChunks } from './compressedChunks'

const chunk = (text: string) => new Blob([text], { type: 'audio/webm' })
const bytes = async (blob: Blob | undefined) =>
    blob ? Buffer.from(await blob.arrayBuffer()).toString() : ''

describe('CompressedChunks', () => {
    it('sends every chunk once, and the sent chunks join into the file', async () => {
        const chunks = new CompressedChunks()
        const sent: string[] = []

        // Two chunks before the first PCM event, one before the second.
        chunks.push(chunk('aa'))
        chunks.push(chunk('bbb'))
        sent.push(await bytes(chunks.takePending()))
        chunks.push(chunk('c'))
        sent.push(await bytes(chunks.takePending()))
        // A PCM event with nothing new carries no compression.
        expect(chunks.takePending()).toBeUndefined()
        // The recorder's final chunk arrives at stop.
        chunks.push(chunk('dddd'))
        sent.push(await bytes(chunks.takePending()))

        expect(sent).toEqual(['aabbb', 'c', 'dddd'])
        expect(sent.join('')).toBe(await bytes(chunks.toBlob('audio/webm')))
        expect(chunks.size).toBe(10)
    })

    it('ignores empty chunks', () => {
        const chunks = new CompressedChunks()
        chunks.push(chunk(''))
        expect(chunks.takePending()).toBeUndefined()
        expect(chunks.toBlob('audio/webm')).toBeUndefined()
        expect(chunks.size).toBe(0)
    })

    it('puts a previous recorder’s chunks first without resending them', async () => {
        const chunks = new CompressedChunks()
        chunks.push(chunk('new'))
        chunks.prepend([chunk('old')])

        expect(await bytes(chunks.toBlob('audio/webm'))).toBe('oldnew')
        expect(chunks.size).toBe(6)
        expect(await bytes(chunks.takePending())).toBe('new')
    })

    it('starts empty after clear', () => {
        const chunks = new CompressedChunks()
        chunks.push(chunk('aa'))
        chunks.clear()
        expect(chunks.takePending()).toBeUndefined()
        expect(chunks.toBlob('audio/webm')).toBeUndefined()
        expect(chunks.size).toBe(0)
    })
})
