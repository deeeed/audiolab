/**
 * The WebAssembly side of the web backend, as source text. It runs in a Web Worker made from a
 * Blob, so it works with every bundler and needs no worker file in the app. It is a string because
 * bundlers rewrite functions to use helpers that do not exist inside the worker.
 *
 * `createTinyAsrHost(emit)` returns the methods of `TinyAsrBackend` with PCM as Float32Array.
 * Every model and language detector has its own WebAssembly memory, because memory never shrinks:
 * dropping the instance is what frees it.
 */
export const WASM_HOST_SOURCE = String.raw`
'use strict';
function createTinyAsrHost(emit) {
  var SAMPLE_RATE = 16000;
  // tinylid hears the first 30 s of speech, so a minute is enough even with pauses.
  var DETECTION_SAMPLES = 60 * SAMPLE_RATE;
  // A module that uses i32x4.relaxed_trunc: valid only where relaxed SIMD is supported.
  var RELAXED_SIMD = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0,
    10, 15, 1, 13, 0, 65, 1, 253, 15, 65, 2, 253, 15, 253, 128, 2, 11]);
  var encoder = new TextEncoder();
  var decoder = new TextDecoder();
  var models = new Map();
  var sessions = new Map();
  var detectors = new Map();
  var jobs = new Map();
  // Tells the ids of this worker from those of one that failed before it.
  var worker = Math.random().toString(36).slice(2, 10);
  var nextId = 1;
  var compiled = null;

  function newId(kind) { return kind + '-' + worker + '-' + nextId++; }

  function fail(code, message) {
    var error = new Error(message);
    error.code = code;
    throw error;
  }

  async function fetchBytes(url, what) {
    var response;
    try {
      response = await fetch(url);
    } catch (error) {
      fail('MODEL_NOT_FOUND', 'Cannot download ' + what + ' from ' + url + ': ' + error.message);
    }
    if (!response.ok) {
      fail('MODEL_NOT_FOUND', 'Cannot download ' + what + ' from ' + url + ': HTTP ' + response.status);
    }
    return new Uint8Array(await response.arrayBuffer());
  }

  async function modelBytes(source, what) {
    var bytes = typeof source === 'string' ? await fetchBytes(source, what) : source;
    // Look at the content: servers may send a .gz file already unpacked.
    if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) return bytes;
    try {
      var stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
      return new Uint8Array(await new Response(stream).arrayBuffer());
    } catch (error) {
      fail('MODEL_UNPACK_FAILED', 'Cannot unpack ' + what + ': ' + error.message);
    }
  }

  // Compiles once for all models. A failed download is tried again by the next load.
  function getModule(wasm) {
    if (!compiled) {
      compiled = (async function () {
        var source = wasm.binary;
        if (!source) source = WebAssembly.validate(RELAXED_SIMD) ? wasm.relaxedUrl : wasm.url;
        return WebAssembly.compile(
          typeof source === 'string' ? await fetchBytes(source, 'the TinyASR engine') : source);
      })();
      compiled.catch(function () { compiled = null; });
    }
    return compiled;
  }

  async function createRuntime(wasm) {
    var instance;
    try {
      instance = await WebAssembly.instantiate(await getModule(wasm), {
        env: { now: function () { return performance.now() / 1000; } },
      });
    } catch (error) {
      if (error.code) throw error;
      fail('UNAVAILABLE', 'The TinyASR engine does not run in this browser: ' + error.message);
    }
    var x = instance.exports;
    function withBytes(bytes, body) {
      var pointer = x.tinyasr_alloc(bytes.length);
      try {
        new Uint8Array(x.memory.buffer, pointer, bytes.length).set(bytes);
        return body(pointer, bytes.length);
      } finally {
        x.tinyasr_dealloc(pointer, bytes.length);
      }
    }
    return {
      x: x,
      withBytes: withBytes,
      withSamples: function (samples, body) {
        return withBytes(new Uint8Array(samples.buffer, samples.byteOffset, samples.byteLength),
          function (pointer) { return body(pointer, samples.length); });
      },
      withText: function (text, body) {
        return withBytes(encoder.encode((text || '') + '\0'), body);
      },
      text: function (pointer) {
        if (pointer === 0) return null;
        var memory = new Uint8Array(x.memory.buffer);
        return decoder.decode(memory.subarray(pointer, memory.indexOf(0, pointer)));
      },
      // Calls body(errorPointer, errorLength); a falsy result throws the reason that body wrote.
      checked: function (code, body) {
        var self = this;
        return withBytes(new Uint8Array(512), function (error, length) {
          return body(error, length) || fail(code, 'TinyASR: ' + self.text(error));
        });
      },
    };
  }

  function find(map, id, code, message) {
    return map.get(id) || fail(code, message + ': ' + id);
  }
  function findModel(id) {
    return find(models, id, 'MODEL_RELEASED', 'The TinyASR model is not loaded');
  }
  function findSession(id) {
    return find(sessions, id, 'SESSION_RELEASED', 'The TinyASR session was released');
  }
  function findDetector(id) {
    return find(detectors, id, 'DETECTOR_RELEASED', 'The language detector is not loaded');
  }

  function setContext(runtime, set, handle, context) {
    runtime.withText(context.title, function (title) {
      runtime.withText(context.description, function (description) {
        runtime.withText(context.caption, function (caption) {
          set(handle, title, description, caption, context.score || 0);
        });
      });
    });
  }

  function timedEvents(session, body) {
    if (session.finished) fail('SESSION_FINISHED', 'The TinyASR session is finished.');
    var started = performance.now();
    var events = JSON.parse(session.runtime.text(body(session.runtime.x)));
    return { events: events, processingMs: performance.now() - started };
  }

  // Lets messages in, so that live sessions go on and a cancel arrives during a transcription.
  var channel = new MessageChannel();
  var waiting = [];
  channel.port1.onmessage = function () { waiting.shift()(); };
  function breathe() {
    return new Promise(function (resolve) {
      waiting.push(resolve);
      channel.port2.postMessage(0);
    });
  }

  return {
    getEngineInfo: async function (params) {
      return { engineVersion: (await createRuntime(params.wasm)).x.tinyasr_version() };
    },

    loadModel: async function (params) {
      var started = performance.now();
      var loaded = await Promise.all([
        createRuntime(params.wasm),
        modelBytes(params.model, 'the model'),
        modelBytes(params.vad, 'the VAD model'),
        params.paragraphModel ? modelBytes(params.paragraphModel, 'the paragraph model') : null,
      ]);
      var fetched = performance.now();
      var runtime = loaded[0];
      var x = runtime.x;
      var handle = runtime.checked('MODEL_LOAD_FAILED', function (error, errorLength) {
        return runtime.withBytes(loaded[1], function (model, modelLength) {
          return runtime.withBytes(loaded[2], function (vad, vadLength) {
            return x.tinyasr_load(model, modelLength, vad, vadLength, error, errorLength);
          });
        });
      });
      if (loaded[3]) {
        runtime.checked('MODEL_LOAD_FAILED', function (error, errorLength) {
          return runtime.withBytes(loaded[3], function (paragraphs, length) {
            return x.tinyasr_set_para(handle, paragraphs, length, error, errorLength);
          });
        });
      }
      var languages = [];
      for (var i = 0; i < x.tinyasr_lang_count(handle); i += 1) {
        languages.push(runtime.text(x.tinyasr_lang(handle, i)));
      }
      var modelId = newId('model');
      models.set(modelId, { runtime: runtime, handle: handle });
      return {
        modelId: modelId,
        languages: languages,
        chunkMs: x.tinyasr_chunk_ms(handle),
        threads: 1,
        unpackMs: fetched - started,
        loadMs: performance.now() - fetched,
      };
    },

    // Sessions and transcriptions that still run keep the instance alive until they end.
    unloadModel: async function (params) { return models.delete(params.modelId); },

    createSession: async function (params) {
      var model = findModel(params.modelId);
      var runtime = model.runtime;
      var x = runtime.x;
      var handle = runtime.checked('INVALID_LANGUAGE', function (error, errorLength) {
        return runtime.withText(params.language, function (language) {
          return x.tinyasr_session_new(model.handle, language, x.tinyasr_clock(), params.beam,
            params.lowCpu ? 1 : 0, error, errorLength);
        });
      });
      setContext(runtime, x.tinyasr_session_set_context, handle, params.context);
      var sessionId = newId('session');
      sessions.set(sessionId, { runtime: runtime, handle: handle, finished: false });
      return { sessionId: sessionId, language: runtime.text(x.tinyasr_session_lang(handle)) };
    },

    feedSession: async function (params) {
      var session = findSession(params.sessionId);
      return timedEvents(session, function (x) {
        return session.runtime.withSamples(params.samples, function (pointer, length) {
          return x.tinyasr_session_push(session.handle, pointer, length);
        });
      });
    },

    finishSession: async function (params) {
      var session = findSession(params.sessionId);
      var result = timedEvents(session, function (x) { return x.tinyasr_session_finish(session.handle); });
      session.finished = true;
      return result;
    },

    releaseSession: async function (params) {
      var session = sessions.get(params.sessionId);
      if (!session) return false;
      sessions.delete(params.sessionId);
      session.runtime.x.tinyasr_session_free(session.handle);
      return true;
    },

    transcribeSamples: async function (params) {
      var job = { cancelled: false };
      jobs.set(params.jobId, job);
      var file = 0;
      var x = null;
      try {
        var model = findModel(params.modelId);
        var runtime = model.runtime;
        var samples = params.samples;
        var durationMs = samples.length / SAMPLE_RATE * 1000;
        var pieces = [];
        var processingMs = 0;
        var started = performance.now();
        var pause = async function () {
          processingMs += performance.now() - started;
          await breathe();
          started = performance.now();
          if (job.cancelled) fail('CANCELLED', 'The transcription was cancelled.');
        };
        x = runtime.x;
        file = runtime.checked('INVALID_LANGUAGE', function (error, errorLength) {
          return runtime.withText(params.language, function (language) {
            return x.tinyasr_file_new(model.handle, language, params.beam, error, errorLength);
          });
        });
        setContext(runtime, x.tinyasr_file_set_context, file, params.context);
        var language = runtime.text(x.tinyasr_file_lang(file));
        for (var offset = 0; offset <= samples.length; offset += SAMPLE_RATE) {
          var last = offset + SAMPLE_RATE > samples.length;
          runtime.withSamples(samples.subarray(offset, offset + SAMPLE_RATE), function (pointer, length) {
            x.tinyasr_file_push(file, pointer, length);
          });
          if (last) x.tinyasr_file_finish(file);
          for (;;) {
            var words = runtime.text(x.tinyasr_file_next(file));
            if (words === null) break;
            pieces.push(JSON.parse(words));
            if (params.reportProgress) {
              emit({
                jobId: params.jobId,
                positionMs: Math.min(x.tinyasr_file_position(file) * 1000, durationMs),
                durationMs: durationMs,
                words: pieces[pieces.length - 1],
              });
            }
            await pause();
          }
          // Silence has no pieces, so also let messages in here.
          await pause();
        }
        processingMs += performance.now() - started;
        return { language: language, pieces: pieces, audioMs: durationMs, processingMs: processingMs };
      } finally {
        if (file !== 0) x.tinyasr_file_free(file);
        jobs.delete(params.jobId);
      }
    },

    cancelTranscription: async function (params) {
      var job = jobs.get(params.jobId);
      if (job) job.cancelled = true;
      return Boolean(job);
    },

    loadLanguageDetector: async function (params) {
      var started = performance.now();
      var loaded = await Promise.all([
        createRuntime(params.wasm),
        modelBytes(params.model, 'the language model'),
        modelBytes(params.vad, 'the VAD model'),
      ]);
      var runtime = loaded[0];
      var x = runtime.x;
      var handle = runtime.withBytes(loaded[1], x.tinylid_load);
      if (handle === 0) fail('MODEL_LOAD_FAILED', 'Not a tinylid model.');
      if (runtime.withBytes(loaded[2], function (vad, length) {
        return x.tinylid_set_vad(handle, vad, length);
      }) !== 0) fail('MODEL_LOAD_FAILED', 'Not a Silero VAD model.');
      var languages = [];
      for (var i = 0; i < x.tinylid_num_languages(handle); i += 1) {
        languages.push(runtime.text(x.tinylid_language(handle, i)));
      }
      var detectorId = newId('detector');
      detectors.set(detectorId, { runtime: runtime, handle: handle });
      return { detectorId: detectorId, languages: languages, loadMs: performance.now() - started };
    },

    unloadLanguageDetector: async function (params) { return detectors.delete(params.detectorId); },

    detectLanguage: async function (params) {
      var detector = findDetector(params.detectorId);
      var runtime = detector.runtime;
      var x = runtime.x;
      var started = performance.now();
      var samples = params.samples.subarray(0, DETECTION_SAMPLES);
      var result = { language: null, probability: 0, speechMs: 0, processingMs: 0 };
      if (samples.length > 0) {
        runtime.withSamples(samples, function (audio, length) {
          runtime.withSamples(new Float32Array(length), function (speech) {
            var kept = Number(x.tinylid_speech(detector.handle, audio, length, speech));
            result.speechMs = Math.max(kept, 0) / SAMPLE_RATE * 1000;
          });
          runtime.withText(params.candidates, function (candidates) {
            // 64 bytes for the language code, then the probability.
            runtime.withBytes(new Uint8Array(68), function (out) {
              var found = x.tinylid_detect(detector.handle, audio, length, candidates, out, 64, out + 64);
              if (found < 0) fail('DETECTION_FAILED', 'TinyASR could not run language detection.');
              if (found === 1) {
                result.language = runtime.text(out);
                result.probability = new Float32Array(x.memory.buffer, out + 64, 1)[0];
              }
            });
          });
        });
      }
      result.processingMs = performance.now() - started;
      return result;
    },
  };
}
`;

/** Answers messages with the host's results. */
export const WASM_WORKER_SOURCE = `${WASM_HOST_SOURCE}
var host = createTinyAsrHost(function (progress) { self.postMessage({ progress: progress }); });
self.onmessage = function (message) {
  var id = message.data.id;
  host[message.data.method](message.data.params).then(function (result) {
    self.postMessage({ id: id, result: result });
  }, function (error) {
    self.postMessage({ id: id, error: { code: error.code || 'TINYASR_ERROR', message: error.message } });
  });
};
`;
