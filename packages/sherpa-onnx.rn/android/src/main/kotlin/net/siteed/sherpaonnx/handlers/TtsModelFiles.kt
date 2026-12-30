package net.siteed.sherpaonnx.handlers

import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder

/**
 * Finds the files named in a TTS config. Every model goes through this, so a builder in
 * [TtsModels] only says which config keys it needs.
 *
 * The files are in [modelDir] itself or in the subdirectory left by an extracted archive,
 * whichever holds the file named by [anchorKey].
 */
internal class TtsModelFiles(
    private val modelDir: String,
    anchorKey: String = "modelFile",
    private val nameOf: (key: String) -> String?,
) {
    private val baseDir: File

    init {
        val name = requiredName(anchorKey)
        val root = File(modelDir)
        val candidates = listOf(root) + root.listFiles { file -> file.isDirectory }.orEmpty()
        baseDir = candidates.firstOrNull { File(it, name).exists() }
            ?: throw Exception("$anchorKey '$name' not found in '$modelDir' or its immediate subdirectories")
    }

    fun has(key: String): Boolean = !nameOf(key).isNullOrBlank()

    /** Path of a file the model cannot run without. */
    fun required(key: String): String = existing(key, requiredName(key))

    /** Path of a file, or "" when the config has none. A named file that is missing is an error. */
    fun optional(key: String): String = if (has(key)) required(key) else ""

    /**
     * Paths of the files in a comma-separated list, or "" when the config has none.
     * A named file that is missing is an error unless [onMissing] handles it.
     */
    fun optionalList(key: String, onMissing: ((path: String) -> Unit)? = null): String {
        if (!has(key)) return ""
        val names = nameOf(key)!!.split(",").map { it.trim() }
        if (onMissing == null) return names.joinToString(",") { existing(key, it) }
        val (found, missing) = names.map { File(baseDir, it) }.partition { it.exists() }
        missing.forEach { onMissing(it.absolutePath) }
        return found.joinToString(",") { it.absolutePath }
    }

    /**
     * Paths of text rules: like [optionalList] with every file required, but a file can also be
     * in modelDir or have an absolute path. The engine crashes on a file that is not an FST and
     * ignores one that is not a FAR, so a file must start with one of [formats]. It runs a path
     * that ends in | as a command, reads one that ends in :1 from that byte and splits at commas,
     * so those are refused.
     */
    fun rules(key: String, formats: Set<Int>): String {
        if (!has(key)) return ""
        return nameOf(key)!!.split(",").map { it.trim() }.filter { it.isNotEmpty() }.joinToString(",") { name ->
            val file = if (name.startsWith("/")) File(name) else File(modelDir, name)
            val path = if (file.exists()) file.absolutePath else existing(key, name)
            if (Regex("[|,]|:\\d+$").containsMatchIn(path)) throw Exception("$key '$path' is a path the engine cannot open")
            val start = ByteArray(4)
            File(path).inputStream().use { it.read(start) }
            if (ByteBuffer.wrap(start).order(ByteOrder.LITTLE_ENDIAN).int !in formats) {
                throw Exception("$key '$name' is not a rule file the engine can read")
            }
            path
        }
    }

    /** Path of a directory, not checked, or "" when the config has none. */
    fun directory(key: String): String {
        if (!has(key)) return ""
        val name = nameOf(key)!!
        return if (name.startsWith("/")) name else File(baseDir, name).absolutePath
    }

    private fun requiredName(key: String): String =
        nameOf(key)?.takeIf { it.isNotBlank() } ?: throw Exception("$key is missing from the TTS config")

    private fun existing(key: String, name: String): String {
        val file = File(baseDir, name)
        if (!file.exists()) throw Exception("$key '$name' not found in '$baseDir'")
        return file.absolutePath
    }

    companion object {
        /** First four bytes of an OpenFst file. */
        const val FST = 2125659606
        /** First four bytes of the FAR archive formats: a table, a list or a single FST. */
        val FAR = setOf(2125656924, 5656924, FST)
    }
}
