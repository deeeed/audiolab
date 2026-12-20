package net.siteed.moonshine

import ai.moonshine.voice.TranscriberOption
import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class MoonshineOptionPolicyTest {
  @get:Rule
  val folder = TemporaryFolder()

  @Test
  fun readsSpeakerOptionLikeMoonshine() {
    assertEquals(true, identifiesSpeakers("identify_speakers" to "true"))
    assertEquals(true, identifiesSpeakers("IDENTIFY_SPEAKERS" to "1"))
    assertEquals(false, identifiesSpeakers("identify_speakers" to "true", "identify_speakers" to "false"))
    assertEquals(false, identifiesSpeakers())
  }

  @Test
  fun speakerModelsMustBothExist() {
    assertMissing("segmentation.ort")
    assertMissing("segmentation.ort", "diarization_model_dir" to folder.root.path)
    File(folder.root, "segmentation.ort").createNewFile()
    assertMissing("embedding.ort", "diarization_model_dir" to folder.root.path)
    File(folder.root, "embedding.ort").createNewFile()
    assertEquals(
      folder.root.path,
      MoonshineOptionPolicy.speakerModelDirectory(
        options("diarization_model_dir" to folder.root.path)
      )
    )
  }

  private fun assertMissing(file: String, vararg values: Pair<String, String>) {
    val error = assertThrows(IllegalArgumentException::class.java) {
      MoonshineOptionPolicy.speakerModelDirectory(options(*values))
    }
    assertEquals("identifySpeakers needs $file in diarizationModelDir", error.message)
  }

  private fun identifiesSpeakers(vararg values: Pair<String, String>): Boolean =
    MoonshineOptionPolicy.identifiesSpeakers(options(*values))

  private fun options(vararg values: Pair<String, String>): List<TranscriberOption> =
    values.map { (name, value) -> TranscriberOption(name, value) }
}
