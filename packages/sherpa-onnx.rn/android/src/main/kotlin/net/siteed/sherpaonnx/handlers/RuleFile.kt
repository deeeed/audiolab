package net.siteed.sherpaonnx.handlers

import java.io.File
import java.io.RandomAccessFile
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.nio.channels.FileChannel

/**
 * Walks through an OpenFst file or archive the way the engine reads it. The engine ends the app
 * when such a file stops too early, so this finds that first. Mirrors RuleFile.swift.
 */
internal class RuleFile private constructor(private val data: ByteBuffer) {
    private var at = 0L
    private var end = data.limit().toLong()

    private fun check(archive: Boolean) {
        val format = if (end < 4) 0 else int()
        when {
            format == FST -> {
                at = 0
                fst(archived = false)
            }
            archive && format == TABLE -> table()
            archive && format == LIST -> list()
            else -> throw Exception("is not a rule file the engine can read")
        }
    }

    /** Named FSTs, then their count, their positions and the count again. */
    private fun table() {
        ensure(int() == 1)
        at = end - 8
        val count = long()
        ensure(count >= 0 && count <= (end - 24) / 8)
        val index = end - 8 * (count + 1)
        at = index - 8
        ensure(long() == count)
        end = index - 8
        // A cut file can end in zeros, which look like a count of none.
        ensure(count > 0 || end == 8L)
        at = 8
        for (i in 0 until count) {
            ensure(at == data.getLong((index + 8 * i).toInt()))
            name()
            fst(archived = true)
        }
        ensure(at == end)
    }

    /** Named FSTs up to an empty name. */
    private fun list() {
        ensure(int() == 1)
        while (name() > 0) {
            fst(archived = true)
        }
        ensure(at == end)
    }

    private fun fst(archived: Boolean) {
        ensure(int() == FST)
        val type = string()
        val arc = string()
        val version = int()
        val flags = int()
        skip(1, 8) // properties
        val start = long()
        val states = long()
        val arcs = long()
        if (type !in listOf("vector", "const") || arc != "standard") {
            throw Exception("has rules of type '$type' with '$arc' arcs, expected vector or const with standard arcs")
        }
        ensure(version >= if (type == "vector") 2 else 1)
        if (flags and 1 != 0) symbols()
        if (flags and 2 != 0) symbols()
        var last = start // highest state that the start or an arc leads to
        var found = states
        if (type == "const") {
            val aligned = version == 1 || flags and 4 != 0
            if (aligned) align()
            val table = at
            skip(states, 20)
            // The engine follows each state's range of arcs without checking it.
            for (i in 0 until states) {
                val state = (table + 20 * i).toInt()
                val first = data.getInt(state + 4).toLong() and 0xffffffffL
                val count = data.getInt(state + 8).toLong() and 0xffffffffL
                ensure(first + count <= arcs)
            }
            if (aligned) align()
            last = maxOf(last, arcs(arcs))
        } else {
            // A file written to a pipe has -1 states and goes on to its end, so an archive cannot hold one.
            ensure(states >= if (archived) 0 else -1)
            var state = 0L
            while (if (states < 0) at < end else state < states) {
                skip(1, 4)
                last = maxOf(last, arcs(long()))
                state++
            }
            found = state
        }
        ensure(start >= -1 && last < found)
    }

    /** Highest state that the next [count] arcs lead to. */
    private fun arcs(count: Long): Long {
        val from = at
        skip(count, 16)
        var last = -1
        for (i in 0 until count) {
            val state = data.getInt((from + 16 * i + 12).toInt())
            ensure(state >= 0)
            last = maxOf(last, state)
        }
        return last.toLong()
    }

    private fun symbols() {
        skip(1, 4)
        name()
        skip(1, 8)
        for (i in 0 until long()) {
            name()
            skip(1, 8)
        }
    }

    private fun align() {
        at = (at + 15) / 16 * 16
        ensure(at <= end)
    }

    private fun skip(count: Long, size: Int) {
        ensure(count >= 0 && count <= (end - at) / size)
        at += count * size
    }

    private fun int(): Int {
        skip(1, 4)
        return data.getInt((at - 4).toInt())
    }

    private fun long(): Long {
        skip(1, 8)
        return data.getLong((at - 8).toInt())
    }

    /** Skips a text and returns its length. */
    private fun name(): Int {
        val length = maxOf(int(), 0)
        skip(length.toLong(), 1)
        return length
    }

    /** Reads a type. Those are short, and a damaged length could fill the memory. */
    private fun string(): String {
        val length = name()
        ensure(length <= 100)
        val from = at.toInt() - length
        return String(ByteArray(length) { data.get(from + it) })
    }

    private fun ensure(ok: Boolean) {
        if (!ok) throw Exception("is cut off or damaged")
    }

    companion object {
        /** First four bytes of an FST and of the two kinds of archives. */
        const val FST = 2125659606
        const val TABLE = 2125656924
        const val LIST = 5656924

        /** Throws when the engine cannot read [file]. Only a FAR may be an archive. */
        fun check(file: File, archive: Boolean) {
            RandomAccessFile(file, "r").use { opened ->
                if (opened.length() > Int.MAX_VALUE) throw Exception("is larger than 2 GB")
                val data = opened.channel.map(FileChannel.MapMode.READ_ONLY, 0, opened.length())
                RuleFile(data.order(ByteOrder.LITTLE_ENDIAN)).check(archive)
            }
        }
    }
}
