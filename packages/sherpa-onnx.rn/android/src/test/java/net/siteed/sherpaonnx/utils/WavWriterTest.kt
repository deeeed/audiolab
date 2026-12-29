package net.siteed.sherpaonnx.utils

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.nio.ByteBuffer
import java.nio.ByteOrder

class WavWriterTest {
    @get:Rule val folder = TemporaryFolder()

    @Test fun `parts become one file that reads back in order`() {
        val file = folder.newFile("speech.wav").apply { writeText("an older and longer file".repeat(9000)) }
        val parts = listOf(FloatArray(40_000) { it / 40_000f }, FloatArray(0), floatArrayOf(-1f, -2f, 2f))
        WavWriter(file, 24_000).use { writer -> parts.forEach(writer::write) }

        val header = ByteBuffer.wrap(file.readBytes()).order(ByteOrder.LITTLE_ENDIAN)
        assertEquals(44 + 40_003 * 2, header.capacity())
        assertEquals(36 + 40_003 * 2, header.getInt(4))
        assertEquals(24_000, header.getInt(24))
        assertEquals(40_003 * 2, header.getInt(40))

        val read = mutableListOf<Float>()
        WavWriter.read(file) { read.addAll(it.toList()) }
        assertArrayEquals(parts[0] + floatArrayOf(-1f, -32768 / 32767f, 1f), read.toFloatArray(), 1 / 32767f)

        var chunks = 0
        WavWriter.read(file) { ++chunks < 2 }
        assertEquals(2, chunks)
    }
}
