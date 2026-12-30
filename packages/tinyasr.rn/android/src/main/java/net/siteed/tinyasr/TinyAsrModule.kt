package net.siteed.tinyasr

import android.util.Base64
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executor
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import org.json.JSONObject

class TinyAsrModule(reactContext: ReactApplicationContext) : NativeTinyAsrSpec(reactContext) {
  private val workExecutor = Executors.newCachedThreadPool { Thread(it, "tinyasr-work") }

  // One thread per session keeps its audio in order while other work runs beside it.
  private val sessionExecutors = ConcurrentHashMap<String, ExecutorService>()

  override fun getName() = NAME

  override fun invalidate() {
    // Without the native library there is nothing to reset.
    runCatching { TinyAsrNative.reset() }
    sessionExecutors.values.forEach { it.shutdown() }
    sessionExecutors.clear()
    workExecutor.shutdown()
    super.invalidate()
  }

  private fun String.utf8() = toByteArray(Charsets.UTF_8)

  private fun decode(pcmBase64: String): ByteArray = try {
    Base64.decode(pcmBase64, Base64.DEFAULT)
  } catch (error: IllegalArgumentException) {
    throw TinyAsrException("INVALID_AUDIO", "The PCM data is not valid base64.")
  }

  private fun reject(promise: Promise, error: Throwable) {
    val code = when (error) {
      is TinyAsrException -> error.code
      is LinkageError -> "NATIVE_LIBRARY_UNAVAILABLE"
      else -> "TINYASR_ERROR"
    }
    promise.reject(code, error.message, error)
  }

  private fun run(executor: Executor, promise: Promise, work: () -> Any) {
    try {
      executor.execute {
        try {
          val result = work()
          promise.resolve(if (result is ByteArray) result.toString(Charsets.UTF_8) else result)
        } catch (error: Throwable) {
          reject(promise, error)
        }
      }
    } catch (error: java.util.concurrent.RejectedExecutionException) {
      reject(promise, TinyAsrException("SESSION_RELEASED", "TinyASR was released."))
    }
  }

  private fun onSession(sessionId: String): Executor = sessionExecutors[sessionId] ?: workExecutor

  private fun progress(jobId: String) = TinyAsrProgressListener { position, duration, words ->
    if (reactApplicationContext.hasActiveReactInstance()) {
      reactApplicationContext.emitDeviceEvent(
        PROGRESS_EVENT,
        Arguments.createMap().apply {
          putString("jobId", jobId)
          putDouble("positionMs", position * 1000)
          putDouble("durationMs", duration * 1000)
          putString("words", words.toString(Charsets.UTF_8))
        }
      )
    }
  }

  override fun getEngineInfo(promise: Promise) = run(workExecutor, promise) { TinyAsrNative.info() }

  override fun loadModel(
    modelPath: String,
    vadPath: String,
    paragraphModelPath: String,
    threads: Double,
    promise: Promise
  ) = run(workExecutor, promise) {
    TinyAsrNative.loadModel(modelPath.utf8(), vadPath.utf8(), paragraphModelPath.utf8(), threads.toInt())
  }

  override fun unloadModel(modelId: String, promise: Promise) = run(workExecutor, promise) {
    TinyAsrNative.unloadModel(modelId.utf8())
  }

  override fun createSession(
    modelId: String,
    language: String,
    beam: Double,
    lowCpu: Boolean,
    contextTitle: String,
    contextDescription: String,
    contextCaption: String,
    contextScore: Double,
    promise: Promise
  ) = run(workExecutor, promise) {
    val session = TinyAsrNative.createSession(
      modelId.utf8(),
      language.utf8(),
      beam.toInt(),
      lowCpu,
      contextTitle.utf8(),
      contextDescription.utf8(),
      contextCaption.utf8(),
      contextScore.toFloat()
    )
    val sessionId = JSONObject(session.toString(Charsets.UTF_8)).getString("sessionId")
    sessionExecutors[sessionId] = Executors.newSingleThreadExecutor { Thread(it, "tinyasr-session") }
    session
  }

  override fun feedSession(sessionId: String, pcmBase64: String, format: String, promise: Promise) =
    run(onSession(sessionId), promise) {
      TinyAsrNative.feedSession(sessionId.utf8(), decode(pcmBase64), format.utf8())
    }

  override fun finishSession(sessionId: String, promise: Promise) = run(onSession(sessionId), promise) {
    TinyAsrNative.finishSession(sessionId.utf8())
  }

  override fun releaseSession(sessionId: String, promise: Promise) = run(onSession(sessionId), promise) {
    val released = TinyAsrNative.releaseSession(sessionId.utf8())
    sessionExecutors.remove(sessionId)?.shutdown()
    released
  }

  override fun transcribeFile(
    modelId: String,
    jobId: String,
    path: String,
    language: String,
    beam: Double,
    contextTitle: String,
    contextDescription: String,
    contextCaption: String,
    contextScore: Double,
    promise: Promise
  ) {
    startJob(jobId, promise) {
      TinyAsrNative.transcribeFile(
        modelId.utf8(),
        jobId.utf8(),
        path.utf8(),
        language.utf8(),
        beam.toInt(),
        contextTitle.utf8(),
        contextDescription.utf8(),
        contextCaption.utf8(),
        contextScore.toFloat(),
        progress(jobId)
      )
    }
  }

  override fun transcribeSamples(
    modelId: String,
    jobId: String,
    pcmBase64: String,
    format: String,
    language: String,
    beam: Double,
    contextTitle: String,
    contextDescription: String,
    contextCaption: String,
    contextScore: Double,
    promise: Promise
  ) {
    startJob(jobId, promise) {
      TinyAsrNative.transcribeSamples(
        modelId.utf8(),
        jobId.utf8(),
        decode(pcmBase64),
        format.utf8(),
        language.utf8(),
        beam.toInt(),
        contextTitle.utf8(),
        contextDescription.utf8(),
        contextCaption.utf8(),
        contextScore.toFloat(),
        progress(jobId)
      )
    }
  }

  // Registers the job before queueing it, so a cancel that arrives first still counts.
  private fun startJob(jobId: String, promise: Promise, work: () -> ByteArray) {
    try {
      TinyAsrNative.registerJob(jobId.utf8())
    } catch (error: Throwable) {
      reject(promise, error)
      return
    }
    run(workExecutor, promise, work)
  }

  override fun cancelTranscription(jobId: String, promise: Promise) {
    try {
      promise.resolve(TinyAsrNative.cancelJob(jobId.utf8()))
    } catch (error: Throwable) {
      reject(promise, error)
    }
  }

  override fun loadLanguageDetector(modelPath: String, vadPath: String, threads: Double, promise: Promise) =
    run(workExecutor, promise) {
      TinyAsrNative.loadDetector(modelPath.utf8(), vadPath.utf8(), threads.toInt())
    }

  override fun unloadLanguageDetector(detectorId: String, promise: Promise) = run(workExecutor, promise) {
    TinyAsrNative.unloadDetector(detectorId.utf8())
  }

  override fun detectLanguage(
    detectorId: String,
    pcmBase64: String,
    format: String,
    candidates: String,
    promise: Promise
  ) = run(workExecutor, promise) {
    TinyAsrNative.detectLanguage(detectorId.utf8(), decode(pcmBase64), format.utf8(), candidates.utf8())
  }

  override fun detectLanguageInFile(
    detectorId: String,
    path: String,
    candidates: String,
    promise: Promise
  ) = run(workExecutor, promise) {
    TinyAsrNative.detectLanguageInFile(detectorId.utf8(), path.utf8(), candidates.utf8())
  }

  // NativeEventEmitter calls these; events go through emitDeviceEvent either way.
  override fun addListener(eventName: String) = Unit

  override fun removeListeners(count: Double) = Unit

  companion object {
    const val NAME = "TinyAsr"
    private const val PROGRESS_EVENT = "TinyAsrProgress"
  }
}
