package net.siteed.sherpaonnx.utils

import java.io.Closeable
import java.io.File
import java.io.IOException
import java.io.RandomAccessFile
import java.nio.ByteBuffer
import java.nio.ByteOrder

/** Writes a mono 16-bit WAV file piece by piece, so long audio is never in memory as a whole. */
internal class WavWriter(private val output: RandomAccessFile, private val sampleRate: Int) : Closeable {
    constructor(file: File, sampleRate: Int) : this(open(file), sampleRate)

    init {
        try {
            output.setLength(0)
            output.write(ByteArray(HEADER_BYTES))
        } catch (e: Throwable) {
            // The caller has no writer to close.
            output.close()
            throw e
        }
    }

    /** Converts the same way as [AudioUtils.saveAsWav]. */
    fun write(samples: FloatArray) {
        val bytes = ByteBuffer.allocate(minOf(samples.size, CHUNK) * 2).order(ByteOrder.LITTLE_ENDIAN)
        for (sample in samples) {
            bytes.putShort((sample * 32767f).toInt().coerceIn(-32768, 32767).toShort())
            if (!bytes.hasRemaining()) flush(bytes)
        }
        flush(bytes)
    }

    private fun flush(bytes: ByteBuffer) {
        if (output.filePointer + bytes.position() > MAX_BYTES) throw IOException("A WAV file cannot be larger than 4 GB")
        output.write(bytes.array(), 0, bytes.position())
        bytes.clear()
    }

    /** Fills in the header, which holds the length. */
    override fun close() = output.use {
        val dataBytes = (it.length() - HEADER_BYTES).toInt()
        val header = ByteBuffer.allocate(HEADER_BYTES).order(ByteOrder.LITTLE_ENDIAN)
        header.put("RIFF".toByteArray()).putInt(HEADER_BYTES - 8 + dataBytes).put("WAVE".toByteArray())
        header.put("fmt ".toByteArray()).putInt(16).putShort(1).putShort(1)
        header.putInt(sampleRate).putInt(sampleRate * 2).putShort(2).putShort(16)
        header.put("data".toByteArray()).putInt(dataBytes)
        it.seek(0)
        it.write(header.array())
    }

    companion object {
        private const val HEADER_BYTES = 44
        private const val MAX_BYTES = 0xFFFFFFFFL // The header holds the length in 32 bits.
        private const val CHUNK = 16384

        private fun open(file: File): RandomAccessFile {
            val folder = file.absoluteFile.parentFile
            if (folder != null && !folder.isDirectory && !folder.mkdirs()) throw IOException("Could not create $folder")
            return RandomAccessFile(file, "rw")
        }

        /** Hands the samples of a file made by [WavWriter] to [onSamples] in chunks, until it returns false. */
        fun read(file: File, onSamples: (FloatArray) -> Boolean) = file.inputStream().buffered().use { input ->
            input.skip(HEADER_BYTES.toLong())
            val bytes = ByteArray(CHUNK * 2)
            while (true) {
                var size = 0
                while (size < bytes.size) {
                    val count = input.read(bytes, size, bytes.size - size)
                    if (count < 0) break
                    size += count
                }
                val shorts = ByteBuffer.wrap(bytes, 0, size).order(ByteOrder.LITTLE_ENDIAN).asShortBuffer()
                if (size == 0 || !onSamples(FloatArray(size / 2) { shorts.get(it) / 32767f })) break
            }
        }
    }
}
