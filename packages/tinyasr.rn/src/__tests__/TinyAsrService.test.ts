import type { Spec } from '../NativeTinyAsr';

type ProgressListener = (event: Record<string, unknown>) => void;

const mockListeners = new Set<ProgressListener>();
const mockNative: { [Key in keyof Spec]?: jest.Mock } = {};

jest.mock('react-native', () => ({
  TurboModuleRegistry: { get: () => mockNative },
  NativeEventEmitter: class {
    addListener(_name: string, listener: ProgressListener) {
      mockListeners.add(listener);
      return { remove: () => mockListeners.delete(listener) };
    }
  },
}));

import { TinyAsrService } from '../services/TinyAsrService';

const json = (value: unknown) => Promise.resolve(JSON.stringify(value));
const word = (text: string, start: number) => ({ text, start, end: start + 1 });
const service = new TinyAsrService();

async function loadModel() {
  return service.loadModel({ model: 'file:///a%20b/m.tzf.gz', vad: '/v.onnx' });
}

beforeEach(() => {
  mockListeners.clear();
  Object.assign(mockNative, {
    loadModel: jest.fn(() =>
      json({
        modelId: 'model-1',
        languages: ['en'],
        chunkMs: 320,
        threads: 4,
        unpackMs: 0,
        loadMs: 50,
      })
    ),
    unloadModel: jest.fn(async () => true),
    createSession: jest.fn(() => json({ sessionId: 's-1', language: 'en' })),
    feedSession: jest.fn(() => json({ events: [], processingMs: 1 })),
    finishSession: jest.fn(() => json({ events: [], processingMs: 1 })),
    releaseSession: jest.fn(async () => true),
    transcribeFile: jest.fn(),
    transcribeSamples: jest.fn(),
    cancelTranscription: jest.fn(async () => true),
    loadLanguageDetector: jest.fn(() =>
      json({ detectorId: 'd-1', languages: ['en', 'fr'], loadMs: 5 })
    ),
    detectLanguage: jest.fn(() =>
      json({ language: 'fr', probability: 0.9, speechMs: 10, processingMs: 1 })
    ),
  });
});

test('loads a model from file URIs and paths', async () => {
  const model = await loadModel();
  expect(mockNative.loadModel).toHaveBeenCalledWith(
    '/a b/m.tzf.gz',
    '/v.onnx',
    '',
    0
  );
  expect(model).toMatchObject({ id: 'model-1', languages: ['en'] });
  await service.unloadModel(model);
  expect(mockNative.unloadModel).toHaveBeenCalledWith('model-1');
});

test.each([
  ['file:/data/x.wav', '/data/x.wav'],
  ['file://localhost/data/x.wav', '/data/x.wav'],
  ['file:///data/My%20Caf%C3%A9.wav', '/data/My Café.wav'],
  ['file:///data/100%.wav', '/data/100%.wav'],
  ['/data/100%25.wav', '/data/100%25.wav'],
])('transcribes the file %s', async (uri, path) => {
  const model = await loadModel();
  mockNative.transcribeFile!.mockReturnValueOnce(
    json({ language: 'en', pieces: [], audioMs: 0, processingMs: 0 })
  );
  await model.transcribeFile(uri, { language: 'en' });
  expect(mockNative.transcribeFile!.mock.calls[0]).toContain(path);
});

test('explains that native platforms need local files', async () => {
  await expect(
    service.loadModel({ model: 'https://x/m.tzf', vad: '/v' })
  ).rejects.toMatchObject({ code: 'INVALID_ARGUMENT' });
  await expect(
    service.loadModel({ model: new Uint8Array(1), vad: '/v' })
  ).rejects.toMatchObject({ code: 'INVALID_ARGUMENT' });
});

test('keeps the live transcript of a session', async () => {
  const session = await (await loadModel()).createSession('en');
  const heard: string[] = [];
  session.addListener((event) => heard.push(event.type));

  mockNative.feedSession!.mockReturnValueOnce(
    json({
      events: [{ type: 'partial', open: [], tail: [word('Hel', 0)] }],
      processingMs: 2,
    })
  );
  await session.feedPcm(new Int16Array(8000));
  expect(session.getTranscript().text).toBe('Hel');

  mockNative.feedSession!.mockReturnValueOnce(
    json({
      events: [
        { type: 'eou', at: 1, p: 0.9 },
        { type: 'commit', words: [word('Hello.', 0)] },
        { type: 'partial', open: [], tail: [word('How', 2)] },
      ],
      processingMs: 2,
    })
  );
  const events = await session.feedPcm(new Float32Array(8000));
  expect(events.map((event) => event.type)).toEqual([
    'pause',
    'commit',
    'partial',
  ]);
  expect(session.getTranscript()).toMatchObject({
    text: 'Hello. How',
    committed: [{ text: 'Hello.' }],
  });

  mockNative.finishSession!.mockReturnValueOnce(
    json({
      events: [
        { type: 'commit', words: [word('How?', 2)] },
        {
          type: 'replace',
          words: [
            word('Hello.', 0),
            { ...word('\n', 1), join: true },
            word('How?', 2),
          ],
        },
      ],
      processingMs: 6,
    })
  );
  await expect(session.finish()).resolves.toMatchObject({
    text: 'Hello.\nHow?',
    paragraphs: [{ text: 'Hello.' }, { text: 'How?' }],
    audioMs: 1000,
    processingMs: 10,
    realTimeFactor: 0.01,
  });
  expect(mockNative.releaseSession).toHaveBeenCalledWith('s-1');
  expect(heard).toEqual([
    'partial',
    'pause',
    'commit',
    'partial',
    'commit',
    'replace',
  ]);
});

test('reports progress of its own job only', async () => {
  const model = await loadModel();
  mockNative.transcribeFile!.mockImplementationOnce(async (_model, jobId) => {
    for (const id of ['other-job', jobId]) {
      for (const listener of mockListeners) {
        listener({
          jobId: id,
          positionMs: 500,
          durationMs: 1000,
          words: JSON.stringify([word('Hi', 0)]),
        });
      }
    }
    return JSON.stringify({
      language: 'en',
      pieces: [[word('Hi', 0)], [word('there.', 1)]],
      audioMs: 1000,
      processingMs: 100,
    });
  });
  const onProgress = jest.fn();
  await expect(
    model.transcribeFile('/a.wav', { language: 'en', onProgress })
  ).resolves.toMatchObject({ text: 'Hi there.', realTimeFactor: 0.1 });
  expect(onProgress).toHaveBeenCalledTimes(1);
  expect(onProgress.mock.calls[0][0]).toMatchObject({ progress: 0.5 });
  expect(mockListeners.size).toBe(0);
});

test('cancels through an AbortSignal and keeps the native error code', async () => {
  const model = await loadModel();
  const controller = new AbortController();
  let rejectNative: (error: unknown) => void = () => undefined;
  mockNative.transcribeSamples!.mockImplementationOnce(
    () => new Promise((_resolve, reject) => (rejectNative = reject))
  );
  mockNative.cancelTranscription!.mockImplementationOnce(async () => {
    rejectNative(Object.assign(new Error('cancelled'), { code: 'CANCELLED' }));
    return true;
  });
  const running = model.transcribeSamples(new Float32Array(16000), {
    language: 'en',
    signal: controller.signal,
  });
  await Promise.resolve();
  controller.abort();
  await expect(running).rejects.toMatchObject({
    name: 'TinyAsrError',
    code: 'CANCELLED',
  });

  await expect(
    model.transcribeSamples([0], { language: 'en', signal: controller.signal })
  ).rejects.toMatchObject({ code: 'CANCELLED' });
  expect(mockNative.transcribeSamples).toHaveBeenCalledTimes(1);
});

test('passes candidates to language detection', async () => {
  const detector = await service.loadLanguageDetector({
    model: '/lid.bin',
    vad: '/v.onnx',
  });
  await expect(detector.detect([0], ['en', 'fr'])).resolves.toMatchObject({
    language: 'fr',
  });
  expect(mockNative.detectLanguage!.mock.calls[0]).toEqual([
    'd-1',
    'AAAAAA==',
    'pcm_f32le',
    'en,fr',
  ]);
});

test('rejects a bad beam width before it reaches the engine', async () => {
  const model = await loadModel();
  await expect(model.createSession('en', { beam: 0 })).rejects.toMatchObject({
    code: 'INVALID_ARGUMENT',
  });
});

test('frees a session when a listener throws while it finishes', async () => {
  const session = await (await loadModel()).createSession('en');
  session.addListener(() => {
    throw new Error('listener');
  });
  mockNative.finishSession!.mockReturnValueOnce(
    json({
      events: [{ type: 'commit', words: [word('Hi.', 0)] }],
      processingMs: 1,
    })
  );
  await expect(session.finish()).rejects.toThrow('listener');
  expect(mockNative.releaseSession).toHaveBeenCalledWith('s-1');
});

test('gives every transcription its own job, also across services', async () => {
  mockNative.transcribeSamples!.mockImplementation(() =>
    json({ language: 'en', pieces: [], audioMs: 0, processingMs: 0 })
  );
  for (const each of [new TinyAsrService(), new TinyAsrService()]) {
    const model = await each.loadModel({ model: '/m', vad: '/v' });
    await model.transcribeSamples([0], { language: 'en' });
  }
  const [first, second] = mockNative.transcribeSamples!.mock.calls;
  expect(first![1]).not.toBe(second![1]);
});
