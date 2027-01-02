import { useCallback, useEffect, useRef, useState } from 'react'

import {
    AudioStudioModule,
    useSharedAudioRecorder,
    type AudioDataEvent,
    type RecordingConfig,
} from '@siteed/audio-studio'
import TinyAsr, { selectTinyAsrModelPack, type TinyAsrModel, type TinyAsrSession } from '@siteed/tinyasr.rn'
import { Asset } from 'expo-asset'

import { loadTinyAsrModel } from '../sttBenchmark/engines'
import { downloadModel } from '../sttBenchmark/files'
import { SAMPLE_RATE } from '../sttBenchmark/liveClock'
import { stepDetail } from '../sttBenchmark/progress'
import { ENGINES, type SttEngineInfo, type SttModelFile } from '../sttBenchmark/suite'
import { decodeMonoPcm16Wav } from '../utils/wav'
import { readFileAsArrayBuffer } from '../utils/fileUtils'

const FEED_SAMPLES = SAMPLE_RATE / 10

/** The recommended English model for the installed engine. The benchmark keeps the one of its published results. */
function tinyAsrEngine(engineVersion: number): { engine: SttEngineInfo; language: string } {
    const benchmark = ENGINES.find((candidate) => candidate.family === 'TinyASR')
    if (!benchmark) throw new Error('engines.json has no TinyASR entry')
    const selection = selectTinyAsrModelPack('en', { engineVersion })
    // An update over the air can reach an app whose engine is too old for the new model.
    if (selection?.pack.id !== 'en') return { engine: benchmark, language: 'en' }
    const { pack, language } = selection
    const recognizer: SttModelFile = {
        name: pack.fileName.replace(/\.gz$/, ''),
        url: pack.url,
        bytes: pack.unpackedBytes,
        sha256: '23bdcaa1fa8d67162e9445edf5940ab615dd761c69729337292efb5453e732bb',
        md5: '3f987834a6d9e270903a74d864bfc0fd',
        packed_bytes: pack.packedBytes,
        packed_sha256: pack.sha256,
        packed_md5: '10d44c780e39333875890e0bc3dbe267',
    }
    const [, vad] = benchmark.model.files
    return { engine: { ...benchmark, model: { ...benchmark.model, name: pack.id, files: [recognizer, vad] } }, language }
}

const RECORDING_CONFIG: RecordingConfig = {
    interval: 100,
    sampleRate: SAMPLE_RATE,
    channels: 1,
    keepAwake: true,
    showNotification: false,
    encoding: 'pcm_32bit',
    streamFormat: 'float32',
    output: { primary: { enabled: false }, compressed: { enabled: false } },
}

export interface TinyAsrDemoResult {
    source: 'file' | 'microphone' | 'live file'
    text: string
    audioMs: number
    /** Audio seconds per second of compute. */
    speed: number
}

type Phase = 'idle' | 'loading' | 'ready' | 'transcribing' | 'starting' | 'listening' | 'stopping'

function message(error: unknown): string {
    return error instanceof Error ? error.message : String(error)
}

export function useTinyAsrDemo() {
    const { startRecording, stopRecording } = useSharedAudioRecorder()
    const modelRef = useRef<TinyAsrModel | null>(null)
    const languageRef = useRef('en')
    const sessionRef = useRef<TinyAsrSession | null>(null)
    const feedingRef = useRef<Promise<void>>(Promise.resolve())
    const heardMsRef = useRef(0)
    const computeMsRef = useRef(0)
    const mountedRef = useRef(true)
    const recordingRef = useRef(false)
    const stopRequestedRef = useRef(false)
    const [phase, setPhase] = useState<Phase>('idle')
    const [status, setStatus] = useState<string | null>(null)
    const [error, setError] = useState<string | null>(null)
    const [loadMs, setLoadMs] = useState<number | null>(null)
    const [transcript, setTranscript] = useState('')
    const [result, setResult] = useState<TinyAsrDemoResult | null>(null)

    useEffect(() => {
        mountedRef.current = true
        return () => {
            mountedRef.current = false
            if (recordingRef.current) void stopRecording().catch(() => null)
            recordingRef.current = false
            const session = sessionRef.current
            const model = modelRef.current
            sessionRef.current = null
            modelRef.current = null
            void (async () => {
                await feedingRef.current.catch(() => undefined)
                await session?.release().catch(() => undefined)
                await model?.unload().catch(() => undefined)
            })()
        }
    }, [stopRecording])

    const load = useCallback(async () => {
        if (modelRef.current) return
        setPhase('loading')
        setError(null)
        try {
            const { engineVersion } = await TinyAsr.getEngineInfo()
            const { engine, language } = tinyAsrEngine(engineVersion)
            setStatus('Downloading the model')
            const modelBytes = await downloadModel(engine, (done, total) => setStatus(`Downloading the model, ${stepDetail('download', { done, total })}`))
            setStatus('Loading the model')
            const loaded = await loadTinyAsrModel(engine, modelBytes)
            if (!mountedRef.current) {
                await loaded.model.unload()
                return
            }
            modelRef.current = loaded.model
            languageRef.current = language
            setLoadMs(loaded.loadMs)
            setPhase('ready')
        } catch (loadError) {
            setError(message(loadError))
            setPhase('idle')
        } finally {
            setStatus(null)
        }
    }, [])

    const openSession = useCallback(async (model: TinyAsrModel): Promise<TinyAsrSession> => {
        const session = await model.createSession(languageRef.current)
        session.addListener(() => setTranscript(session.getTranscript().text))
        sessionRef.current = session
        feedingRef.current = Promise.resolve()
        heardMsRef.current = 0
        computeMsRef.current = 0
        setTranscript('')
        setResult(null)
        return session
    }, [])

    const feed = useCallback((session: TinyAsrSession, samples: Float32Array): Promise<void> => {
        const previous = feedingRef.current
        const next = (async () => {
            await previous
            const startedAt = performance.now()
            await session.feedPcm(samples)
            computeMsRef.current += performance.now() - startedAt
            heardMsRef.current += (samples.length / SAMPLE_RATE) * 1000
        })()
        feedingRef.current = next
        return next
    }, [])

    const closeSession = useCallback(async (session: TinyAsrSession, source: TinyAsrDemoResult['source']) => {
        await feedingRef.current
        const startedAt = performance.now()
        const final = await session.finish()
        computeMsRef.current += performance.now() - startedAt
        sessionRef.current = null
        setTranscript(final.text)
        setResult({
            source,
            text: final.text,
            audioMs: heardMsRef.current,
            speed: heardMsRef.current / Math.max(1, computeMsRef.current),
        })
    }, [])

    const dropSession = useCallback(async () => {
        const session = sessionRef.current
        sessionRef.current = null
        await session?.release().catch(() => undefined)
    }, [])

    const transcribeSample = useCallback(
        async (live: boolean) => {
            const model = modelRef.current
            if (!model) return
            setPhase('transcribing')
            setError(null)
            setResult(null)
            try {
                // eslint-disable-next-line @typescript-eslint/no-require-imports
                const asset = Asset.fromModule(require('../../public/audio_samples/jfk.wav'))
                await asset.downloadAsync()
                const wav = decodeMonoPcm16Wav(await readFileAsArrayBuffer(asset.localUri ?? asset.uri))
                const samples = Float32Array.from(wav.samples)
                if (live) {
                    const session = await openSession(model)
                    for (let start = 0; start < samples.length; start += FEED_SAMPLES) {
                        await feed(session, samples.slice(start, start + FEED_SAMPLES))
                    }
                    await closeSession(session, 'live file')
                } else {
                    const startedAt = performance.now()
                    const output = await model.transcribeSamples(samples, { language: languageRef.current })
                    const elapsed = performance.now() - startedAt
                    setTranscript(output.text)
                    setResult({ source: 'file', text: output.text, audioMs: output.audioMs, speed: output.audioMs / elapsed })
                }
            } catch (runError) {
                setError(message(runError))
                await dropSession()
            } finally {
                setPhase('ready')
            }
        },
        [closeSession, dropSession, feed, openSession],
    )

    const stopListening = useCallback(async () => {
        setPhase('stopping')
        const session = sessionRef.current
        if (!session || !recordingRef.current) {
            stopRequestedRef.current = true // startListening stops as soon as the microphone is on
            return
        }
        try {
            recordingRef.current = false
            await stopRecording()
            await closeSession(session, 'microphone')
        } catch (stopError) {
            setError(message(stopError))
            await dropSession()
        } finally {
            setPhase('ready')
        }
    }, [closeSession, dropSession, stopRecording])

    const failListening = useCallback(
        async (session: TinyAsrSession, reason: unknown) => {
            if (sessionRef.current !== session) return
            setError(message(reason))
            await dropSession()
            // A start or stop under way ends the recording itself.
            if (!recordingRef.current) return
            recordingRef.current = false
            await stopRecording().catch(() => undefined)
            setPhase('ready')
        },
        [dropSession, stopRecording],
    )

    const startListening = useCallback(async () => {
        const model = modelRef.current
        if (!model) return
        stopRequestedRef.current = false
        setPhase('starting')
        setError(null)
        try {
            const permission = await AudioStudioModule.requestPermissionsAsync()
            if (permission.status !== 'granted') throw new Error('Microphone permission was not granted')
            if (stopRequestedRef.current) {
                setPhase('ready')
                return
            }
            const session = await openSession(model)
            await startRecording({
                ...RECORDING_CONFIG,
                onAudioStream: async (event: AudioDataEvent) => {
                    const { data } = event
                    if (!(data instanceof Float32Array) || sessionRef.current !== session) return
                    await feed(session, data).catch((feedError: unknown) => failListening(session, feedError))
                },
            })
            recordingRef.current = true
            if (!mountedRef.current || sessionRef.current !== session) {
                recordingRef.current = false
                await stopRecording()
                setPhase('ready')
            } else if (stopRequestedRef.current) {
                await stopListening()
            } else {
                setPhase('listening')
            }
        } catch (startError) {
            setError(message(startError))
            await dropSession()
            setPhase('ready')
        }
    }, [dropSession, failListening, feed, openSession, startRecording, stopListening, stopRecording])

    return { error, load, loadMs, phase, result, startListening, status, stopListening, transcribeSample, transcript }
}
