package net.siteed.moonshine

import ai.moonshine.voice.TranscriberOption
import java.io.ByteArrayOutputStream
import java.io.File
import java.nio.ByteBuffer
import java.nio.charset.CharacterCodingException

internal object MoonshineOptionPolicy {
  private val SPEAKER_MODEL_FILES = listOf("segmentation.ort", "embedding.ort")

  /** The path a `file:` URI names, without a query or fragment. Other paths stay as they are. */
  fun localPath(rawPath: String): String {
    val trimmed = rawPath.trim()
    if (!trimmed.startsWith("file:", ignoreCase = true)) {
      return trimmed
    }
    var path = trimmed.substring("file:".length).takeWhile { it != '?' && it != '#' }
    if (path.startsWith("//")) {
      path = path.substring(2)
      if (path.startsWith("localhost/", ignoreCase = true)) {
        path = path.substring("localhost".length)
      }
    }
    return percentDecoded(if (path.startsWith("/")) path else "/$path")
  }

  fun samplesPerChunk(sampleRate: Int, chunkDurationMs: Int): Int =
    (sampleRate * chunkDurationMs.coerceAtLeast(1).toDouble() / 1000.0).toInt().coerceAtLeast(1)

  fun identifiesSpeakers(options: List<TranscriberOption>): Boolean =
    isEnabled(options, "identify_speakers")

  fun speakerModelDirectory(options: List<TranscriberOption>): String {
    val directory = value(options, "diarization_model_dir").orEmpty()
    SPEAKER_MODEL_FILES.forEach { file ->
      require(directory.isNotEmpty() && File(directory, file).exists()) {
        "identifySpeakers needs $file in diarizationModelDir"
      }
    }
    return directory
  }

  // A "%" that does not start an escape stays as it is.
  private fun percentDecoded(value: String): String {
    val source = value.toByteArray()
    val decoded = ByteArrayOutputStream(source.size)
    var index = 0
    while (index < source.size) {
      val high = hexDigit(source, index + 1)
      val low = hexDigit(source, index + 2)
      if (source[index] == '%'.code.toByte() && high >= 0 && low >= 0) {
        decoded.write(high * 16 + low)
        index += 3
      } else {
        decoded.write(source[index].toInt())
        index += 1
      }
    }
    return try {
      Charsets.UTF_8.newDecoder().decode(ByteBuffer.wrap(decoded.toByteArray())).toString()
    } catch (_: CharacterCodingException) {
      value
    }
  }

  private fun hexDigit(source: ByteArray, index: Int): Int =
    if (index < source.size) Character.digit(source[index].toInt(), 16) else -1

  private fun isEnabled(options: List<TranscriberOption>, name: String): Boolean =
    value(options, name)?.lowercase() in listOf("true", "1")

  // The last value wins and case is ignored in names, as in Moonshine's own parser.
  private fun value(options: List<TranscriberOption>, name: String): String? =
    options.lastOrNull { it.name.equals(name, ignoreCase = true) }?.value
}
