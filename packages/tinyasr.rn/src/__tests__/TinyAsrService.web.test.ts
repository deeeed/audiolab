import { configureTinyAsrWeb } from '../web/config';
import { TinyAsrService } from '../services/TinyAsrService.web';

interface Call {
  id: number;
  method: string;
  params: Record<string, unknown>;
}

const workers: FakeWorker[] = [];

class FakeWorker {
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror: ((event: { message: string }) => void) | null = null;
  readonly terminate = jest.fn();
  readonly calls: Call[] = [];

  constructor() {
    workers.push(this);
  }

  postMessage(call: Call): void {
    this.calls.push(call);
    if (call.method === 'loadModel') {
      this.reply(call, {
        modelId: 'm',
        languages: ['en'],
        chunkMs: 320,
        threads: 1,
        unpackMs: 0,
        loadMs: 1,
      });
    }
  }

  reply(call: Call, result: unknown): void {
    queueMicrotask(() => this.onmessage?.({ data: { id: call.id, result } }));
  }

  last(): Call {
    return this.calls[this.calls.length - 1]!;
  }
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const loadModel = (service: TinyAsrService) =>
  service.loadModel({ model: '/m.tzf.gz', vad: new Uint8Array([1]) });

beforeAll(() => {
  Object.assign(globalThis, {
    Worker: FakeWorker,
    location: { href: 'https://app.test/page/' },
  });
  URL.createObjectURL = () => 'blob:test';
  URL.revokeObjectURL = () => undefined;
});
beforeEach(() => {
  workers.length = 0;
  configureTinyAsrWeb({ wasmBasePath: undefined, wasmBinary: undefined });
});

test('gives the worker absolute URLs, from jsDelivr by default', async () => {
  await loadModel(new TinyAsrService());
  expect(workers[0]!.last().params).toMatchObject({
    model: 'https://app.test/m.tzf.gz',
    vad: new Uint8Array([1]),
    wasm: {
      relaxedUrl: expect.stringMatching(
        /^https:\/\/cdn\.jsdelivr\.net\/npm\/@siteed\/tinyasr\.rn@\d.*\/prebuilt\/web\/tinyasr-relaxed\.wasm$/
      ),
    },
  });
  configureTinyAsrWeb({ wasmBasePath: 'wasm' });
  await loadModel(new TinyAsrService());
  expect(workers[1]!.last().params).toMatchObject({
    wasm: { url: 'https://app.test/page/wasm/tinyasr.wasm' },
  });
});

test('starts no worker until it is needed, and one per service', async () => {
  const service = new TinyAsrService();
  expect(workers).toHaveLength(0);
  await loadModel(service);
  await loadModel(service);
  expect(workers).toHaveLength(1);
});

test('sends progress to its own transcription and keeps error codes', async () => {
  const model = await loadModel(new TinyAsrService());
  const worker = workers[0]!;
  const onProgress = jest.fn();
  const running = model.transcribeSamples([0, 0], {
    language: 'en',
    onProgress,
  });
  await settle();
  const call = worker.last();
  for (const jobId of ['other', call.params.jobId]) {
    worker.onmessage?.({
      data: { progress: { jobId, positionMs: 1, durationMs: 2, words: [] } },
    });
  }
  expect(onProgress).toHaveBeenCalledTimes(1);
  worker.onmessage?.({
    data: { id: call.id, error: { code: 'INVALID_LANGUAGE', message: 'no' } },
  });
  await expect(running).rejects.toMatchObject({
    name: 'TinyAsrError',
    code: 'INVALID_LANGUAGE',
  });
});

test('rejects what waits when the worker fails, then starts a new one', async () => {
  const service = new TinyAsrService();
  const model = await loadModel(service);
  const running = model.transcribeSamples([0], { language: 'en' });
  await settle();
  workers[0]!.onerror?.({ message: 'boom' });
  await expect(running).rejects.toMatchObject({ code: 'UNAVAILABLE' });
  expect(workers[0]!.terminate).toHaveBeenCalled();
  await loadModel(service);
  expect(workers).toHaveLength(2);
});
