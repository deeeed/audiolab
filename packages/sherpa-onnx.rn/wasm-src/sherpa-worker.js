/**
 * sherpa-worker.js
 *
 * Runs the WASM inference of one feature (diarization, denoising, speech
 * recognition) off the main thread. WasmWorkerManager.ts starts one of these
 * per feature from a blob worker that calls
 * importScripts(wasmBasePath + 'sherpa-worker.js'), and stops it by
 * terminating it. Every URL it receives must be absolute.
 *
 * Message protocol:
 *   Main -> Worker:
 *     { type: 'init',    feature, wasmBasePath, config }
 *     { type: 'process', requestId, payload }
 *     { type: 'cancel',  requestId }   (asr-online only)
 *
 *   Worker -> Main:
 *     { type: 'download-progress', info }
 *     { type: 'init-complete', result }
 *     { type: 'init-error',    error, startFailed }
 *     { type: 'progress',      requestId, progress }
 *     { type: 'result',        requestId, result }
 *     { type: 'process-error', requestId, error, fatal }
 */

// Fix IIFE global binding: feature JS files use
//   (function(global){...})(typeof window !== 'undefined' ? window : global)
// In a Worker both `window` and `global` are undefined, so the IIFE
// receives `undefined`.  Aliasing self.window = self makes them use `self`.
self.window = self;

let wasmBasePath = '';
let feature = '';
let instance = null; // the feature's engine, created by init
let threads = 1; // per model
const running = new Set(); // ids of requests that nobody cancelled

// The threaded build has a pool for two models with this many threads each.
const MAX_THREADS = 4;

// ---------------------------------------------------------------------------
// WASM bootstrap (once, on first init)
// ---------------------------------------------------------------------------
async function ensureWasm(basePath) {
  wasmBasePath = basePath;

  // Only diarization uses threads: it is slow, and its result stays the same.
  // Speech recognition is fast already, and threads change its text a little.
  // They need a cross-origin isolated page and the threaded build, which is a
  // separate file that a deployment may leave out.
  var loaded = false;
  if (feature === 'diarization' && self.crossOriginIsolated) {
    try {
      // Once its script has run, the other build can't load in this worker any
      // more, so check the second file first.
      var name = 'sherpa-onnx-wasm-threaded';
      var wasm = await fetch(basePath + name + '.wasm', { method: 'HEAD' });
      if (!wasm.ok || /html/.test(wasm.headers.get('content-type'))) {
        throw new Error(wasm.url + ' is missing');
      }
      await loadRuntime(name);
      loaded = true;
      threads = Math.min(MAX_THREADS, navigator.hardwareConcurrency || 1);
    } catch (err) {
      console.warn(
        '[sherpa-onnx] The threaded build did not load, so one thread is used: ' +
          (err.message || err)
      );
    }
  }
  if (!loaded) await loadRuntime('sherpa-onnx-wasm-combined');

  importScripts(basePath + 'sherpa-onnx-core.js');
  self.SherpaOnnx.onDownloadProgress = function (info) {
    self.postMessage({ type: 'download-progress', info: info });
  };
}

async function loadRuntime(name) {
  var scriptUrl = wasmBasePath + name + '.js';
  // onAbort fires when the .wasm file is missing or does not compile.
  await new Promise(function (resolve, reject) {
    self.Module = {
      // This worker runs from a blob: URL, so Emscripten can't resolve its
      // files by itself.
      locateFile: function () {
        return wasmBasePath + name + '.wasm';
      },
      // The script of the thread workers. A blob also works from a CDN.
      mainScriptUrlOrBlob: new Blob(
        ['importScripts(' + JSON.stringify(scriptUrl) + ');'],
        { type: 'text/javascript' }
      ),
      onRuntimeInitialized: resolve,
      onAbort: function (reason) {
        reject(new Error('WASM runtime failed to load: ' + reason));
      },
    };
    importScripts(scriptUrl);
  });
}

function loadScript(name) {
  importScripts(wasmBasePath + name);
}

// ---------------------------------------------------------------------------
// Emscripten FS helpers
// ---------------------------------------------------------------------------
async function loadFileToFS(url, fsPath, debug) {
  var result = await self.SherpaOnnx.FileSystem.safeLoadFile(url, fsPath, debug);
  if (!result) throw new Error('Failed to load file: ' + url);
  return result.path;
}

// The engine holds its own copy of the models once it exists.
function freeModelFiles(modelDir) {
  self.SherpaOnnx.FileSystem.removePath(modelDir);
}

// ---------------------------------------------------------------------------
// Feature handlers
// ---------------------------------------------------------------------------
var handlers = {
  // ---- Diarization --------------------------------------------------------
  diarization: {
    async init(config) {
      loadScript('sherpa-onnx-speaker.js');
      var loadedModel = await self.SherpaOnnx.SpeakerDiarization.loadModel({
        segmentation: config.segmentationFile,
        embedding: config.embeddingFile,
        modelDir: config.modelDir,
        debug: config.debug,
      });
      instance = self.SherpaOnnx.SpeakerDiarization.createDiarization(
        loadedModel,
        {
          minDurationOn: config.minDurationOn,
          minDurationOff: config.minDurationOff,
          numThreads: threads,
          debug: config.debug,
        }
      );
      freeModelFiles(loadedModel.modelDir);
      return {
        sampleRate: instance.sampleRate,
        hasLengthRule: loadedModel.hasLengthRule,
      };
    },

    process(payload, onProgress) {
      instance.setConfig({ clustering: payload.clustering });
      return { segments: instance.process(payload.samples, onProgress) };
    },
  },

  // ---- Denoising ----------------------------------------------------------
  denoising: {
    async init(config) {
      loadScript('sherpa-onnx-enhancement.js');
      var loadedModel = await self.SherpaOnnx.SpeechEnhancement.loadModel({
        model: config.modelFile,
        modelDir: config.modelDir,
        debug: config.debug,
      });
      instance = self.SherpaOnnx.SpeechEnhancement.createDenoiser(loadedModel, {
        numThreads: config.numThreads,
        debug: config.debug,
      });
      freeModelFiles(loadedModel.modelDir);
      return { sampleRate: instance.sampleRate };
    },

    process(payload) {
      var result = instance.run(payload.samples, payload.sampleRate);
      return { samples: result.samples, sampleRate: result.sampleRate };
    },
  },

  // ---- Offline ASR --------------------------------------------------------
  'asr-offline': {
    async init(config) {
      loadScript('sherpa-onnx-asr.js');

      // Files marked `optional: true` are best-effort — a 404 means the
      // backend variant doesn't ship that sidecar (e.g. some Cohere
      // decoders have no .data sidecar) and init should continue. Match
      // the main-thread loader's behaviour in src/web/features/asr.ts.
      for (var i = 0; i < config.files.length; i++) {
        var f = config.files[i];
        try {
          await loadFileToFS(f.url, f.fsPath, config.debug);
        } catch (err) {
          if (!f.optional) throw err;
          if (config.debug) console.log('[sherpa-worker] optional file missing, continuing: ' + f.url);
        }
      }

      // The main thread computed the config for this model type.
      instance = new self.OfflineRecognizer(config.recognizerConfig, self.Module);
      if (!instance.handle) {
        throw new Error('Failed to create offline recognizer — WASM config error');
      }
      freeModelFiles(config.modelDir);
    },

    process(payload) {
      var stream = instance.createStream();
      try {
        stream.acceptWaveform(payload.sampleRate, payload.samples);
        instance.decode(stream);
        return { text: instance.getResult(stream).text };
      } finally {
        stream.free();
      }
    },
  },

  // ---- Online (streaming) ASR ----------------------------------------------
  'asr-online': {
    stream: null, // the live stream; file recognition uses its own

    async init(config) {
      loadScript('sherpa-onnx-asr.js');
      var loadedModel = await self.SherpaOnnx.ASR.loadModel(config.model);
      instance = self.SherpaOnnx.ASR.createOnlineRecognizer(
        loadedModel,
        config.recognizer
      );
      if (!instance.handle) {
        throw new Error('Failed to create online recognizer — WASM config error');
      }
      freeModelFiles(loadedModel.modelDir);
    },

    decodeReady(stream) {
      while (instance.isReady(stream)) instance.decode(stream);
    },

    async process(payload, onProgress, requestId) {
      switch (payload.op) {
        case 'recognize': {
          var stream = instance.createStream();
          try {
            // One second at a time, so progress can be reported, and so the
            // live stream and a cancel get their turn in between.
            for (var i = 0; i < payload.samples.length; i += payload.sampleRate) {
              stream.acceptWaveform(
                payload.sampleRate,
                payload.samples.subarray(i, i + payload.sampleRate)
              );
              this.decodeReady(stream);
              onProgress(Math.min(1, (i + payload.sampleRate) / payload.samples.length));
              await new Promise(function (resolve) { setTimeout(resolve, 0); });
              if (!running.has(requestId)) throw new Error('cancelled');
            }
            stream.inputFinished();
            this.decodeReady(stream);
            return { text: instance.getResult(stream).text };
          } finally {
            stream.free();
          }
        }
        case 'createStream':
          if (this.stream) this.stream.free();
          this.stream = instance.createStream();
          return { success: true };
      }

      // The operations below need the live stream.
      if (!this.stream) return { success: false };
      switch (payload.op) {
        case 'accept':
          this.stream.acceptWaveform(payload.sampleRate, payload.samples);
          this.decodeReady(this.stream);
          return { success: true };
        case 'isEndpoint':
          return { success: true, isEndpoint: instance.isEndpoint(this.stream) };
        case 'result': {
          var result = instance.getResult(this.stream);
          return { success: true, text: result.text, tokens: result.tokens || [] };
        }
        case 'finish':
          this.stream.inputFinished();
          this.decodeReady(this.stream);
          return { success: true };
        case 'reset':
          instance.reset(this.stream);
          return { success: true };
      }
      throw new Error('Unknown asr-online operation: ' + payload.op);
    },
  },
};

// ---------------------------------------------------------------------------
// Message dispatcher
// ---------------------------------------------------------------------------
self.onmessage = async function (e) {
  var msg = e.data;

  if (msg.type === 'init') {
    feature = msg.feature;
    var runtimeLoaded = false;
    try {
      await ensureWasm(msg.wasmBasePath);
      runtimeLoaded = true;
      var initResult = await handlers[feature].init(msg.config);
      self.postMessage({ type: 'init-complete', result: initResult });
    } catch (err) {
      self.postMessage({
        type: 'init-error',
        startFailed: !runtimeLoaded,
        error: err.message || String(err),
      });
    }
    return;
  }

  if (msg.type === 'cancel') {
    running.delete(msg.requestId);
    return;
  }

  if (msg.type === 'process') {
    running.add(msg.requestId);
    try {
      var result = await handlers[feature].process(msg.payload, function (progress) {
        self.postMessage({ type: 'progress', requestId: msg.requestId, progress: progress });
      }, msg.requestId);
      self.postMessage(
        { type: 'result', requestId: msg.requestId, result: result },
        result.samples ? [result.samples.buffer] : []
      );
    } catch (err) {
      self.postMessage({
        type: 'process-error',
        requestId: msg.requestId,
        error: err.message || String(err),
        // After an abort the WASM instance is unusable and must be restarted.
        fatal: err instanceof WebAssembly.RuntimeError,
      });
    } finally {
      running.delete(msg.requestId);
    }
  }
};
