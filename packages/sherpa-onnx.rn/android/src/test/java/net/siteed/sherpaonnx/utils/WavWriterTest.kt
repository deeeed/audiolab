package net.siteed.sherpaonnx.utils

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File
import java.io.IOException
import java.io.RandomAccessFile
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

    @Test fun `folders in the path are made`() {
        val file = File(folder.root, "book/chapters/intro.wav")
        WavWriter(file, 24_000).use { it.write(FloatArray(10)) }
        assertEquals(64L, file.length())
        assertThrows(IOException::class.java) { WavWriter(File(file, "part.wav"), 24_000) }
    }

    @Test fun `a file over the limit of its header is refused`() {
        val output = RandomAccessFile(folder.newFile(), "rw")
        val writer = WavWriter(output, 24_000)
        output.seek(0xFFFFFFFFL - 10)
        assertThrows(IOException::class.java) { writer.write(FloatArray(10)) }
        output.close()
    }

    @Test fun `the file is closed when a write fails`() {
        for (goodWrites in 0..1) {
            var closed = false
            val output = object : RandomAccessFile(folder.newFile(), "rw") {
                var writes = 0
                override fun write(b: ByteArray) { fail(); super.write(b) }
                override fun write(b: ByteArray, off: Int, len: Int) { fail(); super.write(b, off, len) }
                private fun fail() { if (writes++ >= goodWrites) throw IOException("No space left on device") }
                override fun close() { closed = true; super.close() }
            }
            assertThrows(IOException::class.java) { WavWriter(output, 24_000).use { it.write(FloatArray(10)) } }
            assertTrue("after $goodWrites writes", closed)
        }
    }
}
