import Foundation

/// Finds what the engine cannot read in a keywords file. The engine ends the app on it. Mirrors
/// KeywordsFile.kt and keywordsFile.ts.
enum KeywordsFile {
    /// Compared as bytes, because Swift treats some different texts as equal.
    private typealias Word = ArraySlice<UInt8>

    /// Says what is wrong, or returns nil when the engine can read the file.
    static func problem(keywords: String, tokens: String) throws -> String? {
        let known = Set(try lines(tokens).filter { $0.count > 1 }.map { $0[0] })
        for (index, line) in try lines(keywords).enumerated() {
            for word in line where !known.contains(word) && word.first != UInt8(ascii: "@") {
                let problem: String
                if word.first != UInt8(ascii: ":") && word.first != UInt8(ascii: "#") {
                    problem = "which is not in \((tokens as NSString).lastPathComponent)"
                } else if text(word.dropFirst()).range(
                    // The number a word starts with is enough for the engine.
                    of: "^[+-]?([0-9]|\\.[0-9]|inf|nan)", options: [.regularExpression, .caseInsensitive]) == nil {
                    problem = "which needs a number after '\(text(word.prefix(1)))'"
                } else {
                    continue
                }
                let name = (keywords as NSString).lastPathComponent
                return "Line \(index + 1) of \(name) has '\(text(word))', \(problem): \(line.map(text).joined(separator: " "))"
            }
        }
        return nil
    }

    /// The words of each line, split at the whitespace the engine splits at.
    private static func lines(_ path: String) throws -> [[Word]] {
        [UInt8](try Data(contentsOf: URL(fileURLWithPath: path)))
            .split(separator: 0x0a, omittingEmptySubsequences: false)
            .map { $0.split { $0 == 0x20 || (0x09...0x0d).contains($0) } }
    }

    private static func text(_ word: Word) -> String { String(decoding: word, as: UTF8.self) }
}
