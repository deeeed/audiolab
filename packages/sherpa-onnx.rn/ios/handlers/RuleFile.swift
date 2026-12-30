import Foundation

/// Walks through an OpenFst file or archive the way the engine reads it. The engine ends the app
/// when such a file stops too early, so this finds that first. Mirrors RuleFile.kt.
struct RuleFile {
    /// First four bytes of an FST and of the two kinds of archives.
    static let fst: Int32 = 2125659606
    static let table: Int32 = 2125656924
    static let list: Int32 = 5656924

    private let data: UnsafeRawBufferPointer
    private var at = 0
    private var end: Int

    /// Throws when the engine cannot read the file. Only a FAR may be an archive.
    static func check(_ path: String, archive: Bool) throws {
        let data = try Data(contentsOf: URL(fileURLWithPath: path), options: .alwaysMapped)
        try data.withUnsafeBytes { bytes in
            var file = RuleFile(data: bytes, end: bytes.count)
            try file.check(archive: archive)
        }
    }

    private init(data: UnsafeRawBufferPointer, end: Int) {
        self.data = data
        self.end = end
    }

    private mutating func check(archive: Bool) throws {
        switch end < 4 ? 0 : try int() {
        case Self.fst:
            at = 0
            try fst(archived: false)
        case Self.table where archive: try table()
        case Self.list where archive: try list()
        default: throw TtsConfigError("is not a rule file the engine can read")
        }
    }

    /// Named FSTs, then their count, their positions and the count again.
    private mutating func table() throws {
        try ensure(int() == 1)
        at = end - 8
        let count = try long()
        try ensure(count >= 0 && count <= (end - 24) / 8)
        let index = end - 8 * (count + 1)
        at = index - 8
        try ensure(long() == count)
        end = index - 8
        // A cut file can end in zeros, which look like a count of none.
        try ensure(count > 0 || end == 8)
        at = 8
        for i in 0..<count {
            try ensure(at == Int(data.loadUnaligned(fromByteOffset: index + 8 * i, as: Int64.self)))
            _ = try name()
            try fst(archived: true)
        }
        try ensure(at == end)
    }

    /// Named FSTs up to an empty name.
    private mutating func list() throws {
        try ensure(int() == 1)
        while try name() > 0 {
            try fst(archived: true)
        }
        try ensure(at == end)
    }

    private mutating func fst(archived: Bool) throws {
        try ensure(int() == Self.fst)
        let type = try string(), arc = try string()
        let version = try int(), flags = try int()
        try skip(1, 8) // properties
        let start = try long()
        let states = try long(), arcs = try long()
        guard ["vector", "const"].contains(type), arc == "standard" else {
            throw TtsConfigError("has rules of type '\(type)' with '\(arc)' arcs, expected vector or const with standard arcs")
        }
        try ensure(version >= (type == "vector" ? 2 : 1))
        if flags & 1 != 0 { try symbols() }
        if flags & 2 != 0 { try symbols() }
        var last = start // highest state that the start or an arc leads to
        var found = states
        if type == "const" {
            let aligned = version == 1 || flags & 4 != 0
            if aligned { try align() }
            let table = at
            try skip(states, 20)
            // The engine follows each state's range of arcs without checking it.
            for i in 0..<states {
                let first = data.loadUnaligned(fromByteOffset: table + 20 * i + 4, as: UInt32.self)
                let count = data.loadUnaligned(fromByteOffset: table + 20 * i + 8, as: UInt32.self)
                try ensure(Int(first) + Int(count) <= arcs)
            }
            if aligned { try align() }
            last = max(last, try self.arcs(arcs))
        } else {
            // A file written to a pipe has -1 states and goes on to its end, so an archive cannot hold one.
            try ensure(states >= (archived ? 0 : -1))
            var state = 0
            while states < 0 ? at < end : state < states {
                try skip(1, 4)
                last = max(last, try self.arcs(long()))
                state += 1
            }
            found = state
        }
        try ensure(start >= -1 && last < found)
    }

    /// Highest state that the next `count` arcs lead to.
    private mutating func arcs(_ count: Int) throws -> Int {
        let from = at
        try skip(count, 16)
        var last: Int32 = -1
        for i in 0..<count {
            let state = data.loadUnaligned(fromByteOffset: from + 16 * i + 12, as: Int32.self)
            try ensure(state >= 0)
            last = max(last, state)
        }
        return Int(last)
    }

    private mutating func symbols() throws {
        try skip(1, 4)
        _ = try name()
        try skip(1, 8)
        var left = try long()
        while left > 0 {
            _ = try name()
            try skip(1, 8)
            left -= 1
        }
    }

    private mutating func align() throws {
        at = (at + 15) / 16 * 16
        try ensure(at <= end)
    }

    private mutating func skip(_ count: Int, _ size: Int) throws {
        try ensure(count >= 0 && count <= (end - at) / size)
        at += count * size
    }

    private mutating func int() throws -> Int32 {
        try skip(1, 4)
        return data.loadUnaligned(fromByteOffset: at - 4, as: Int32.self)
    }

    private mutating func long() throws -> Int {
        try skip(1, 8)
        return Int(data.loadUnaligned(fromByteOffset: at - 8, as: Int64.self))
    }

    /// Skips a text and returns its length.
    private mutating func name() throws -> Int {
        let length = max(Int(try int()), 0)
        try skip(length, 1)
        return length
    }

    /// Reads a type. Those are short, and a damaged length could fill the memory.
    private mutating func string() throws -> String {
        let length = try name()
        try ensure(length <= 100)
        return String(decoding: data[(at - length)..<at], as: UTF8.self)
    }

    private func ensure(_ ok: Bool) throws {
        if !ok { throw TtsConfigError("is cut off or damaged") }
    }
}
