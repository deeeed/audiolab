package net.siteed.audiostudio

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import java.io.ByteArrayOutputStream
import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder

class WavLayoutTest {
    private val processor = AudioProcessor(File(System.getProperty("java.io.tmpdir")!!))

    private fun chunk(id: String, body: ByteArray): ByteArray {
        val out = ByteArrayOutputStream()
        out.write(id.toByteArray())
        out.write(le(4).putInt(body.size).array())
        out.write(body)
        if (body.size % 2 == 1) out.write(0) // RIFF pad byte
        return out.toByteArray()
    }

    private fun le(size: Int) = ByteBuffer.allocate(size).order(ByteOrder.LITTLE_ENDIAN)

    private fun fmt(format: Int, bits: Int, subFormat: Int? = null): ByteArray {
        val b = le(if (subFormat != null) 40 else 16)
        b.putShort(format.toShort()).putShort(1).putInt(16000)
            .putInt(16000 * bits / 8).putShort((bits / 8).toShort()).putShort(bits.toShort())
        if (subFormat != null) b.putShort(22).putShort(bits.toShort()).putInt(4).putShort(subFormat.toShort())
        return b.array()
    }

    private fun wav(vararg chunks: ByteArray): File {
        val body = ByteArrayOutputStream()
        body.write("WAVE".toByteArray())
        chunks.forEach { body.write(it) }
        val file = File.createTempFile("layout", ".wav")
        file.deleteOnExit()
        file.writeBytes("RIFF".toByteArray() + le(4).putInt(body.size()).array() + body.toByteArray())
        return file
    }

    @Test
    fun dataOffsetHonoursPadByteOfOddChunk() {
        val file = wav(chunk("fmt ", fmt(1, 16)), chunk("iXML", ByteArray(89)), chunk("data", ByteArray(64)))
        val layout = processor.readWavLayout(file)!!
        // 12 RIFF + 24 fmt + 8 + 89 + 1 pad iXML + 8 data header
        assertEquals(142L, layout.dataOffset)
        assertEquals(64L, layout.dataSize)
        assertEquals(142, processor.getWavHeaderSize(file.absolutePath))
        assertEquals(2L, layout.durationMs) // 64 bytes of 16-bit mono at 16 kHz
    }

    @Test
    fun resolvesExtensibleSubFormat() {
        val layout = processor.readWavLayout(wav(chunk("fmt ", fmt(0xfffe, 32, subFormat = 1)), chunk("data", ByteArray(16))))!!
        assertEquals(1, layout.encoding)
        assertEquals(32, layout.bitsPerSample)
    }

    @Test
    fun dataSizeExcludesTrailingChunks() {
        val file = wav(chunk("fmt ", fmt(1, 16)), chunk("data", ByteArray(32)), chunk("LIST", ByteArray(26)))
        assertEquals(32L, processor.readWavLayout(file)!!.dataSize)
    }

    @Test
    fun reportsFloatAndRejectsNonWav() {
        assertEquals(3, processor.readWavLayout(wav(chunk("fmt ", fmt(3, 32)), chunk("data", ByteArray(8))))!!.encoding)
        val notWav = File.createTempFile("layout", ".wav").apply { writeBytes(ByteArray(64)); deleteOnExit() }
        assertNull(processor.readWavLayout(notWav))
    }
}
