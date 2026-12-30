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
internal class KittenText(lexicon: String) {
    /**
     * The lexicon, read once like the engine does, so that a file changed later does not
     * matter. Sorted, and each entry holds the hash of its key and its number of phonemes.
     */
    private val entries: LongArray

    /** Most phonemes the lexicon gives for one letter of a word. */
    private var phonemesPerLetter = 1

    /** Words and marks in the longest phrase of the lexicon. */
    private var longestPhrase = 1

    /** Phonemes of the phrases, by the hash of each with the spaces it has in the lexicon. */
    private val exactPhrases = HashMap<Long, Int>()

    /** Set when the last file has no entries. The engine then no longer finds whole words, only the parts between hyphens. */
    private var lastFileIsEmpty = false

    /** Set when a key has a letter newer than this system. The engine can find it for a letter that is not new. */
    private var hasNewKeys = false

    /** Set when a phrase has a letter that is not ASCII, so a new letter in the text can change what its neighbours say. */
    private var hasNonAsciiPhrases = false

    init {
        val read = HashMap<Long, Int>()
        val phrases = HashMap<String, Pair<Long, Int>>()
        for (path in lexicon.split(',').filter { it.isNotEmpty() }) {
            lastFileIsEmpty = true
            forEachLine(path) { line ->
                // To the engine NUL ends a word but not its phonemes. No good lexicon has one.
                require('\u0000' !in line) { "The lexicon is not a text file: $path" }
                // "word || phonemes", or "word phonemes" in older files. Either may be indented.
                val separator = line.indexOf("||")
                val keyStart = line.indexOfFirst { it !in SPACES }.coerceAtLeast(0)
                val keyEnd = if (separator >= 0) separator else (keyStart until line.length).firstOrNull { line[it] in SPACES } ?: 0
                var phonemes = 0
                for (i in (if (separator >= 0) separator + 2 else keyEnd) until line.length) if (line[i] !in SPACES) phonemes++
                if (keyStart < keyEnd && line[0] != '#' && phonemes > 0) {
                    lastFileIsEmpty = false
                    // Any more do not fit either, and sums stay small.
                    phonemes = minOf(phonemes, MAX_TOKENS * 2)
                    var entry = key(line.substring(keyStart, keyEnd).trimEnd { it in SPACES })
                    var letters = entry.length
                    if (hasNewLetters(entry)) hasNewKeys = true
                    val isPhrase = entry.any { it in SPACES || it in MARKS || isCjk(it.code) || it.isSurrogate() }
                    if (isPhrase && !canMatch(entry)) return@forEachLine
                    if (isPhrase) {
                        if (entry.any { it >= '\u0080' }) hasNonAsciiPhrases = true
                        // The engine drops some spaces of the text, so a phrase is compared without its spaces.
                        val parts = pieces(entry).filter { entry[it.first] !in SPACES }
                        letters = parts.sumOf { if (isWord(entry, it)) it.last - it.first + 1 else 0 }
                        longestPhrase = maxOf(longestPhrase, parts.size)
                        val phrase = entry
                        entry = parts.joinToString(" ") { if (isWord(phrase, it)) phrase.substring(it) else engineMark(phrase[it.first]) }
                        phrases[phrase] = hash(entry) to phonemes
                    } else {
                        // The last entry of a word counts.
                        read[hash(entry)] = phonemes
                    }
                    if (letters > 0) phonemesPerLetter = maxOf(phonemesPerLetter, divideUp(phonemes, letters))
                }
            }
        }
        // Phrases that differ in spaces are different to the engine. The longest counts.
        for ((hash, phonemes) in phrases.values) read[hash] = maxOf(phonemes, read[hash] ?: 0)
        for ((phrase, entry) in phrases) exactPhrases[hash(phrase)] = entry.second
        entries = LongArray(read.size)
        var size = 0
        for ((hash, phonemes) in read) entries[size++] = hash or phonemes.toLong()
        entries.sort()
    }

    /** Where a text may be cut. A later value is a better place. */
    private enum class Cut { NO, PUNCTUATION, SPACE, CLAUSE, SENTENCE }

    /** The smallest piece of input that is never cut. */
    private class Atom(val tokens: Int, val words: Int = 0, val marks: Int = 0, val cut: Cut = Cut.NO)

    /**
     * Texts to generate one after the other. A text that fits comes back unchanged.
     * [customSentences] is true when the caller changes how the engine makes sentences.
     */
    fun split(raw: String, customSentences: Boolean = false): List<String> {
        // To the engine two of these are a space in some places and part of a word in others. NUL ends the text.
        val input = raw.replace('\u000B', ' ').replace('\u000C', ' ').replace('\u0000', ' ')
        // Every letter as dense as the lexicon gets, and a sentence of its own.
        val letters = key(input).length
        if (letters.toLong() * (maxOf(phonemesPerLetter, 3) + TOKENS_PER_SENTENCE) + TOKENS_PER_SENTENCE <= MAX_TOKENS) {
            return listOf(input)
        }

        // The engine composes the text first, which can make other separators and words.
        val text = Normalizer.normalize(input, Normalizer.Form.NFC)
        val ranges = pieces(text)
        val last = IntArray(ranges.size)
        val inside = BooleanArray(ranges.size)
        val tokens = countTokens(text, ranges, last, inside)

        var beforeSpace = Cut.SPACE
        val pieces = ranges.mapIndexed { i, range ->
            val c = text[range.first]
            when (c) {
                // The engine looks this space up like a Chinese character.
                '\u3000' -> Atom(tokens = tokens[i], words = 1, cut = beforeSpace)
                in SPACES -> {
                    if (c == '\n') beforeSpace = Cut.SENTENCE
                    Atom(tokens = 1, cut = beforeSpace)
                }
                in MARKS -> {
                    val endsSentence = c in SENTENCE_ENDS
                    beforeSpace = if (endsSentence) Cut.SENTENCE else Cut.CLAUSE
                    Atom(tokens = if (c == '…') 3 else 1, words = if (endsSentence || c == '、') 1 else 0, marks = 1,
                        // A full stop can be part of a number or a name, but a full-width one cannot.
                        cut = if (c < '\u0080') Cut.PUNCTUATION else beforeSpace)
                }
                else -> {
                    // A closing quote or bracket does not hide the full stop before it.
                    if (text.substring(range).any { it.isLetterOrDigit() }) beforeSpace = Cut.SPACE
                    Atom(tokens = tokens[i], words = 1, cut = if (isCjk(text.codePointAt(range.first))) Cut.PUNCTUATION else Cut.NO)
                }
            }
        }

        // A phrase of the lexicon stays in one part.
        val starts = generateSequence(0) { last[it] + 1 }.takeWhile { it < pieces.size }.toList()
        val atoms = starts.map { start ->
            val phrase = pieces.subList(start, last[start] + 1)
            Atom(phrase.sumOf { it.tokens }, phrase.sumOf { it.words }, phrase.sumOf { it.marks }, if (inside[last[start]]) Cut.NO else phrase.last().cut)
        }

        // The engine cuts after each mark, joins up to 5 words again and cuts after 20. It
        // goes back to a space or mark for that cut, but two sentences hold at least 20 words.
        val overhead = { words: Int, marks: Int ->
            TOKENS_PER_SENTENCE * (if (customSentences) words + marks + 1 else minOf(marks, words / 5) + 1 + words / 10)
        }
        if (cut(atoms, MAX_TOKENS, overhead).size == 1 && atoms.size > 1) return listOf(input)
        return cut(atoms, PART_TOKENS, overhead).map { part ->
            val string = text.substring(ranges[starts[part.first]].first, ranges[last[starts[part.last]]].last + 1)
            val atom = atoms[part.first]
            require(part.first != part.last || atom.tokens + overhead(atom.words, atom.marks) <= MAX_TOKENS) { tooLong(string) }
            string
        }
    }

    /** The phonemes the lexicon has for [key], or 0. */
    private fun phonemes(key: String): Int {
        val hash = hash(key)
        val found = entries.binarySearch(hash or MAX_COUNT)
        val entry = entries.getOrElse(if (found < 0) -found - 2 else found) { return 0 }
        return if (entry and MAX_COUNT.inv() == hash) (entry and MAX_COUNT).toInt() else 0
    }

    /**
     * Tokens of each word, never too low: its phonemes in the lexicon, or else those of its
     * parts between hyphens. The engine skips a word it does not find. It also finds phrases: each
     * word of a phrase counts for at least its share, and for its own phonemes, because the
     * engine can end a sentence inside the phrase and compares its spaces. A phrase whose words do
     * not fit is refused even if the phrase would: a wrong guess crashes the app. [last] gets
     * the last piece of the phrase that starts at a piece, or the piece itself. A cut after a piece
     * that is [inside] another phrase is the last choice: the engine can use that phrase instead.
     */
    private fun countTokens(text: String, ranges: List<IntRange>, last: IntArray, inside: BooleanArray): IntArray {
        val words = ranges.map { if (isWord(text, it)) key(text.substring(it)) else "" }
        val allCanHide = hasNewKeys || hasNonAsciiPhrases && words.any { hasNewLetters(it) }
        val tokens = IntArray(words.size) { i ->
            val exact = if (words[i].isEmpty()) 0 else phonemes(words[i])
            val known = if (exact > 0 && !lastFileIsEmpty) exact.toLong() else maxOf(exact.toLong(), words[i].split('-').sumOf { phonemes(it).toLong() })
            // Letters newer than this system have no lower case here, but the engine can know them.
            val hidden = if (allCanHide || hasNewLetters(words[i])) words[i].length.toLong() * phonemesPerLetter else 0
            maxOf(known, hidden).coerceAtMost(MAX_TOKENS * 2L).toInt()
        }
        var next = 0
        for (start in words.indices) {
            last[start] = start
            if (words[start].isEmpty()) continue
            val phrase = StringBuilder(words[start])
            val exact = StringBuilder(words[start])
            var hasMark = false
            var pieces = 1
            var count = 1
            var i = start
            var end = start
            while (pieces < longestPhrase && ++i < words.size) {
                if (text[ranges[i].first] in SPACES) {
                    exact.append("  ")
                    continue
                }
                if (words[i].isEmpty()) hasMark = true else {
                    count++
                    val joined = isCjk(exact.codePointBefore(exact.length)) && isCjk(words[i].codePointAt(0))
                    exact.append(if (joined) "" else " ").append(words[i])
                }
                // Three full stops for "…", and a phrase can end at each of them.
                for (piece in if (words[i].isNotEmpty()) listOf(words[i]) else engineMark(text[ranges[i].first]).split(' ')) {
                    phrase.append(' ').append(piece)
                    pieces++
                    // The engine drops spaces next to a mark, and no others.
                    val phonemes = if (hasMark) phonemes(phrase.toString()) else exactPhrases[hash(exact.toString())] ?: 0
                    if (phonemes == 0) continue
                    for (word in start..i) if (words[word].isNotEmpty()) tokens[word] = maxOf(tokens[word], divideUp(phonemes, count))
                    end = i
                }
            }
            // The engine takes the longest phrase and goes on after it.
            if (start >= next) last[start] = end
            inside.fill(true, start, end)
            next = maxOf(next, last[start] + 1)
        }
        return tokens
    }

    companion object {
        const val MAX_TOKENS = 512

        /** The `extra` options that change how the engine makes sentences, and their defaults. */
        private val SENTENCE_OPTIONS = mapOf("min_words_in_sentence" to "5", "max_words_in_sentence" to "20")

        fun hasCustomSentences(extra: Map<String, String>?) = SENTENCE_OPTIONS.any { (name, default) -> (extra?.get(name) ?: default) != default }

        /**
         * Kitten 0.8 is made for 400 tokens. Closer to 512 it can drop or repeat words, so
         * input that has to be split anyway is split to this.
         */
        private const val PART_TOKENS = 400

        /** Start, end and padding around each sentence the engine makes, and a repeated full stop. */
        private const val TOKENS_PER_SENTENCE = 4

        /**
         * Phonemes per sentence that every Kitten model takes without cutting it in the middle of a word.
         * Some models take more, but this code cannot read which. So about 500 phonemes without a space can be
         * refused although they fit: a wrong guess crashes the app.
         */
        private const val MAX_PHONEMES = 250

        private const val SPACES = " \t\n\r\u000B\u000C"
        private const val MARKS = ",.;:!?，、。！？；：…"
        private const val SENTENCE_ENDS = ".!?。！？…"

        /** What the engine makes of one of the [MARKS] before it looks for phrases. */
        private fun engineMark(mark: Char) = if (mark == '…') ". . ." else ",.;,!?,,.!?;,"[MARKS.indexOf(mark)].toString()

        /** The bits of a lexicon entry that hold its number of phonemes. */
        private const val MAX_COUNT = 0xFFFFL

        /** 48 bits of FNV-1a. The bits of [MAX_COUNT] are 0. */
        private fun hash(key: String): Long {
            var hash = -0x340d631b7bdddcdbL
            for (c in key) hash = (hash xor c.code.toLong()) * 0x100000001b3L
            return (hash xor (hash ushr 32)) shl 16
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
                val text = String(CharArray(sentence.size) { sentence[it].toChar() })
                val ranges = pieces(text, cjk = false)
                val atoms = ranges.map { range ->
                    val c = text[range.first]
                    if (c in SPACES) {
                        Atom(tokens = 1, cut = beforeSpace)
                    } else {
                        beforeSpace = if (c in SENTENCE_ENDS) Cut.SENTENCE else if (c in MARKS) Cut.CLAUSE else Cut.SPACE
                        Atom(tokens = range.sumOf { phonemeTokens(sentence[it]) }, cut = if (c in MARKS) Cut.PUNCTUATION else Cut.NO)
                    }
                }
                for (part in cut(atoms, MAX_PHONEMES) { _, _ -> 0 }) {
                    val piece = sentence.sliceArray(ranges[part.first].first..ranges[part.last].last)
                    require(tokens(piece) <= MAX_TOKENS) { tooLong(text.substring(ranges[part.first])) }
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

        private fun tooLong(word: String) = "Kitten cannot speak a word of more than $MAX_TOKENS tokens. Put spaces in '${word.take(40)}...'"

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

        /** Ends a line only at a line feed, like the engine. To it a carriage return is a space. */
        private fun forEachLine(path: String, onLine: (String) -> Unit) = File(path).bufferedReader().use { reader ->
            val line = StringBuilder()
            while (true) {
                val c = reader.read()
                if (c >= 0 && c != '\n'.code) {
                    line.append(c.toChar())
                    continue
                }
                if (line.isNotEmpty()) onLine(line.toString())
                if (c < 0) break
                line.setLength(0)
            }
        }

        /** Words in between separators, and each separator and, with [cjk], each CJK character on its own. */
        private fun pieces(text: String, cjk: Boolean = true): List<IntRange> {
            val ranges = mutableListOf<IntRange>()
            var start = 0
            var i = 0
            while (i < text.length) {
                val c = text.codePointAt(i)
                val end = i + Character.charCount(c)
                if (text[i] in SPACES || text[i] in MARKS || cjk && isCjk(c)) {
                    if (start < i) ranges += start until i
                    ranges += i until end
                    start = end
                }
                i = end
            }
            if (start < text.length) ranges += start until text.length
            return ranges
        }

        private fun isWord(text: String, range: IntRange) = text[range.first] !in SPACES && text[range.first] !in MARKS

        /** The characters the engine takes as a word each: IsCJK in its text-utils.cc. */
        private fun isCjk(c: Int) = c >= 0x1100 && (c <= 0x11FF || c in 0x2E80..0xA4CF || c in 0xA840..0xD7AF ||
            c in 0xF900..0xFAFF || c in 0xFE30..0xFE4F || c in 0xFF65..0xFFDC || c in 0x20000..0x2FFFF)

        private fun divideUp(a: Int, b: Int) = (a + b - 1) / b

        /** The engine adds a space after each full stop in phonemes. */
        private fun phonemeTokens(phoneme: Int) = if (phoneme == '.'.code) 2 else 1

        /** The engine joins words with one space and makes each space of the text a word, except between CJK characters. */
        private fun canMatch(phrase: String): Boolean {
            val parts = pieces(phrase).filter { phrase[it.first] !in SPACES }
            // It changes other marks to these in the text, but not in the lexicon.
            if (parts.any { phrase[it.first] in MARKS && phrase[it.first] !in ",.;!?" }) return false
            return parts.zipWithNext().all { (a, b) ->
                val spaces = b.first - a.last - 1
                spaces % 2 == 1 || spaces == 0 && isCjk(phrase.codePointAt(a.first)) && isCjk(phrase.codePointAt(b.first))
            }
        }

        private fun hasNewLetters(word: String) =
            word.indices.any { word[it] >= '\u0080' && !Character.isDefined(word.codePointAt(it)) }

        /** The key the engine looks a word up with. */
        private fun key(word: String): String {
            if (word.all { it < '\u0080' }) return word.lowercase(Locale.ROOT)
            val composed = Normalizer.normalize(word, Normalizer.Form.NFC)
            val lower = StringBuilder()
            var i = 0
            while (i < composed.length) {
                val c = composed.codePointAt(i)
                lower.appendCodePoint(Character.toLowerCase(c))
                i += Character.charCount(c)
            }
            return Normalizer.normalize(lower, Normalizer.Form.NFC)
        }
    }
}
