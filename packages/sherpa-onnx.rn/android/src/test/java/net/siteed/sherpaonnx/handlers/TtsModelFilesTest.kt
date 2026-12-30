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

    private fun rule(path: String, content: ByteArray = FstBytes().vector().toByteArray()) =
        touch(path).also { File(it).writeBytes(content) }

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

    @Test fun rejectsVoicesThatAreCutOff() {
        touch("model.onnx")
        val voices = File(touch("voices.bin"))
        val found = files("modelFile" to "model.onnx", "voicesFile" to "voices.bin")
        for (size in listOf(0, 1023)) {
            voices.writeBytes(ByteArray(size))
            val error = assertThrows(Exception::class.java) { found.voices("voicesFile") }
            assertEquals("voicesFile '$voices' is cut off or damaged ($size bytes)", error.message)
        }
        voices.writeBytes(ByteArray(1024))
        assertEquals(voices.path, found.voices("voicesFile"))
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
        val date = rule("date-zh.fst")
        val number = rule("number-zh.fst")
        fun rules(value: String) = files("modelFile" to "model.onnx", "ruleFstsFile" to value).rules("ruleFstsFile", archive = false)
        assertEquals("$date,$number", rules("date-zh.fst, $number"))
        assertEquals("", files("modelFile" to "model.onnx").rules("ruleFstsFile", archive = false))
        // The model in the folder of its archive, one rule file next to that folder.
        File(folder.root, "model.onnx").delete()
        touch("archive/model.onnx")
        val phone = rule("archive/phone-zh.fst")
        assertEquals("$date,$phone", rules("date-zh.fst,phone-zh.fst"))
        for (gone in listOf("gone.fst", "$date/gone.fst")) {
            val error = assertThrows(Exception::class.java) { rules("date-zh.fst,$gone") }
            assertTrue(error.message!!, error.message!!.startsWith("ruleFstsFile '$gone' not found"))
        }
    }

    @Test fun rejectsFilesThatAreNotRules() {
        touch("model.onnx")
        fun rules(name: String, archive: Boolean) =
            files("modelFile" to "model.onnx", "ruleFile" to name).rules("ruleFile", archive)
        val content = FstBytes().vector().toByteArray()
        val table = rule("table.far", FstBytes.table(content))
        val list = rule("list.far", FstBytes.list(content))
        val fst = rule("number.fst")
        assertEquals("$table,$list,$fst", rules("table.far,list.far,number.fst", archive = true))
        rule("cut.far", content.copyOf(content.size - 1))
        val cut = assertThrows(Exception::class.java) { rules("table.far,cut.far", archive = true) }
        assertEquals("ruleFile 'cut.far' is cut off or damaged", cut.message)
        touch("empty")
        File(folder.root, "page.html").writeText("<html>")
        for ((name, archive) in listOf("empty" to true, "page.html" to true, "table.far" to false)) {
            val error = assertThrows(Exception::class.java) { rules(name, archive) }
            assertEquals("ruleFile '$name' is not a rule file the engine can read", error.message)
        }
        for (name in listOf("echo hi |", "number.fst:12")) {
            val path = rule(name)
            val error = assertThrows(Exception::class.java) { rules(name, archive = false) }
            assertEquals("ruleFile '$path' is a path the engine cannot open", error.message)
        }
        // The app names the file, but its folder has a comma.
        touch("a,b/model.onnx")
        val inFolder = rule("a,b/number.fst")
        val folder = TtsModelFiles(File(folder.root, "a,b").path) { mapOf("modelFile" to "model.onnx", "ruleFile" to "number.fst")[it] }
        val error = assertThrows(Exception::class.java) { folder.rules("ruleFile", archive = false) }
        assertEquals("ruleFile '$inFolder' is a path the engine cannot open", error.message)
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

    @Test fun acceptsOnlySentenceOptionsTheEngineCanUse() {
        assertEquals(listOf(-1, 1, 10_000), listOf(-1.0, 1.0, 10_000.0).map(::checkedMaxNumSentences))
        assertEquals(listOf(0.01f, 0.2f, 10f), listOf(0.01, 0.2, 10.0).map(::checkedSilenceScale))
        for (bad in listOf(0.0, -2.0, 2.5, 10_001.0, Double.NaN, Double.POSITIVE_INFINITY)) {
            assertThrows(IllegalArgumentException::class.java) { checkedMaxNumSentences(bad) }
        }
        for (bad in listOf(0.0, -1.0, 10.1, Double.NaN, Double.POSITIVE_INFINITY)) {
            assertThrows(IllegalArgumentException::class.java) { checkedSilenceScale(bad) }
        }
    }
}
