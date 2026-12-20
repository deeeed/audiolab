package net.siteed.moonshine

import ai.moonshine.voice.TranscriberOption
import java.io.File

internal object MoonshineOptionPolicy {
  private val SPEAKER_MODEL_FILES = listOf("segmentation.ort", "embedding.ort")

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

  private fun isEnabled(options: List<TranscriberOption>, name: String): Boolean =
    value(options, name)?.lowercase() in listOf("true", "1")

  // The last value wins and case is ignored in names, as in Moonshine's own parser.
  private fun value(options: List<TranscriberOption>, name: String): String? =
    options.lastOrNull { it.name.equals(name, ignoreCase = true) }?.value
}
