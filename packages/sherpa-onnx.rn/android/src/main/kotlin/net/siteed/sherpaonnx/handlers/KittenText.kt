package net.siteed.sherpaonnx.handlers

import java.io.File
import java.text.Normalizer
import java.util.Locale

/**
 * Splits Kitten input that is too long for one model run. Mirrors KittenText.swift.
 *
 * The engine joins all sentences of a call into one model input, and the model has 512
 * positions. One token more makes ONNX Runtime throw, which ends the app process. So the
 * tokens are counted here first, never too low, and long input becomes several calls.
 */
internal object KittenText {
    const val MAX_TOKENS = 512

    /**
     * Kitten 0.8 is made for 400 tokens. Closer to 512 it can drop or repeat words, so
     * input that has to be split anyway is split to this.
     */
    private const val PART_TOKENS = 400

    /** Up to this length no scan of the lexicon is needed: letters are at most 7 tokens each. */
    private const val ALWAYS_FITS = 50

    /** Start, end and padding around each sentence the engine makes, and a repeated full stop. */
    private const val TOKENS_PER_SENTENCE = 4

    /** Phonemes per sentence that every Kitten model takes without cutting it in the middle of a word. */
    private const val MAX_PHONEMES = 250

    private const val SPACES = " \t\n\r\u000B\u000C"
    private const val MARKS = ",.;:!?，、。！？；：…"
    private const val SENTENCE_ENDS = ".!?。！？…"

    /** Where a text may be cut. A later value is a better place. */
    private enum class Cut { NO, PUNCTUATION, SPACE, CLAUSE, SENTENCE }

    /** The smallest piece of input that is never cut. */
    private class Atom(val tokens: Int, val words: Int = 0, val marks: Int = 0, val cut: Cut = Cut.NO)

    /**
     * Texts to generate one after the other. A text that fits comes back unchanged.
     * [customSentences] is true when the caller changes how the engine makes sentences.
     */
    fun split(text: String, lexicon: String, customSentences: Boolean = false): List<String> {
        if (text.length <= ALWAYS_FITS) return listOf(text)

        // Words in between separators, and each separator on its own.
        val ranges = mutableListOf<IntRange>()
        var start = 0
        text.forEachIndexed { i, c ->
            if (c in SPACES || c in MARKS) {
                if (start < i) ranges += start until i
                ranges += i..i
                start = i + 1
            }
        }
        if (start < text.length) ranges += start until text.length

        val words = ranges.map { if (text[it.first] in SPACES || text[it.first] in MARKS) "" else key(text.substring(it)) }
        val tokens = countTokens(words, lexicon)

        var beforeSpace = Cut.SPACE
        val atoms = ranges.mapIndexed { i, range ->
            val c = text[range.first]
            when (c) {
                in SPACES -> {
                    if (c == '\n') beforeSpace = Cut.SENTENCE
                    Atom(tokens = 1, cut = beforeSpace)
                }
                in MARKS -> {
                    val endsSentence = c in SENTENCE_ENDS
                    beforeSpace = if (endsSentence) Cut.SENTENCE else Cut.CLAUSE
                    Atom(tokens = if (c == '…') 3 else 1, words = if (endsSentence) 1 else 0, marks = 1, cut = Cut.PUNCTUATION)
                }
                else -> {
                    // A closing quote or bracket does not hide the full stop before it.
                    if (text.substring(range).any { it.isLetterOrDigit() }) beforeSpace = Cut.SPACE
                    Atom(tokens = tokens[i], words = 1)
                }
            }
        }

        // The engine cuts after each mark, joins up to 5 words again and cuts after 20.
        val overhead = { words: Int, marks: Int ->
            TOKENS_PER_SENTENCE * (if (customSentences) words + marks + 1 else minOf(marks, words / 5) + 1 + words / 20)
        }
        if (cut(atoms, MAX_TOKENS, overhead).size == 1 && atoms.size > 1) return listOf(text)
        return cut(atoms, PART_TOKENS, overhead).map { part ->
            val string = text.substring(ranges[part.first].first, ranges[part.last].last + 1)
            require(part.first != part.last || atoms[part.first].tokens + TOKENS_PER_SENTENCE * 3 <= MAX_TOKENS) {
                "Kitten cannot speak a word of more than $MAX_TOKENS tokens. Put spaces in '${string.take(40)}...'"
            }
            string
        }
    }

    /** Phoneme sentences to generate one after the other. Input that fits comes back unchanged. */
    fun split(sentences: Array<IntArray>): List<Array<IntArray>> {
        // Each run of MAX_PHONEMES gets its own start, end and padding.
        fun tokens(sentence: IntArray): Int {
            val count = sentence.sumOf { phonemeTokens(it) }
            return count + TOKENS_PER_SENTENCE * (count / MAX_PHONEMES + 1)
        }
        if (sentences.sumOf { tokens(it) } <= MAX_TOKENS) return listOf(sentences)

        val calls = mutableListOf<MutableList<IntArray>>()
        var used = PART_TOKENS
        for (sentence in sentences) {
            var beforeSpace = Cut.SPACE
            val atoms = sentence.map { phoneme ->
                val c = phoneme.toChar()
                if (c in SPACES) {
                    Atom(tokens = 1, cut = beforeSpace)
                } else {
                    beforeSpace = if (c in SENTENCE_ENDS) Cut.SENTENCE else if (c in MARKS) Cut.CLAUSE else Cut.SPACE
                    Atom(tokens = phonemeTokens(phoneme), cut = if (c in MARKS) Cut.PUNCTUATION else Cut.NO)
                }
            }
            for (part in cut(atoms, MAX_PHONEMES) { _, _ -> 0 }) {
                val piece = sentence.sliceArray(part)
                if (used + tokens(piece) > PART_TOKENS) {
                    calls += mutableListOf<IntArray>()
                    used = 0
                }
                calls.last() += piece
                used += tokens(piece)
            }
        }
        return calls.map { it.toTypedArray() }
    }

    /** Fills each part up to [limit] tokens and ends it at the last of the best places to cut. */
    private fun cut(atoms: List<Atom>, limit: Int, overhead: (words: Int, marks: Int) -> Int): List<IntRange> {
        val parts = mutableListOf<IntRange>()
        var start = 0
        while (start < atoms.size) {
            var tokens = 0
            var words = 0
            var marks = 0
            var end = start
            var best = start
            while (end < atoms.size) {
                val atom = atoms[end]
                tokens += atom.tokens
                words += atom.words
                marks += atom.marks
                if (tokens + overhead(words, marks) > limit) break
                end++
                if (best == start || atom.cut >= atoms[best - 1].cut) best = end
            }
            // One atom over the limit still moves on, as a part of its own.
            val next = if (end == atoms.size) end else maxOf(best, start + 1)
            parts += start until next
            start = next
        }
        return parts
    }

    /**
     * Tokens of each word: its phonemes in the lexicon, or those of its parts between hyphens.
     * The engine skips a word it does not find.
     */
    private fun countTokens(words: List<String>, lexicon: String): List<Int> {
        val found = HashMap<String, Int>()
        for (word in words) {
            found[word] = 0
            word.split('-').forEach { found[it] = 0 }
        }
        for (path in lexicon.split(',').filter { it.isNotEmpty() }) {
            File(path).forEachLine { line ->
                // "word || phonemes", or "word phonemes" in older files.
                val separator = line.indexOf("||")
                val keyEnd = if (separator >= 0) separator else line.indexOfAny(charArrayOf(' ', '\t'))
                if (keyEnd > 0) {
                    val word = key(line.substring(0, keyEnd).trim())
                    found[word]?.let { known ->
                        val phonemes = line.substring(if (separator >= 0) separator + 2 else keyEnd)
                        found[word] = maxOf(known, phonemes.count { it !in SPACES })
                    }
                }
            }
        }
        return words.map { word -> if (word.isEmpty()) 0 else maxOf(found.getValue(word), word.split('-').sumOf { found.getValue(it) }) }
    }

    /** The engine adds a space after each full stop in phonemes. */
    private fun phonemeTokens(phoneme: Int) = if (phoneme == '.'.code) 2 else 1

    private fun key(word: String) = Normalizer.normalize(word.lowercase(Locale.ROOT), Normalizer.Form.NFC)
}
