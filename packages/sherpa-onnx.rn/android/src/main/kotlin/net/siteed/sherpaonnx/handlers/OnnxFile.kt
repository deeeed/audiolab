package net.siteed.sherpaonnx.handlers

import java.io.File
import java.io.RandomAccessFile

/**
 * Finds an .onnx file that was cut off or is something else. For VAD, keyword spotting and audio
 * tagging the engine ends the app on such a file. Only the outer protobuf fields are read, so a
 * damaged part inside one of them, or a file that lacks only its last metadata, is not found.
 */
internal object OnnxFile {
    private const val GRAPH = 7L
    private const val OPSET_IMPORT = 8L

    fun check(path: String) {
        val file = File(path)
        // ONNX Runtime also reads its own format, which is not protobuf.
        if (file.extension == "ort") return
        RandomAccessFile(file, "r").use { opened ->
            val size = opened.length()
            if (size == 0L) throw Exception("Model file is empty: $path")
            val fields = mutableSetOf<Long>()
            var whole = true
            while (whole && opened.filePointer < size) {
                val field = skipField(opened, size)
                if (field == null) whole = false else fields.add(field)
            }
            // A file can also end between two fields. Every model has these.
            if (!whole || GRAPH !in fields || OPSET_IMPORT !in fields) {
                throw Exception("Model file is cut off or is not an ONNX model: $path")
            }
        }
    }

    /** The number of the field, or null when it is not whole. */
    private fun skipField(file: RandomAccessFile, size: Long): Long? {
        val tag = varint(file) ?: return null
        if (tag ushr 3 == 0L) return null
        val length = when ((tag and 7).toInt()) {
            0 -> if (varint(file) == null) return null else 0L
            1 -> 8L
            2 -> varint(file) ?: return null
            5 -> 4L
            else -> return null
        }
        if (length < 0 || length > size - file.filePointer) return null
        file.seek(file.filePointer + length)
        return tag ushr 3
    }

    /** Null when the file ends inside the number or the number is too long. */
    private fun varint(file: RandomAccessFile): Long? {
        var value = 0L
        for (shift in 0 until 70 step 7) {
            val byte = file.read()
            if (byte < 0) return null
            value = value or ((byte and 0x7f).toLong() shl shift)
            if (byte < 0x80) return value
        }
        return null
    }
}
