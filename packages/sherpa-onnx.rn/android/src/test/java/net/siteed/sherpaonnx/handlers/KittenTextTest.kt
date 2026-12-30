package net.siteed.sherpaonnx.handlers

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertSame
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.text.Normalizer

class KittenTextTest {
    @get:Rule val folder = TemporaryFolder()

    // "ten" is 10 tokens and "one" is 1, plus 1 for each space or mark.
    private val lexicon by lazy {
        folder.newFile("lexicon.txt").apply {
            writeText("# comment\nten || tˈ ɛˈ nˈ tˈ nˈ\nOne || w\nold a b\ncafé || k æ f\n")
        }.path
    }

    private fun split(text: String) = KittenText(lexicon).split(text)

    @Test fun `text that fits is not touched`() {
        val text = List(40) { "ten" }.joinToString(" ") + "."
        assertSame(text, split(text).single())
    }

    @Test fun `long text is cut after a sentence and nothing is lost`() {
        val sentence = List(9) { "ten" }.joinToString(" ") + ". "
        val text = sentence.repeat(14).trim()
        val parts = split(text)
        assertTrue(parts.size > 1)
        assertEquals(text, parts.joinToString(""))
        parts.forEach { assertTrue(it, it.trim().endsWith("ten.")) }
    }

    @Test fun `a sentence over the limit is cut at a comma, or else between words`() {
        val half = List(30) { "TEN" }.joinToString(" ")
        assertEquals(listOf("$half, ", "$half."), split("$half, $half."))

        val words = List(100) { "ten" }.joinToString(" ")
        val parts = split(words)
        assertEquals(words, parts.joinToString(""))
        assertTrue(parts.flatMap { it.trim().split(" ") }.all { it == "ten" })
    }

    @Test fun `words count by their phonemes`() {
        // 200 characters in one word that is not in the lexicon are not spoken at all.
        assertEquals(1, split("x".repeat(2000)).size)
        assertEquals(1, split(List(100) { "one" }.joinToString(" ")).size)
        assertTrue(split(List(100) { "old" }.joinToString(" ") + " " + List(100) { "cafe\u0301" }.joinToString(" ")).size > 1)
    }

    @Test fun `words between ideographic spaces and Chinese characters count one by one`() {
        for (separator in listOf("\u3000", "中", "\u2329")) {
            val text = List(200) { "ten" }.joinToString(separator)
            val parts = split(text)
            assertTrue(separator, parts.size > 4)
            parts.forEach { assertTrue(it, it.split("ten").size - 1 <= 40) }
            assertEquals(Normalizer.normalize(text, Normalizer.Form.NFC), parts.joinToString(""))
        }
    }

    @Test fun `short text with a dense lexicon is split`() {
        val dense = folder.newFile("dense.txt").apply { writeText("rx || ${"h ".repeat(33)}\nof rx || ${"h ".repeat(66)}\n") }.path
        val kitten = KittenText(dense)
        val text = List(16) { "rx" }.joinToString(" ")
        assertEquals(listOf(11, 5), kitten.split(text).map { it.trim().split(" ").size })
        assertSame("rx", kitten.split("rx").single())
    }

    @Test fun `lexicon lines are read like the engine reads them`() {
        val phonemes = "h ".repeat(33).trim()
        for (line in listOf("\trx $phonemes", " \t rx\t$phonemes\r", "rx\u000B$phonemes", "rx ${phonemes.replace(' ', '\r')}", "  rx  ||$phonemes")) {
            val kitten = KittenText(folder.newFile().apply { writeText("\n \n# x\n$line\n") }.path)
            val text = List(16) { "rx" }.joinToString(" ")
            assertEquals(line, listOf(11, 5), kitten.split(text).map { it.trim().split(" ").size })
        }
    }

    @Test fun `a lexicon that changes later does not matter`() {
        val file = folder.newFile().apply { writeText("rx || ${"h ".repeat(33)}\n") }
        val kitten = KittenText(file.path)
        val text = List(16) { "rx" }.joinToString(" ")
        file.writeText("rx || h\n")
        assertEquals(2, kitten.split(text).size)
        assertTrue(file.delete())
        assertEquals(2, kitten.split(text).size)
    }

    @Test fun `a phrase of the lexicon is not cut`() {
        val cases = listOf(Triple("new   york", "New York", " "), Triple("中国", "中国", ""), Triple("a ,   b", "a, b", " "), Triple("a . . . b", "a…b", " "))
        for ((key, phrase, separator) in cases) {
            val kitten = KittenText(folder.newFile().apply { writeText("$key || ${"h ".repeat(21)}\nof || h\n") }.path)
            for (start in listOf("", "of ", "of of ")) {
                val text = start + List(60) { phrase }.joinToString(separator)
                val parts = kitten.split(text)
                assertEquals(text, parts.joinToString(""))
                assertTrue(parts.size > 2)
                assertEquals("$key $parts", 60, parts.sumOf { it.split(phrase).size - 1 })
                parts.forEach { assertTrue(it, (it.split(phrase).size - 1) * 21 <= 400) }
            }
        }
    }

    @Test fun `a phrase can end inside an ellipsis`() {
        for (key in listOf("hello   .", "hello .   .", "hello . . .")) {
            val kitten = KittenText(folder.newFile().apply { writeText("$key || ${"h ".repeat(100)}\n") }.path)
            assertEquals(key, 2, kitten.split(List(6) { "hello…" }.joinToString(" ")).size)
        }
    }

    @Test fun `a phrase over the limit is refused`() {
        val kitten = KittenText(folder.newFile().apply { writeText("中国 || ${"h ".repeat(600)}\n") }.path)
        assertThrows(IllegalArgumentException::class.java) { kitten.split("中国") }
    }

    @Test fun `a word over the limit is refused`() {
        // 508 tokens fit with the start, end and padding.
        val lexicon = folder.newFile().apply { writeText("six || h h h h h h\nfour || h h h h\n") }.path
        val most = List(84) { "six" }.joinToString("-") + "-four"
        assertEquals(listOf("four ", most, " four"), KittenText(lexicon).split("four $most four"))
        assertThrows(IllegalArgumentException::class.java) { KittenText(lexicon).split("$most-four") }

        val word = List(60) { "ten" }.joinToString("-")
        val error = assertThrows(IllegalArgumentException::class.java) { split("one $word one") }
        assertTrue(error.message, error.message!!.contains("Put spaces in 'ten-ten"))
    }

    @Test fun `the last entry of a word counts`() {
        val long = "h ".repeat(600)
        val kitten = KittenText(folder.newFile().apply { writeText("rx || $long\nRX || h h\nnew   york || $long\nNew   York || h\n") }.path)
        assertEquals("rx", kitten.split("rx").single())
        assertEquals("new york", kitten.split("new york").single())
        assertEquals(1, kitten.split(List(100) { "rx" }.joinToString(" ")).size)
    }

    @Test fun `a huge lexicon entry does not overflow the count`() {
        val kitten = KittenText(folder.newFile().apply { writeText("x || ${"h ".repeat(60_000)}\none || h\n") }.path)
        assertTrue(kitten.split(List(9_000) { "one" }.joinToString(" ")).size > 1)
        assertThrows(IllegalArgumentException::class.java) { kitten.split("x") }
        assertThrows(IllegalArgumentException::class.java) { kitten.split("x-".repeat(2_100_000)) }
    }

    @Test fun `only other sentence options count as custom`() {
        assertEquals(false, KittenText.hasCustomSentences(null))
        assertEquals(false, KittenText.hasCustomSentences(mapOf("debug" to "1", "min_words_in_sentence" to "5", "max_words_in_sentence" to "20")))
        assertEquals(true, KittenText.hasCustomSentences(mapOf("max_words_in_sentence" to "2")))
    }

    @Test fun `vertical tabs, form feeds and NUL become spaces`() {
        assertEquals("ten one ten ten", split("ten\u000Bone\u000Cten\u0000ten").single())
    }

    @Test fun `letters newer than the system count as dense`() {
        // No Unicode version has this one yet.
        val word = "\u0378"
        assertEquals(false, Character.isDefined(word[0]))
        val kitten = KittenText(folder.newFile().apply { writeText("b || h h h h h h h h\n") }.path)
        assertTrue(kitten.split(List(100) { word }.joinToString(" ")).size > 1)
    }

    @Test fun `a lexicon with NUL is refused`() {
        assertThrows(IllegalArgumentException::class.java) { KittenText(folder.newFile().apply { writeText("a || h\nrx\u0000y || h h\n") }.path) }
    }

    @Test fun `a phrase that overlaps another one is not cut`() {
        val kitten = KittenText(folder.newFile().apply { writeText("a . b || h h\nb c || h h\nd || ${"h ".repeat(29)}\n") }.path)
        val parts = (1..40).flatMap { n -> kitten.split(List(n) { "d" }.joinToString(" ") + " a. b c" + " d".repeat(40)) }
        assertTrue(parts.none { it.trim().endsWith("a. b") || it.trim().startsWith("c") })
        // The engine finds a phrase only with the spaces of the lexicon, so here it reads "b c".
        val spaces = KittenText(folder.newFile().apply { writeText("a || ${"h ".repeat(300)}\na   b || h h\nb   c || ${"h ".repeat(300)}\n") }.path)
        assertEquals(listOf("a b", " c"), spaces.split("a b c"))
        assertEquals(listOf("a  ", "b c"), spaces.split("a  b c"))
        val other = KittenText(folder.newFile().apply { writeText("a || h\nb || h\na     b || ${"h ".repeat(900)}\n") }.path)
        assertEquals(1, other.split("a b").size)
        assertThrows(IllegalArgumentException::class.java) { other.split("a  b") }
        val both = KittenText(folder.newFile().apply { writeText("a   b || h\na     b || ${"h ".repeat(900)}\n") }.path)
        assertEquals(1, both.split("a b").size)
        // The engine never looks for this spelling.
        val unused = KittenText(folder.newFile().apply { writeText("a || h\nb || h\na, b || ${"h ".repeat(900)}\n") }.path)
        assertEquals(1, unused.split("a, b").size)
        val colon = KittenText(folder.newFile().apply { writeText("a || h\nb || h\na :   b || ${"h ".repeat(900)}\n") }.path)
        assertEquals(1, colon.split("a: b").size)
        // Phrases that overlap without end are still cut.
        val endless = KittenText(folder.newFile().apply { writeText("a a || h h h h\n") }.path)
        assertTrue(endless.split("a ".repeat(900)).size > 1)
    }

    @Test fun `Chinese text is cut after a full-width full stop`() {
        val kitten = KittenText(folder.newFile().apply { writeText("中 || h h h h\n") }.path)
        val parts = kitten.split(("中".repeat(30) + "，" + "中".repeat(10) + "。").repeat(6))
        assertTrue("$parts", parts.size > 1 && parts.all { it.endsWith("。") })
    }

    @Test fun `a new letter can hide a phrase`() {
        fun kitten(lines: String) = KittenText(folder.newFile().apply { writeText(lines) }.path)
        assertTrue(kitten("\u0378 || ${"h ".repeat(30)}\n").split("ƛ ".repeat(20)).size > 1)
        // New in the lexicon, or new in the text. Cut in two, the engine does not find the phrase.
        assertTrue(kitten("\u0378   a || ${"h ".repeat(900)}\na || h\n").split("ɤ a").size > 1)
        assertTrue(kitten("ɤ   a || ${"h ".repeat(900)}\na || h\n").split("\u0378 a").size > 1)
        assertEquals(1, kitten("hello || h h h h h\n").split("hello ".repeat(20) + "\u0378").size)
    }

    @Test fun `a hyphenated word counts by its own entry`() {
        val kitten = KittenText(folder.newFile().apply { writeText("a-b || h h\na || ${"h ".repeat(300)}\nb || ${"h ".repeat(300)}\n") }.path)
        assertEquals(1, kitten.split(List(100) { "a-b" }.joinToString(" ")).size)
        assertThrows(IllegalArgumentException::class.java) { kitten.split("b-a") }
    }

    @Test fun `with an empty last lexicon a hyphenated word counts by its parts`() {
        val lexicon = folder.newFile().apply { writeText("a-b || h h\na || ${"h ".repeat(300)}\nb || ${"h ".repeat(300)}\n") }
        val empty = folder.newFile().apply { writeText("# nothing\n") }
        assertThrows(IllegalArgumentException::class.java) { KittenText("$lexicon,$empty").split("a-b") }
        assertEquals(1, KittenText("$empty,$lexicon").split("a-b").size)
    }

    @Test fun `a long word of phonemes is not cut`() {
        fun codes(text: String) = text.map { it.code }.toIntArray()
        val word = "ə".repeat(300)
        val calls = KittenText.split(arrayOf(codes("hɛlˈoʊ ".repeat(40) + word + " wˈɜːld.")))
        assertEquals(1, calls.flatMap { it.toList() }.count { String(it.map { c -> c.toChar() }.toCharArray()).trim() == word })
        assertThrows(IllegalArgumentException::class.java) { KittenText.split(arrayOf(codes("h " + "ə".repeat(600)))) }
    }

    @Test fun `phonemes that fit are not touched`() {
        val sentences = Array(3) { "hɛlˈoʊ wˈɜːld.".map { it.code }.toIntArray() }
        assertSame(sentences, KittenText.split(sentences).single())
    }

    @Test fun `long phonemes are cut between words and nothing is lost`() {
        val sentences = arrayOf("hɛlˈoʊ ".repeat(200), "wˈɜːld. ").map { s -> s.map { it.code }.toIntArray() }.toTypedArray()
        val calls = KittenText.split(sentences)
        assertTrue(calls.size > 1)
        calls.forEach { call -> assertTrue(call.sumOf { it.size } <= 400) }
        val pieces = calls.flatMap { it.toList() }
        assertArrayEquals(sentences.flatMap { it.toList() }.toIntArray(), pieces.flatMap { it.toList() }.toIntArray())
        pieces.forEach { assertEquals(' '.code, it.last()) }
    }
}
