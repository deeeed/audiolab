import Foundation

/// Splits Kitten input that is too long for one model run. Mirrors KittenText.kt.
///
/// The engine joins all sentences of a call into one model input, and the model has 512
/// positions. One token more makes ONNX Runtime throw, which ends the app process. So the
/// tokens are counted here first, never too low, and long input becomes several calls.
enum KittenText {
    static let maxTokens = 512

    /// Kitten 0.8 is made for 400 tokens. Closer to 512 it can drop or repeat words, so
    /// input that has to be split anyway is split to this.
    private static let partTokens = 400

    /// Up to this length no scan of the lexicon is needed: letters are at most 7 tokens each.
    private static let alwaysFits = 50

    /// Start, end and padding around each sentence the engine makes, and a repeated full stop.
    private static let tokensPerSentence = 4

    /// Phonemes per sentence that every Kitten model takes without cutting it in the middle of a word.
    private static let maxPhonemes = 250

    /// Where a text may be cut. A higher value is a better place.
    private enum Cut: Int { case no, punctuation, space, clause, sentence }

    /// The smallest piece of input that is never cut.
    private struct Atom {
        var tokens: Int
        var words = 0
        var marks = 0
        var cut = Cut.no
    }

    /// Texts to generate one after the other. A text that fits comes back unchanged.
    /// `customSentences` is true when the caller changes how the engine makes sentences.
    static func split(_ text: String, lexicon: String, customSentences: Bool = false) throws -> [String] {
        let scalars = Array(text.unicodeScalars)
        if scalars.count <= alwaysFits { return [text] }

        // Words in between separators, and each separator on its own.
        var ranges: [Range<Int>] = []
        var start = 0
        for (i, c) in scalars.enumerated() where isSpace(c) || isMark(c) {
            if start < i { ranges.append(start..<i) }
            ranges.append(i..<(i + 1))
            start = i + 1
        }
        if start < scalars.count { ranges.append(start..<scalars.count) }

        func string(_ range: Range<Int>) -> String {
            var view = String.UnicodeScalarView()
            view.append(contentsOf: scalars[range])
            return String(view)
        }
        let words = ranges.map { isSpace(scalars[$0.lowerBound]) || isMark(scalars[$0.lowerBound]) ? "" : key(string($0)) }
        let tokens = try countTokens(of: words, lexicon: lexicon)

        var beforeSpace = Cut.space
        let atoms = ranges.enumerated().map { i, range -> Atom in
            let c = scalars[range.lowerBound]
            if isSpace(c) {
                if c == "\n" { beforeSpace = .sentence }
                return Atom(tokens: 1, cut: beforeSpace)
            }
            if isMark(c) {
                beforeSpace = isSentenceEnd(c) ? .sentence : .clause
                return Atom(tokens: c == "…" ? 3 : 1, words: isSentenceEnd(c) ? 1 : 0, marks: 1, cut: .punctuation)
            }
            // A closing quote or bracket does not hide the full stop before it.
            if scalars[range].contains(where: { CharacterSet.alphanumerics.contains($0) }) { beforeSpace = .space }
            return Atom(tokens: tokens[i], words: 1)
        }

        // The engine cuts after each mark, joins up to 5 words again and cuts after 20.
        let overhead = { (words: Int, marks: Int) in
            tokensPerSentence * (customSentences ? words + marks + 1 : min(marks, words / 5) + 1 + words / 20)
        }
        if cut(atoms, limit: maxTokens, overhead: overhead).count == 1 && atoms.count > 1 { return [text] }
        return try cut(atoms, limit: partTokens, overhead: overhead).map { part in
            let range = ranges[part.lowerBound].lowerBound..<ranges[part.upperBound - 1].upperBound
            if part.count == 1 && atoms[part.lowerBound].tokens + tokensPerSentence * 3 > maxTokens {
                throw TtsConfigError("Kitten cannot speak a word of more than \(maxTokens) tokens. Put spaces in '\(string(range).prefix(40))...'")
            }
            return string(range)
        }
    }

    /// Phoneme sentences to generate one after the other. Input that fits comes back unchanged.
    static func split(_ sentences: [[Int32]]) -> [[[Int32]]] {
        // Each run of maxPhonemes gets its own start, end and padding.
        func tokens(_ sentence: [Int32]) -> Int {
            let count = sentence.reduce(0) { $0 + phonemeTokens($1) }
            return count + tokensPerSentence * (count / maxPhonemes + 1)
        }
        if sentences.reduce(0, { $0 + tokens($1) }) <= maxTokens { return [sentences] }

        var calls: [[[Int32]]] = []
        var used = partTokens
        for sentence in sentences {
            var beforeSpace = Cut.space
            let atoms = sentence.map { phoneme -> Atom in
                guard let c = Unicode.Scalar(UInt32(bitPattern: phoneme)) else { return Atom(tokens: 1) }
                if isSpace(c) { return Atom(tokens: 1, cut: beforeSpace) }
                beforeSpace = isSentenceEnd(c) ? .sentence : isMark(c) ? .clause : .space
                return Atom(tokens: phonemeTokens(phoneme), cut: isMark(c) ? .punctuation : .no)
            }
            for part in cut(atoms, limit: maxPhonemes, overhead: { _, _ in 0 }) {
                let piece = Array(sentence[part])
                if used + tokens(piece) > partTokens {
                    calls.append([])
                    used = 0
                }
                calls[calls.count - 1].append(piece)
                used += tokens(piece)
            }
        }
        return calls
    }

    /// Fills each part up to `limit` tokens and ends it at the last of the best places to cut.
    private static func cut(_ atoms: [Atom], limit: Int, overhead: (_ words: Int, _ marks: Int) -> Int) -> [Range<Int>] {
        var parts: [Range<Int>] = []
        var start = 0
        while start < atoms.count {
            var (tokens, words, marks) = (0, 0, 0)
            var end = start
            var best = start
            while end < atoms.count {
                let atom = atoms[end]
                tokens += atom.tokens
                words += atom.words
                marks += atom.marks
                if tokens + overhead(words, marks) > limit { break }
                end += 1
                if best == start || atom.cut.rawValue >= atoms[best - 1].cut.rawValue { best = end }
            }
            // One atom over the limit still moves on, as a part of its own.
            let next = end == atoms.count ? end : max(best, start + 1)
            parts.append(start..<next)
            start = next
        }
        return parts
    }

    /// Tokens of each word: its phonemes in the lexicon, or those of its parts between hyphens.
    /// The engine skips a word it does not find.
    private static func countTokens(of words: [String], lexicon: String) throws -> [Int] {
        var found: [String: Int] = [:]
        for word in words where !word.isEmpty {
            found[word] = 0
            for part in word.split(separator: "-") { found[String(part)] = 0 }
        }
        for path in lexicon.split(separator: ",") {
            guard let file = fopen(String(path), "r") else { throw TtsConfigError("Could not read the lexicon: \(path)") }
            defer { fclose(file) }
            var line: UnsafeMutablePointer<CChar>?
            var capacity = 0
            defer { free(line) }
            while getline(&line, &capacity, file) > 0 {
                guard let line else { break }
                // "word || phonemes", or "word phonemes" in older files.
                let separator = strstr(line, "||")
                guard let keyEnd = separator ?? strpbrk(line, " \t") else { continue }
                let entry = String(decoding: UnsafeRawBufferPointer(start: line, count: keyEnd - line), as: UTF8.self)
                let word = key(entry.trimmingCharacters(in: .whitespaces))
                guard let known = found[word] else { continue }
                let phonemes = String(cString: separator.map { $0 + 2 } ?? keyEnd)
                found[word] = max(known, phonemes.unicodeScalars.filter { !isSpace($0) }.count)
            }
        }
        return words.map { word in
            max(found[word] ?? 0, word.split(separator: "-").reduce(0) { $0 + (found[String($1)] ?? 0) })
        }
    }

    /// The engine adds a space after each full stop in phonemes.
    private static func phonemeTokens(_ phoneme: Int32) -> Int { phoneme == 0x2E ? 2 : 1 }

    private static func key(_ word: String) -> String { word.lowercased().precomposedStringWithCanonicalMapping }

    private static func isSpace(_ c: Unicode.Scalar) -> Bool { " \t\n\r\u{0B}\u{0C}".unicodeScalars.contains(c) }

    private static func isMark(_ c: Unicode.Scalar) -> Bool { ",.;:!?，、。！？；：…".unicodeScalars.contains(c) }

    private static func isSentenceEnd(_ c: Unicode.Scalar) -> Bool { ".!?。！？…".unicodeScalars.contains(c) }
}
