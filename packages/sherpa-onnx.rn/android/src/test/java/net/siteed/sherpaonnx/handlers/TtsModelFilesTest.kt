package net.siteed.sherpaonnx.handlers

import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

/** Runs against real files on disk. */
class TtsModelFilesTest {
    @get:Rule val folder = TemporaryFolder()

    private fun touch(path: String) = File(folder.root, path).apply {
        parentFile!!.mkdirs()
        createNewFile()
    }.absolutePath

    private fun files(vararg config: Pair<String, String>) =
        TtsModelFiles(folder.root.path) { mapOf(*config)[it] }

    @Test fun findsFilesInModelDir() {
        val model = touch("model.onnx")
        assertEquals(model, files("modelFile" to "model.onnx").required("modelFile"))
    }

    @Test fun findsFilesInTheSubdirectoryThatHoldsTheModel() {
        touch("other/readme.txt")
        touch("archive/model.onnx")
        val tokens = touch("archive/tokens.txt")
        val found = files("modelFile" to "model.onnx", "tokensFile" to "tokens.txt")
        assertEquals(tokens, found.required("tokensFile"))
    }

    @Test fun namesTheMissingFile() {
        val noModel = assertThrows(Exception::class.java) { files("modelFile" to "gone.onnx") }
        assertTrue(noModel.message!!, noModel.message!!.startsWith("modelFile 'gone.onnx' not found in"))

        touch("model.onnx")
        val found = files("modelFile" to "model.onnx", "voicesFile" to "gone.bin")
        val noVoices = assertThrows(Exception::class.java) { found.required("voicesFile") }
        assertTrue(noVoices.message!!, noVoices.message!!.startsWith("voicesFile 'gone.bin' not found in"))
        val noTokens = assertThrows(Exception::class.java) { found.required("tokensFile") }
        assertEquals("tokensFile is missing from the TTS config", noTokens.message)
    }

    @Test fun joinsOptionalListsAndReportsMissingEntries() {
        touch("model.onnx")
        val us = touch("us.txt")
        val zh = touch("zh.txt")
        assertEquals("", files("modelFile" to "model.onnx").optionalList("lexiconFile"))
        assertEquals("$us,$zh", files("modelFile" to "model.onnx", "lexiconFile" to "us.txt, zh.txt").optionalList("lexiconFile"))

        val partial = files("modelFile" to "model.onnx", "lexiconFile" to "us.txt,gone.txt")
        assertThrows(Exception::class.java) { partial.optionalList("lexiconFile") }
        val ignored = mutableListOf<String>()
        assertEquals(us, partial.optionalList("lexiconFile") { ignored += it })
        assertEquals(listOf(File(folder.root, "gone.txt").absolutePath), ignored)
    }

    @Test fun findsRuleFilesByNameOrAbsolutePath() {
        touch("model.onnx")
        val date = touch("date-zh.fst")
        val number = touch("number-zh.fst")
        fun rules(value: String?) = files("modelFile" to "model.onnx", "ruleFstsFile" to value).optionalPaths("ruleFstsFile")
        assertEquals("$date,$number", rules("date-zh.fst, $number"))
        assertEquals("", rules(null))
        // The model in the folder of its archive, one rule file next to that folder.
        File(folder.root, "model.onnx").delete()
        touch("archive/model.onnx")
        val phone = touch("archive/phone-zh.fst")
        assertEquals("$date,$phone", rules("date-zh.fst,phone-zh.fst"))
        for (gone in listOf("gone.fst", "$date/gone.fst")) {
            val error = assertThrows(Exception::class.java) { rules("date-zh.fst,$gone") }
            assertTrue(error.message!!, error.message!!.startsWith("ruleFstsFile '$gone' not found"))
        }
    }

    @Test fun keepsACommaInASingleFileName() {
        touch("model.onnx")
        val vocoder = touch("vocos,22khz.onnx")
        val found = files("modelFile" to "model.onnx", "vocoderFile" to "vocos,22khz.onnx")
        assertEquals(vocoder, found.optional("vocoderFile"))
        assertEquals("", found.optional("voicesFile"))

        val missing = files("modelFile" to "model.onnx", "vocoderFile" to "gone,22khz.onnx")
        val error = assertThrows(Exception::class.java) { missing.optional("vocoderFile") }
        assertTrue(error.message!!, error.message!!.startsWith("vocoderFile 'gone,22khz.onnx' not found in"))
    }

    @Test fun acceptsOnlyWholeStepCountsTheEngineCanHold() {
        assertEquals(1, checkedNumSteps(1.0))
        assertEquals(Int.MAX_VALUE, checkedNumSteps(2147483647.0))
        for (bad in listOf(0.0, -1.0, 2.5, 2147483648.0, 1e12, Double.NaN, Double.POSITIVE_INFINITY)) {
            val error = assertThrows(IllegalArgumentException::class.java) { checkedNumSteps(bad) }
            assertEquals("numSteps must be a whole number from 1 to 2147483647", error.message)
        }
    }
}
