package net.siteed.sherpaonnx.handlers

import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

/** The same cases as keywordsFile.test.ts. */
class KeywordsFileTest {
    @get:Rule val folder = TemporaryFolder()

    private fun check(keywords: String, tokens: String = "<blk> 0\r\n▁HE 1\r\nY 2\r\n▁ 3\r\n:x 4\r\nLONE\r\n") {
        val keywordsFile = File(folder.root, "keywords.txt").apply { writeText(keywords) }
        KeywordsFile.check(keywordsFile, File(folder.root, "tokens.txt").apply { writeText(tokens) })
    }

    private fun errorOf(keywords: String) = assertThrows(Exception::class.java) { check(keywords) }.message

    @Test fun `accepts what the engine accepts`() {
        check("▁HE Y :1.5 #0.35 @HEY\r\n\n  Y\t▁HE :-.5 #1e-2x\n:x @\nY :0e-99 #inf\n")
        check("")
    }

    @Test fun `names the line and the token that is not in the tokens file`() {
        assertEquals("Line 2 of keywords.txt has 'HEY', which is not in tokens.txt: HEY Y", errorOf("▁HE Y\nHEY Y\n"))
        // The engine skips a tokens line with one field.
        assertEquals("Line 1 of keywords.txt has 'LONE', which is not in tokens.txt: LONE", errorOf("LONE"))
        // It does not split at Unicode spaces.
        assertEquals("Line 1 of keywords.txt has 'Y\u3000Y', which is not in tokens.txt: Y\u3000Y", errorOf("Y\u3000Y"))
    }

    @Test fun `names a score or threshold that is not a number`() {
        assertEquals("Line 1 of keywords.txt has ':', which needs a number after ':': ▁HE : 1.5", errorOf("▁HE : 1.5"))
        assertEquals("Line 1 of keywords.txt has '#high', which needs a number after '#': ▁HE #high", errorOf("▁HE #high"))
        for (number in listOf(":1e999", ":-1e999", ":1e-999", "#4e38", ":0x1p999")) {
            assertEquals("Line 1 of keywords.txt has '$number', which needs a number after '${number[0]}': Y $number", errorOf("Y $number"))
        }
    }
}
