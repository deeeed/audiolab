package net.siteed.sherpaonnx.handlers

import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class OnnxFileTest {
    @get:Rule val folder = TemporaryFolder()

    private fun bytes(vararg values: Int) = ByteArray(values.size) { values[it].toByte() }

    /** ir_version 8, a graph of 300 bytes, an opset, and one field each of 8 and 4 bytes. */
    private val model = bytes(0x08, 8, 0x3a, 0xac, 0x02) + ByteArray(300) +
        bytes(0x42, 2, 0x10, 17) + bytes(0x09) + ByteArray(8) + bytes(0x15) + ByteArray(4)

    private fun errorOf(content: ByteArray, name: String = "model.onnx"): String {
        val path = File(folder.root, name).apply { writeBytes(content) }.absolutePath
        return assertThrows(Exception::class.java) { OnnxFile.check(path) }.message!!.replace(path, name)
    }

    @Test fun `accepts a whole model`() {
        val file = File(folder.root, "model.onnx").apply { writeBytes(model) }
        OnnxFile.check(file.absolutePath)
    }

    @Test fun `rejects an empty model and names it`() {
        assertEquals("Model file is empty: model.onnx", errorOf(ByteArray(0)))
    }

    @Test fun `rejects a model that is cut off inside a field or before the opset`() {
        // 309 and 318 are the ends of later fields, where the outer level looks whole.
        for (size in (1 until model.size).filter { it !in listOf(309, 318) }) {
            assertEquals("size $size", "Model file is cut off or is not an ONNX model: model.onnx", errorOf(model.copyOf(size)))
        }
    }

    @Test fun `rejects a model with zeros at its end and other kinds of files`() {
        val message = "Model file is cut off or is not an ONNX model: model.onnx"
        assertEquals(message, errorOf(model + ByteArray(16)))
        assertEquals(message, errorOf("<!DOCTYPE html><html></html>".toByteArray()))
        assertEquals(message, errorOf("version https://git-lfs.github.com/spec/v1".toByteArray()))
        // A length that does not fit in a positive 64-bit number
        assertEquals(message, errorOf(bytes(0x3a) + ByteArray(9) { -1 } + bytes(1)))
    }

    @Test fun `leaves the ORT format to the engine`() {
        val file = File(folder.root, "model.ort").apply { writeBytes(bytes(1, 2, 3)) }
        OnnxFile.check(file.absolutePath)
    }
}
