import Moonshine, { type MoonshineModelArch, type MoonshineTranscriber } from '@siteed/moonshine.rn'
import { ASR as SherpaASR } from '@siteed/sherpa-onnx.rn'
import TinyAsr, { type TinyAsrModel } from '@siteed/tinyasr.rn'
import { Platform } from 'react-native'
import { initWhisper } from 'whisper.rn/index'

import { toNativePath } from '../utils/fileUtils'
import { stopIfAborted } from './cooldown'
import { localName, modelFolder, takeModelFile, type ModelBytes, type PreparedClip } from './files'
import type { SttEngineInfo } from './suite'

export const SAMPLE_RATE = 16000
export const THREADS = 4
const LIVE_CHUNK = SAMPLE_RATE / 10
const MOONSHINE_ARCH: Record<string, MoonshineModelArch> = {
    'small-streaming-en': 'small-streaming',
    'medium-streaming-en': 'medium-streaming',
    tiny: 'tiny',
    base: 'base',
}

export interface FileResult {
    text: string
    wall_ms: number
}

export interface LiveResult extends FileResult {
    /** Audio heard plus compute time until the first words. */
    first_text_ms: number | null
}

/** Gives the audio at the speed of speech, as a microphone would. Without it, a live test runs as fast as it can. */
export interface LivePace {
    signal: AbortSignal
    onStart: () => void
    /** After each piece of audio. `backlogMs` is how long ago the end of that piece was spoken. An engine
     *  can be done with the audio and still hold its words back, so this says nothing about when words appear. */
    onPiece: (text: string, heardMs: number, backlogMs: number) => void
}

export interface LoadedEngine {
    /** Time to load, without downloading or unpacking files. */
    loadMs: number
    threads: number | null
    file(clip: PreparedClip): Promise<FileResult>
    live?(clip: PreparedClip, pace?: LivePace): Promise<LiveResult>
    release(): Promise<void>
}

class LiveClock {
    private readonly startedAt = performance.now()
    private firstTextMs: number | null = null
    private heardMs = 0

    constructor(private readonly pace?: LivePace) {
        pace?.onStart()
    }

    async feed(samples: Float32Array, send: (chunk: Float32Array) => Promise<string>): Promise<void> {
        for (let start = 0; start < samples.length; start += LIVE_CHUNK) {
            const chunk = samples.slice(start, start + LIVE_CHUNK)
            this.heardMs += (chunk.length / SAMPLE_RATE) * 1000
            if (this.pace) {
                const early = this.heardMs - (performance.now() - this.startedAt)
                if (early > 0) await new Promise((resolve) => setTimeout(resolve, early))
                stopIfAborted(this.pace.signal)
            }
            const text = await send(chunk)
            this.saw(text)
            this.pace?.onPiece(text, this.heardMs, performance.now() - this.startedAt - this.heardMs)
        }
    }

    saw(text: string): void {
        if (this.firstTextMs === null && text.trim()) {
            const elapsedMs = performance.now() - this.startedAt
            this.firstTextMs = this.pace ? elapsedMs : this.heardMs + elapsedMs
        }
    }

    result(text: string): LiveResult {
        this.saw(text)
        return { text: text.trim(), wall_ms: performance.now() - this.startedAt, first_text_ms: this.firstTextMs }
    }
}

async function timed(run: () => Promise<string>): Promise<FileResult> {
    const startedAt = performance.now()
    const text = await run()
    return { text: text.trim(), wall_ms: performance.now() - startedAt }
}

export async function loadTinyAsrModel(engine: SttEngineInfo, modelBytes: ModelBytes): Promise<{ model: TinyAsrModel; loadMs: number }> {
    const [recognizer, vad] = engine.model.files
    const config =
        Platform.OS === 'web'
            ? { model: takeModelFile(modelBytes, recognizer), vad: takeModelFile(modelBytes, vad) }
            : {
                  model: modelFolder(engine) + localName(recognizer),
                  vad: modelFolder(engine) + localName(vad),
                  threads: THREADS,
              }
    const startedAt = performance.now()
    const model = await TinyAsr.loadModel(config)
    return { model, loadMs: performance.now() - startedAt - model.unpackMs }
}

async function loadTinyAsr(engine: SttEngineInfo, modelBytes: ModelBytes): Promise<LoadedEngine> {
    const { model, loadMs } = await loadTinyAsrModel(engine, modelBytes)
    return {
        loadMs,
        threads: model.threads,
        file: ({ path, samples }) =>
            timed(async () => {
                const options = { language: 'en' }
                const result = path
                    ? await model.transcribeFile(path, options)
                    : await model.transcribeSamples(samples, options)
                return result.text
            }),
        live: async ({ samples }, pace) => {
            const clock = new LiveClock(pace)
            const session = await model.createSession('en')
            try {
                await clock.feed(samples, async (chunk) => {
                    await session.feedPcm(chunk)
                    return session.getTranscript().text
                })
                return clock.result((await session.finish()).text)
            } catch (error) {
                await session.release().catch(() => undefined)
                throw error
            }
        },
        release: () => model.unload(),
    }
}

async function loadMoonshine(engine: SttEngineInfo, modelBytes: ModelBytes): Promise<LoadedEngine> {
    const isWeb = Platform.OS === 'web'
    const blobUrls: string[] = []
    if (isWeb) {
        // Loading from these runs the checked bytes, and keeps the download out of the load time.
        for (const file of engine.model.files) {
            blobUrls.push(URL.createObjectURL(new Blob([takeModelFile(modelBytes, file)])))
        }
    }
    const [webEncoderUrl, webDecoderUrl] = blobUrls
    const create = async (): Promise<MoonshineTranscriber> =>
        Moonshine.createTranscriberFromFiles({
            modelArch: MOONSHINE_ARCH[engine.model.directory],
            modelPath: isWeb ? engine.model.directory : toNativePath(modelFolder(engine)).replace(/\/$/, ''),
            ...(isWeb ? { webEncoderUrl, webDecoderUrl } : {}),
            // With a threshold of 0 everything counts as speech, so the clip stays in one piece.
            ...(engine.options
                ? {
                      options: {
                          vadThreshold: engine.options.vad_threshold,
                          vadMaxSegmentDurationMs: engine.options.vad_max_segment_s * 1000,
                      },
                  }
                : {}),
        })
    const startedAt = performance.now()
    let transcriber = await create()
    const loadMs = performance.now() - startedAt
    let used = false
    // Moonshine 0.1.6 leaks words of the last clip into the next one, most often "Yeah", so on phones
    // every clip gets its own transcriber. The web runtime is another engine without that state.
    const fresh = async () => {
        if (used && !isWeb) {
            await transcriber.release()
            transcriber = await create()
        }
        used = true
    }
    return {
        loadMs,
        threads: null,
        file: async ({ samples }) => {
            await fresh()
            return timed(async () => {
                const result = await transcriber.transcribe({ input: samples, sampleRate: SAMPLE_RATE, progress: false })
                return result.text
            })
        },
        live: engine.streaming
            ? async ({ samples }, pace) => {
                  await fresh()
                  const lines = new Map<string, string>()
                  let failure: string | undefined
                  const stop = transcriber.addListener((event) => {
                      if (event.error) failure = event.error
                      if (event.line) lines.set(event.line.lineId, event.line.text.trim())
                  })
                  const text = () => [...lines.values()].filter(Boolean).join(' ')
                  try {
                      await transcriber.start()
                      const clock = new LiveClock(pace)
                      await clock.feed(samples, async (chunk) => {
                          await transcriber.addAudio(Array.from(chunk), SAMPLE_RATE)
                          return text()
                      })
                      await transcriber.stop()
                      const measured = clock.result(text())
                      // The last events cross the bridge after stop() resolves. Waiting is not engine time.
                      await new Promise((resolve) => setTimeout(resolve, 250))
                      if (failure) throw new Error(failure)
                      return { ...measured, text: text() }
                  } finally {
                      stop()
                  }
              }
            : undefined,
        release: async () => {
            await transcriber.release()
            blobUrls.forEach((url) => URL.revokeObjectURL(url))
        },
    }
}

async function loadWhisper(engine: SttEngineInfo): Promise<LoadedEngine> {
    const startedAt = performance.now()
    // CPU only, like the other engines.
    const context = await initWhisper({
        filePath: modelFolder(engine) + engine.model.files[0].name,
        useGpu: false,
        useCoreMLIos: false,
    })
    return {
        loadMs: performance.now() - startedAt,
        threads: THREADS,
        file: ({ path }) =>
            timed(async () => {
                if (!path) throw new Error('Whisper needs a file')
                return (await context.transcribe(path, { language: 'en', maxThreads: THREADS }).promise).result
            }),
        release: () => context.release(),
    }
}

async function loadSherpa(engine: SttEngineInfo): Promise<LoadedEngine> {
    const [encoder, decoder, joiner, tokens] = engine.model.files.map((file) => file.name)
    const startedAt = performance.now()
    const loaded = await SherpaASR.initialize({
        modelDir: toNativePath(modelFolder(engine)).replace(/\/$/, ''),
        modelType: 'zipformer2',
        streaming: true,
        numThreads: THREADS,
        decodingMethod: 'greedy_search',
        provider: 'cpu',
        modelFiles: { encoder, decoder, joiner, tokens },
    })
    if (!loaded.success) throw new Error(loaded.error ?? 'Sherpa did not load the model')
    const loadMs = performance.now() - startedAt

    const send = async (samples: Float32Array): Promise<string> => {
        const accepted = await SherpaASR.acceptWaveform(SAMPLE_RATE, Array.from(samples))
        if (!accepted.success) throw new Error('Sherpa refused the audio')
        return (await SherpaASR.getResult()).text
    }
    const finish = async (): Promise<string> => {
        // The model looks ahead, so the last words need silence after them.
        await send(new Float32Array(Math.round(0.66 * SAMPLE_RATE)))
        const finished = await SherpaASR.finishInput()
        if (!finished.success) throw new Error(finished.error ?? 'Sherpa did not finish')
        return (await SherpaASR.getResult()).text
    }
    const open = async () => {
        const stream = await SherpaASR.createOnlineStream()
        if (!stream.success) throw new Error('Sherpa did not open a stream')
    }
    return {
        loadMs,
        threads: THREADS,
        file: async ({ samples }) => {
            await open()
            return timed(async () => {
                await send(samples)
                return finish()
            })
        },
        live: async ({ samples }, pace) => {
            await open()
            const clock = new LiveClock(pace)
            await clock.feed(samples, send)
            return clock.result(await finish())
        },
        release: async () => {
            await SherpaASR.release()
        },
    }
}

/** Sherpa-ONNX models that take a whole clip at once. */
async function loadSherpaOffline(engine: SttEngineInfo, modelBytes: ModelBytes): Promise<LoadedEngine> {
    const isWeb = Platform.OS === 'web'
    const blobUrls: string[] = []
    const modelFiles: Record<string, string> = {}
    for (const file of engine.model.files) {
        const role = file.name.split('.')[0]
        modelFiles[role] = file.name
        if (isWeb) {
            // Loading from these runs the checked bytes, and keeps the download out of the load time.
            const url = URL.createObjectURL(new Blob([takeModelFile(modelBytes, file)]))
            blobUrls.push(url)
            modelFiles[role] = url.slice(url.lastIndexOf('/') + 1)
        }
    }
    const startedAt = performance.now()
    const loaded = await SherpaASR.initialize({
        modelDir: isWeb ? '/stt-benchmark' : toNativePath(modelFolder(engine)).replace(/\/$/, ''),
        ...(isWeb ? { modelBaseUrl: `blob:${window.location.origin}` } : {}),
        // sherpa-onnx.rn 3.1.2 passes `nemo_transducer` a single CTC file on phones. With `zipformer2` it passes all
        // three, and the engine reads from the model that it is a NeMo one.
        modelType: engine.model.type === 'nemo_ctc' ? 'nemo_ctc' : 'zipformer2',
        streaming: false,
        numThreads: THREADS,
        decodingMethod: 'greedy_search',
        provider: 'cpu',
        modelFiles,
    })
    if (!loaded.success) throw new Error(loaded.error ?? 'Sherpa did not load the model')
    const loadMs = performance.now() - startedAt
    blobUrls.forEach((url) => URL.revokeObjectURL(url))
    return {
        loadMs,
        threads: isWeb ? 1 : THREADS,
        file: ({ path, samples }) =>
            timed(async () => {
                const result = path
                    ? await SherpaASR.recognizeFromFile(path)
                    : await SherpaASR.recognizeFromSamples(SAMPLE_RATE, Array.from(samples))
                if (!result.success) throw new Error(result.error ?? 'Sherpa did not transcribe the clip')
                return result.text ?? ''
            }),
        release: async () => {
            await SherpaASR.release()
        },
    }
}

export function loadEngine(engine: SttEngineInfo, modelBytes: ModelBytes): Promise<LoadedEngine> {
    switch (engine.family) {
        case 'TinyASR':
            return loadTinyAsr(engine, modelBytes)
        case 'Moonshine':
            return loadMoonshine(engine, modelBytes)
        case 'Whisper':
            return loadWhisper(engine)
        case 'Sherpa-ONNX':
            return engine.streaming ? loadSherpa(engine) : loadSherpaOffline(engine, modelBytes)
        default:
            throw new Error(`No runner for ${engine.family}`)
    }
}
