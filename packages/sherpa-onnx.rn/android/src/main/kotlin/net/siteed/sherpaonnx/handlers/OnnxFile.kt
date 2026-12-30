package net.siteed.sherpaonnx.handlers

import java.io.File
import java.io.RandomAccessFile

/**
 * Finds an .onnx file that was cut off or is something else. For VAD, keyword spotting and audio
 * tagging the engine ends the app on such a file. Only the outer protobuf fields are read, so a
 * damaged part inside one of them is not found.
 */
internal object OnnxFile {
    fun check(path: String) {
        val file = File(path)
        // ONNX Runtime also reads its own format, which is not protobuf.
        if (file.extension == "ort") return
        RandomAccessFile(file, "r").use { opened ->
            val size = opened.length()
            if (size == 0L) throw Exception("Model file is empty: $path")
            while (opened.filePointer < size) {
                if (!skipField(opened, size)) {
                    throw Exception("Model file is cut off or is not an ONNX model: $path")
                }
            }
        }
    }

    /** Whether a whole field is there. */
    private fun skipField(file: RandomAccessFile, size: Long): Boolean {
        val tag = varint(file) ?: return false
        if (tag ushr 3 == 0L) return false
        val length = when ((tag and 7).toInt()) {
            0 -> if (varint(file) == null) return false else 0L
            1 -> 8L
            2 -> varint(file) ?: return false
            5 -> 4L
            else -> return false
        }
        if (length < 0 || length > size - file.filePointer) return false
        file.seek(file.filePointer + length)
        return true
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
