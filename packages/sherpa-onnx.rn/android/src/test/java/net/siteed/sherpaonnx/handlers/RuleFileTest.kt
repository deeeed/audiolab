package net.siteed.sherpaonnx.handlers

import java.io.ByteArrayOutputStream
import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

/** Bytes as OpenFst writes them. */
internal class FstBytes {
    private val out = ByteArrayOutputStream()

    fun int(value: Int) = apply { out.write(ByteBuffer.allocate(4).order(ByteOrder.LITTLE_ENDIAN).putInt(value).array()) }
    fun long(value: Long) = apply { out.write(ByteBuffer.allocate(8).order(ByteOrder.LITTLE_ENDIAN).putLong(value).array()) }
    fun string(value: String) = apply { int(value.length); out.write(value.toByteArray()) }
    fun bytes(value: ByteArray) = apply { out.write(value) }
    fun align() = apply { while (out.size() % 16 != 0) out.write(0) }
    fun size() = out.size()
    fun toByteArray(): ByteArray = out.toByteArray()

    private fun header(type: String, arc: String, version: Int, flags: Int, states: Long, start: Long = 0) =
        int(RuleFile.FST).string(type).string(arc).int(version).int(flags).long(3).long(start).long(states).long(2)

    private fun arc(to: Int = 1) = int(65).int(66).int(0).int(to)

    /** Two states and two arcs. */
    fun vector(type: String = "vector", arc: String = "standard", flags: Int = 0, states: Long = 2, symbols: Int = 0, version: Int = 2, start: Long = 0, to: Int = 1) = apply {
        header(type, arc, version, flags, states, start)
        repeat(symbols) { int(2125658996).string("names").long(2).long(2).string("a").long(0).string("b").long(1) }
        int(0).long(2).arc().arc(to).int(0).long(0)
    }

    fun const(aligned: Boolean, first: Int = 0, to: Int = 1) = apply {
        header("const", "standard", 2, if (aligned) 4 else 0, 2)
        if (aligned) align()
        repeat(2) { int(0).int(first).int(1).int(0).int(0) }
        if (aligned) align()
        arc().arc(to)
    }

    companion object {
        fun table(vararg fsts: ByteArray): ByteArray {
            val file = FstBytes().int(RuleFile.TABLE).int(1)
            val positions = fsts.map { fst -> file.size().toLong().also { file.string("rule").bytes(fst) } }
            file.long(fsts.size.toLong())
            positions.forEach { file.long(it) }
            return file.long(fsts.size.toLong()).toByteArray()
        }

        fun list(vararg fsts: ByteArray): ByteArray {
            val file = FstBytes().int(RuleFile.LIST).int(1)
            fsts.forEach { file.string("rule").bytes(it) }
            return file.string("").toByteArray()
        }
    }
}

class RuleFileTest {
    @get:Rule val folder = TemporaryFolder()

    private fun problem(content: ByteArray, archive: Boolean = true): String? {
        val file = File(folder.root, "rule").apply { writeBytes(content) }
        return runCatching { RuleFile.check(file, archive) }.exceptionOrNull()?.message
    }

    @Test fun refusesEveryFileThatStopsTooEarly() {
        val vector = FstBytes().vector().toByteArray()
        val const = FstBytes().const(aligned = false).toByteArray()
        val files = mapOf(
            "vector" to vector,
            "symbols" to FstBytes().vector(flags = 3, symbols = 2).toByteArray(),
            "const" to const,
            "aligned" to FstBytes().const(aligned = true).toByteArray(),
            "table" to FstBytes.table(vector, const),
            "list" to FstBytes.list(vector, const),
        )
        for ((name, content) in files) {
            assertEquals(name, null, problem(content))
            for (size in content.indices) {
                val expected = if (size < 4) "is not a rule file the engine can read" else "is cut off or damaged"
                assertEquals("$name cut to $size bytes", expected, problem(content.copyOf(size)))
            }
        }
    }

    @Test fun acceptsAnArchiveOnlyAsFar() {
        val fst = FstBytes().vector().toByteArray()
        assertEquals(null, problem(fst, archive = false))
        for (archive in listOf(FstBytes.table(fst), FstBytes.list(fst))) {
            assertEquals("is not a rule file the engine can read", problem(archive, archive = false))
        }
        assertEquals("is not a rule file the engine can read", problem("<html>".toByteArray()))
    }

    @Test fun refusesCountsAndKindsTheEngineCannotUse() {
        val damaged = "is cut off or damaged"
        assertEquals(damaged, problem(FstBytes().vector(states = Long.MAX_VALUE).toByteArray()))
        assertEquals(damaged, problem(FstBytes().int(RuleFile.TABLE).int(1).long(Long.MAX_VALUE).toByteArray()))
        assertEquals(damaged, problem(FstBytes.table(FstBytes().vector().toByteArray()) + ByteArray(8)))
        assertEquals(damaged, problem(FstBytes().vector(version = 1).toByteArray()))
        assertEquals(damaged, problem(FstBytes().vector(states = -2).toByteArray()))
        assertEquals(null, problem(FstBytes().const(aligned = false, first = 1).toByteArray()))
        assertEquals(damaged, problem(FstBytes().const(aligned = false, first = 2).toByteArray()))
        assertEquals(damaged, problem(FstBytes().const(aligned = false, first = -1).toByteArray()))
        // A start or an arc that leads to a state that is not there. -1 is a rule without states.
        assertEquals(null, problem(FstBytes().vector(start = -1).toByteArray()))
        for (start in listOf(-2L, 2L)) assertEquals(damaged, problem(FstBytes().vector(start = start).toByteArray()))
        for (to in listOf(-1, 2)) {
            assertEquals(damaged, problem(FstBytes().vector(to = to).toByteArray()))
            assertEquals(damaged, problem(FstBytes().vector(states = -1, to = to).toByteArray()))
            assertEquals(damaged, problem(FstBytes().const(aligned = true, to = to).toByteArray()))
        }
        // Archives that would lose rules: a wrong position, and an empty name before the end.
        val vector = FstBytes().vector().toByteArray()
        val table = FstBytes.table(vector, vector)
        val second = table.size - 16
        table.copyInto(table, second, second - 8, second)
        assertEquals(damaged, problem(table))
        assertEquals(damaged, problem(FstBytes.list() + FstBytes.list(vector).drop(8)))
        val open = FstBytes().vector(states = -1).toByteArray()
        for (archive in listOf(FstBytes.table(open), FstBytes.list(open))) assertEquals(damaged, problem(archive))
        assertEquals(damaged, problem(FstBytes().vector(type = "v".repeat(101)).toByteArray()))
        // Archives without rules are complete.
        assertEquals(null, problem(FstBytes.table()))
        assertEquals(damaged, problem(FstBytes.table().copyOf(16)))
        assertEquals(null, problem(FstBytes.list()))
        // Written to a pipe: the number of states is not known.
        assertEquals(null, problem(FstBytes().vector(states = -1).toByteArray()))
        assertEquals(
            "has rules of type 'vector' with 'log' arcs, expected vector or const with standard arcs",
            problem(FstBytes().vector(arc = "log").toByteArray()),
        )
    }
}
