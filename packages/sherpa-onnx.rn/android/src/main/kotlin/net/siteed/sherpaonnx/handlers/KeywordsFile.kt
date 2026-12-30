package net.siteed.sherpaonnx.handlers

import java.io.File

/**
 * Finds what the engine cannot read in a keywords file. The engine ends the app on it. Mirrors
 * KeywordsFile.swift and keywordsFile.ts.
 */
internal object KeywordsFile {
    /** The number a word starts with is enough for the engine. Hexadecimal ones are refused. */
    private val NUMBER = Regex("^[+-]?(?!0x)(?:((?:\\d+\\.?\\d*|\\.\\d+)(?:e[+-]?\\d+)?)|inf|nan)", RegexOption.IGNORE_CASE)

    fun check(keywords: File, tokens: File) {
        val known = lines(tokens).filter { it.size > 1 }.map { it.first() }.toHashSet()
        lines(keywords).forEachIndexed { index, line ->
            for (word in line) {
                if (word in known || word.startsWith("@")) continue
                val problem = when {
                    word[0] != ':' && word[0] != '#' -> "which is not in ${tokens.name}"
                    !startsWithFloat(word.drop(1)) -> "which needs a number after '${word[0]}'"
                    else -> continue
                }
                throw Exception("Line ${index + 1} of ${keywords.name} has '$word', $problem: ${line.joinToString(" ")}")
            }
        }
    }

    /** The engine also ends the app on a number that does not fit in a 32-bit float. */
    private fun startsWithFloat(text: String): Boolean {
        val digits = (NUMBER.find(text) ?: return false).groupValues[1]
        if (digits.isEmpty()) return true
        val value = digits.toFloat()
        if (value >= MIN_NORMAL) return value.isFinite()
        return digits.substringBefore('e').substringBefore('E').none { it in '1'..'9' }
    }

    private const val MIN_NORMAL = 1.17549435E-38f

    /** The words of each line, split at the whitespace the engine splits at. */
    private fun lines(file: File): List<List<String>> = file.readText().split('\n').map { line ->
        line.split(' ', '\t', '\r', '\u000b', '\u000c').filter { it.isNotEmpty() }
    }
}
