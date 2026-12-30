package net.siteed.tinyasr

/** An error from the engine. [code] is what JavaScript gets as the rejection code. */
class TinyAsrException(val code: String, message: String) : RuntimeException(message) {
  /** Called from JNI. */
  constructor(code: ByteArray, message: ByteArray) : this(
    code.toString(Charsets.UTF_8),
    message.toString(Charsets.UTF_8)
  )
}

fun interface TinyAsrProgressListener {
  /** Position and duration in seconds; [words] is a UTF-8 JSON array of the new words. */
  fun onProgress(position: Double, duration: Double, words: ByteArray)
}

/**
 * The JNI surface of libtinyasr-jni.so (android/src/main/cpp). Text is UTF-8 bytes, because JNI's
 * own string functions break characters outside the basic plane. Results are JSON.
 */
internal object TinyAsrNative {
  init {
    System.loadLibrary("tinyasr-jni")
  }

  external fun info(): ByteArray
  external fun loadModel(model: ByteArray, vad: ByteArray, paragraphs: ByteArray, threads: Int): ByteArray
  external fun unloadModel(modelId: ByteArray): Boolean
  external fun createSession(
    modelId: ByteArray,
    language: ByteArray,
    beam: Int,
    lowCpu: Boolean,
    title: ByteArray,
    description: ByteArray,
    caption: ByteArray,
    score: Float
  ): ByteArray
  external fun feedSession(sessionId: ByteArray, pcm: ByteArray, format: ByteArray): ByteArray
  external fun finishSession(sessionId: ByteArray): ByteArray
  external fun releaseSession(sessionId: ByteArray): Boolean
  external fun registerJob(jobId: ByteArray)
  external fun cancelJob(jobId: ByteArray): Boolean
  external fun transcribeFile(
    modelId: ByteArray,
    jobId: ByteArray,
    path: ByteArray,
    language: ByteArray,
    beam: Int,
    title: ByteArray,
    description: ByteArray,
    caption: ByteArray,
    score: Float,
    listener: TinyAsrProgressListener?
  ): ByteArray
  external fun transcribeSamples(
    modelId: ByteArray,
    jobId: ByteArray,
    pcm: ByteArray,
    format: ByteArray,
    language: ByteArray,
    beam: Int,
    title: ByteArray,
    description: ByteArray,
    caption: ByteArray,
    score: Float,
    listener: TinyAsrProgressListener?
  ): ByteArray
  external fun loadDetector(model: ByteArray, vad: ByteArray, threads: Int): ByteArray
  external fun unloadDetector(detectorId: ByteArray): Boolean
  external fun detectLanguage(
    detectorId: ByteArray,
    pcm: ByteArray,
    format: ByteArray,
    candidates: ByteArray
  ): ByteArray
  external fun detectLanguageInFile(detectorId: ByteArray, path: ByteArray, candidates: ByteArray): ByteArray
  external fun reset()
}
