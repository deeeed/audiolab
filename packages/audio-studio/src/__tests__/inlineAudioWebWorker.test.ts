import { InlineAudioWebWorker } from '../workers/inlineAudioWebWorker.web'

type Message = { command: string; recordedData?: unknown }

// Runs the worklet source as the browser would, with the AudioWorkletGlobalScope
// pieces it uses: AudioWorkletProcessor, its port, and registerProcessor.
function loadProcessor() {
    const posted: Message[] = []
    class AudioWorkletProcessor {
        port = {
            onmessage: null as ((event: { data: object }) => void) | null,
            postMessage: (message: Message) => posted.push(message),
        }
    }
    let Processor:
        | (new () => {
              port: AudioWorkletProcessor['port']
              process(inputs: Float32Array[][]): boolean
          })
        | undefined
    // The worklet ships as source text; this is how the browser runs it too.
    // eslint-disable-next-line no-new-func
    new Function(
        'AudioWorkletProcessor',
        'registerProcessor',
        InlineAudioWebWorker
    )(
        AudioWorkletProcessor,
        (_name: string, ctor: typeof Processor) => (Processor = ctor)
    )
    if (!Processor) throw new Error('the worklet registered no processor')
    const processor = new Processor()
    const send = (data: object) => processor.port.onmessage?.({ data })
    return { processor, posted, send }
}

describe('inline audio worklet', () => {
    it('sends pcm_16bit audio as floats, then its last samples and stopped at stop', () => {
        const { processor, posted, send } = loadProcessor()
        // What WebRecorder.init sends for the hook's default, pcm_16bit, at 48 kHz.
        send({
            command: 'init',
            recordSampleRate: 48000,
            exportSampleRate: 48000,
            bitDepth: 32,
            exportBitDepth: 16,
            channels: 1,
            interval: 10,
        })
        const block = new Float32Array(128).fill(0.5)
        block[1] = -0.25
        // 4 blocks of 128 = 512 samples pass the 480-sample (10 ms) interval.
        for (let i = 0; i < 4; i++) processor.process([[block]])
        processor.process([[block]])

        const [first] = posted
        expect(first?.command).toBe('newData')
        expect(first?.recordedData).toBeInstanceOf(Float32Array)
        const samples = first?.recordedData as Float32Array
        expect(samples).toHaveLength(512)
        // Floats in [-1, 1], not 16-bit integers the recorder would clip to full scale.
        expect(samples[0]).toBe(0.5)
        expect(samples[1]).toBe(-0.25)

        send({ command: 'stop' })
        expect(posted.map((m) => m.command)).toEqual([
            'newData',
            'newData',
            'stopped',
        ])
        expect((posted[1]?.recordedData as Float32Array).length).toBe(128)
    })

    it('acknowledges a stop with nothing held', () => {
        const { posted, send } = loadProcessor()
        send({ command: 'init', recordSampleRate: 48000, interval: 1000 })
        send({ command: 'stop' })
        expect(posted).toEqual([{ command: 'stopped' }])
    })
})
