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

  @Test
  fun readsFileUris() {
    val paths = mapOf(
      "/data/my model" to "/data/my model",
      "/data/my%20model" to "/data/my%20model",
      "relative/model" to "relative/model",
      " /data/model " to "/data/model",
      "" to "",
      "file:/data/model" to "/data/model",
      "file://data/model" to "/data/model",
      "file:///data/model" to "/data/model",
      "FILE:///data/model" to "/data/model",
      "file://localhost/data/model" to "/data/model",
      "file:///data/my model" to "/data/my model",
      "file:///data/my%20mod%C3%A8le" to "/data/my mod\u00e8le",
      "file:///data/mod\u00e8le" to "/data/mod\u00e8le",
      "file:///data/100%" to "/data/100%",
      "file:///data/100%25" to "/data/100%",
      "file:///data/50%zz%2" to "/data/50%zz%2",
      "file:///data/%FF" to "/data/%FF",
      "file:///data/model?rev=2#part" to "/data/model",
      "file:///data/a%23b%3Fc" to "/data/a#b?c",
      "/data/a#b?c" to "/data/a#b?c"
    )
    paths.forEach { (value, path) -> assertEquals(path, MoonshineOptionPolicy.localPath(value)) }
  }

  @Test
  fun longChunksDoNotOverflow() {
    assertEquals(3200, MoonshineOptionPolicy.samplesPerChunk(16000, 200))
    assertEquals(2_880_000, MoonshineOptionPolicy.samplesPerChunk(48000, 60_000))
    assertEquals(16, MoonshineOptionPolicy.samplesPerChunk(16000, 0))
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
