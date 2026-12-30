import Foundation

struct TtsConfigError: LocalizedError {
    let errorDescription: String?
    init(_ message: String) { errorDescription = message }
}

/// Finds the files named in a TTS config. Every model goes through this, so a builder in
/// TtsModels only says which config keys it needs. Mirrors TtsModelFiles.kt.
///
/// The files are in modelDir itself or in the subdirectory left by an extracted archive,
/// whichever holds the file named by `anchorKey`.
struct TtsModelFiles {
    private static let defaultNames = ["modelFile": "model.onnx", "tokensFile": "tokens.txt"]

    private let config: NSDictionary
    private let modelDir: String
    private let baseDir: String

    init(config: NSDictionary, anchorKey: String = "modelFile") throws {
        guard let modelDir = Self.name(config, "modelDir") else {
            throw TtsConfigError("Missing or empty modelDir parameter")
        }
        let name = try Self.requiredName(config, anchorKey)
        let children = (try? FileManager.default.contentsOfDirectory(atPath: modelDir)) ?? []
        let candidates = [modelDir] + children.map { "\(modelDir)/\($0)" }
        guard let found = candidates.first(where: { FileManager.default.fileExists(atPath: "\($0)/\(name)") }) else {
            throw TtsConfigError("\(anchorKey) '\(name)' not found in '\(modelDir)' or its immediate subdirectories")
        }
        self.config = config
        self.modelDir = modelDir
        self.baseDir = found
    }

    func has(_ key: String) -> Bool { Self.name(config, key) != nil }

    /// Path of a file the model cannot run without.
    func required(_ key: String) throws -> String {
        try existing(key, Self.requiredName(config, key))
    }

    /// Path of a file, or "" when the config has none. A named file that is missing is an error.
    func optional(_ key: String) throws -> String { has(key) ? try required(key) : "" }

    /// Paths of the files in a comma-separated list, or "" when the config has none.
    /// A named file that is missing is an error.
    func optionalList(_ key: String) throws -> String {
        guard let names = Self.name(config, key) else { return "" }
        return try names.split(separator: ",")
            .map { try existing(key, $0.trimmingCharacters(in: .whitespaces)) }
            .joined(separator: ",")
    }

    /// First four bytes of an OpenFst file.
    static let fst: UInt32 = 2125659606
    /// First four bytes of the FAR archive formats: a table, a list or a single FST.
    static let far: Set<UInt32> = [2125656924, 5656924, fst]

    /// Paths of text rules: like optionalList, but a file can also be in modelDir or have an
    /// absolute path. The engine crashes on a file that is not an FST and ignores one that is
    /// not a FAR, so a file must start with one of `formats`. It runs a path that ends in | as a
    /// command, reads one that ends in :1 from that byte and splits at commas, so those are refused.
    func rules(_ key: String, formats: Set<UInt32>) throws -> String {
        guard let names = Self.name(config, key) else { return "" }
        return try names.split(separator: ",").map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }
            .map { name in
                var path = name.hasPrefix("/") ? name : "\(modelDir)/\(name)"
                if !FileManager.default.fileExists(atPath: path) { path = try existing(key, name) }
                if path.range(of: "[|,]|:[0-9]+$", options: .regularExpression) != nil {
                    throw TtsConfigError("\(key) '\(path)' is a path the engine cannot open")
                }
                let file = try FileHandle(forReadingFrom: URL(fileURLWithPath: path))
                defer { try? file.close() }
                let start = [UInt8](try file.read(upToCount: 4) ?? Data())
                guard start.count == 4, formats.contains(start.reversed().reduce(0) { $0 << 8 | UInt32($1) }) else {
                    throw TtsConfigError("\(key) '\(name)' is not a rule file the engine can read")
                }
                return path
            }
            .joined(separator: ",")
    }

    /// Path of a directory, not checked, or "" when the config has none.
    func directory(_ key: String) -> String {
        guard let name = Self.name(config, key) else { return "" }
        return name.hasPrefix("/") ? name : "\(baseDir)/\(name)"
    }

    private func existing(_ key: String, _ name: String) throws -> String {
        let path = "\(baseDir)/\(name)"
        guard FileManager.default.fileExists(atPath: path) else {
            throw TtsConfigError("\(key) '\(name)' not found in '\(baseDir)'")
        }
        return path
    }

    private static func requiredName(_ config: NSDictionary, _ key: String) throws -> String {
        guard let name = name(config, key) else { throw TtsConfigError("\(key) is missing from the TTS config") }
        return name
    }

    private static func name(_ config: NSDictionary, _ key: String) -> String? {
        guard let value = config[key] as? String ?? defaultNames[key], !value.isEmpty else { return nil }
        return value
    }
}
