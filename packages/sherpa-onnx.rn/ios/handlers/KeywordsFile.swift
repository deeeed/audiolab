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
                } else if !startsWithFloat(text(word.dropFirst())) {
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

    /// The number a word starts with is enough for the engine. It also ends the app on a number that
    /// does not fit in a 32-bit float. Hexadecimal ones are refused.
    private static func startsWithFloat(_ text: String) -> Bool {
        let options: String.CompareOptions = [.regularExpression, .caseInsensitive]
        guard let found = text.range(
            of: "^[+-]?(?!0x)([0-9]+\\.?[0-9]*|\\.[0-9]+)(e[+-]?[0-9]+)?", options: options) else {
            return text.range(of: "^[+-]?(inf|nan)", options: options) != nil
        }
        let number = text[found].lowercased()
        let value = abs(strtof(number, nil))
        if value >= Float.leastNormalMagnitude { return value.isFinite }
        return !number.prefix { $0 != "e" }.contains { ("1"..."9").contains($0) }
    }

    /// The words of each line, split at the whitespace the engine splits at.
    private static func lines(_ path: String) throws -> [[Word]] {
        [UInt8](try Data(contentsOf: URL(fileURLWithPath: path)))
            .split(separator: 0x0a, omittingEmptySubsequences: false)
            .map { $0.split { $0 == 0x20 || (0x09...0x0d).contains($0) } }
    }

    private static func text(_ word: Word) -> String { String(decoding: word, as: UTF8.self) }
}
