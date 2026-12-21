/** Cache API store holding the downloaded model files. */
export const MODEL_CACHE_NAME = 'moonshine-web-models';

/** An ONNX model that returns its input, to check that the runtime works. */
const PROBE_MODEL =
  'CAg6NwoQCgF4EgF5IghJZGVudGl0eRIBZ1oPCgF4EgoKCAgBEgQKAggBYg8KAXkSCgoICAESBAoCCAFCAhAN';

/**
 * Source of the worker that runs onnxruntime-web. It is a string so that the
 * package works with any bundler. It knows nothing about Moonshine: it loads
 * sessions, runs them one at a time, and keeps output tensors until told to
 * drop them.
 */
export const ORT_WORKER_SOURCE = `
const sessions = new Map();
const tensors = new Map();
let nextId = 1;
let queue = Promise.resolve();

async function fetchModel(url) {
  let cache = null;
  if (self.caches && /^https?:/.test(url)) {
    try {
      cache = await caches.open('${MODEL_CACHE_NAME}');
      const hit = await cache.match(url);
      if (hit) return new Uint8Array(await hit.arrayBuffer());
    } catch (error) {
      cache = null; // Storage is blocked. Download without it.
    }
  }
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error('Failed to fetch ' + url + ': HTTP ' + response.status);
  }
  const buffer = await response.arrayBuffer();
  if (cache) {
    await cache.put(url, new Response(buffer)).catch((error) => {
      console.warn('[moonshine] Could not cache ' + url + ': ' + error);
    });
  }
  return new Uint8Array(buffer);
}

async function dropFromCache(urls) {
  if (!self.caches) return;
  try {
    const cache = await caches.open('${MODEL_CACHE_NAME}');
    await Promise.all(urls.map((url) => cache.delete(url)));
  } catch (error) {}
}

const operations = {
  start({ wasmBasePath }) {
    importScripts(wasmBasePath + 'ort.wasm.min.js');
    ort.env.wasm.wasmPaths = wasmBasePath;
    // With threads, ONNX Runtime starts more workers and never finishes loading
    // when a Content Security Policy blocks those.
    ort.env.wasm.numThreads = 1;
  },

  // Loads the WASM file, which the first session would do otherwise. A failure
  // there could not be told from a bad model.
  async probe() {
    const model = Uint8Array.from(atob('${PROBE_MODEL}'), (c) => c.charCodeAt(0));
    const session = await ort.InferenceSession.create(model, {
      executionProviders: ['wasm'],
    });
    await session.release();
  },

  async create({ url, externalData }) {
    const urls = [url, ...externalData.map((file) => file.url)];
    const [model, ...external] = await Promise.all(urls.map(fetchModel));
    let session;
    try {
      session = await ort.InferenceSession.create(model, {
        executionProviders: ['wasm'],
        externalData: externalData.map((file, index) => ({
          data: external[index],
          path: file.path,
        })),
      });
    } catch (error) {
      await dropFromCache(urls); // Do not keep a file that is not a model.
      throw error;
    }
    const id = nextId++;
    sessions.set(id, session);
    return { id, inputNames: session.inputNames, outputNames: session.outputNames };
  },

  async run({ session, feeds, read }, transfer) {
    const inputs = {};
    for (const [name, feed] of Object.entries(feeds)) {
      inputs[name] = feed.handle
        ? tensors.get(feed.handle)
        : new ort.Tensor(feed.type, feed.data, feed.dims);
    }
    const results = await sessions.get(session).run(inputs);
    const outputs = {};
    for (const [name, tensor] of Object.entries(results)) {
      if (read.includes(name)) {
        outputs[name] = { dims: tensor.dims, data: tensor.data };
        transfer.push(tensor.data.buffer);
      } else {
        const handle = nextId++;
        tensors.set(handle, tensor);
        outputs[name] = { dims: tensor.dims, handle };
      }
    }
    return outputs;
  },

  read({ handle }) {
    return tensors.get(handle).data;
  },

  drop({ handles }) {
    for (const handle of handles) tensors.delete(handle);
  },

  async release({ session }) {
    const target = sessions.get(session);
    sessions.delete(session);
    await target.release();
  },
};

self.onmessage = ({ data: { id, operation, args } }) => {
  queue = queue.then(async () => {
    const transfer = [];
    try {
      const result = await operations[operation](args, transfer);
      self.postMessage({ id, result }, transfer);
    } catch (error) {
      self.postMessage({ id, error: String((error && error.message) || error) });
    }
  });
};
`;
