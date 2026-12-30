package net.siteed.sherpaonnx.handlers

import com.facebook.react.bridge.JavaOnlyMap
import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class TtsModelsTest {
    @get:Rule val folder = TemporaryFolder()

    private fun build(type: String, vararg extra: Any) = TtsModels.build(
        JavaOnlyMap.of("modelDir", folder.root.path, "ttsModelType", type, "voicesFile", "voices.bin", *extra)
    )

    @Test fun `noise and length scales reach the engine config`() {
        for (name in listOf("model.onnx", "tokens.txt", "voices.bin")) File(folder.root, name).writeBytes(ByteArray(4))
        val scales = arrayOf<Any>("noiseScale", 0.25, "noiseScaleW", 0.5, "lengthScale", 1.5)

        val vits = build("vits", *scales).vits
        assertEquals(listOf(0.25f, 0.5f, 1.5f), listOf(vits.noiseScale, vits.noiseScaleW, vits.lengthScale))
        val matcha = build("matcha", *scales).matcha
        assertEquals(listOf(0.25f, 1.5f), listOf(matcha.noiseScale, matcha.lengthScale))
        assertEquals(1.5f, build("kokoro", *scales).kokoro.lengthScale)

        val defaults = build("vits").vits
        assertEquals(listOf(0.667f, 0.8f, 1.0f), listOf(defaults.noiseScale, defaults.noiseScaleW, defaults.lengthScale))
    }
}
