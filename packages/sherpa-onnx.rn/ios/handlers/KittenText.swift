import Foundation

/// Splits Kitten input that is too long for one model run. Mirrors KittenText.kt.
///
/// The engine joins all sentences of a call into one model input, and the model has 512
/// positions. One token more makes ONNX Runtime throw, which ends the app process. So the
/// tokens are counted here first, never too low, and long input becomes several calls.
final class KittenText {
    private let lexicon: String

    /// Most phonemes the lexicon gives for one letter of a word. 0 until it was read once.
    private var phonemesPerLetter = 0

    init(lexicon: String) { self.lexicon = lexicon }

    static let maxTokens = 512

    /// Kitten 0.8 is made for 400 tokens. Closer to 512 it can drop or repeat words, so
    /// input that has to be split anyway is split to this.
    private static let partTokens = 400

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
    func split(_ input: String, customSentences: Bool = false) throws -> [String] {
        typealias K = KittenText
        // Every letter as dense as the lexicon gets, and a sentence of its own.
        let letters = K.key(input).unicodeScalars.count
        if phonemesPerLetter > 0, letters * (max(phonemesPerLetter, 3) + K.tokensPerSentence) + K.tokensPerSentence <= K.maxTokens {
            return [input]
        }

        // The engine composes the text first, which can make other separators and words.
        let scalars = Array(input.precomposedStringWithCanonicalMapping.unicodeScalars)
        let ranges = K.pieces(scalars)
        func string(_ range: Range<Int>) -> String { K.string(scalars[range]) }
        let words = ranges.map { K.isWord(scalars[$0.lowerBound]) ? K.key(string($0)) : "" }
        let tokens = try countTokens(of: words)

        var beforeSpace = Cut.space
        let atoms = ranges.enumerated().map { i, range -> Atom in
            let c = scalars[range.lowerBound]
            // The engine looks this space up like a Chinese character.
            if c == "\u{3000}" { return Atom(tokens: tokens[i], words: 1, cut: beforeSpace) }
            if K.isSpace(c) {
                if c == "\n" { beforeSpace = .sentence }
                return Atom(tokens: 1, cut: beforeSpace)
            }
            if K.isMark(c) {
                beforeSpace = K.isSentenceEnd(c) ? .sentence : .clause
                return Atom(tokens: c == "…" ? 3 : 1, words: K.isSentenceEnd(c) || c == "、" ? 1 : 0, marks: 1, cut: .punctuation)
            }
            // A closing quote or bracket does not hide the full stop before it.
            if scalars[range].contains(where: { CharacterSet.alphanumerics.contains($0) }) { beforeSpace = .space }
            return Atom(tokens: tokens[i], words: 1, cut: K.isCjk(c) ? .punctuation : .no)
        }

        // The engine cuts after each mark, joins up to 5 words again and cuts after 20. It
        // goes back to a space or mark for that cut, but two sentences hold at least 20 words.
        let overhead = { (words: Int, marks: Int) in
            K.tokensPerSentence * (customSentences ? words + marks + 1 : min(marks, words / 5) + 1 + words / 10)
        }
        if K.cut(atoms, limit: K.maxTokens, overhead: overhead).count == 1 && atoms.count > 1 { return [input] }
        return try K.cut(atoms, limit: K.partTokens, overhead: overhead).map { part in
            let range = ranges[part.lowerBound].lowerBound..<ranges[part.upperBound - 1].upperBound
            if part.count == 1 && atoms[part.lowerBound].tokens + K.tokensPerSentence * 3 > K.maxTokens {
                throw TtsConfigError("Kitten cannot speak a word of more than \(K.maxTokens) tokens. Put spaces in '\(string(range).prefix(40))...'")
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

    /// Tokens of each word, never too low: its phonemes in the lexicon, or those of its parts
    /// between hyphens. The engine skips a word it does not find. It also finds phrases: each
    /// word of a phrase counts for its share of the phonemes.
    private func countTokens(of words: [String]) throws -> [Int] {
        typealias K = KittenText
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
                // "word || phonemes", or "word phonemes" in older files. Either may be indented.
                let separator = strstr(line, "||")
                let keyStart = line + strspn(line, " \t\n\r\u{0B}\u{0C}")
                guard line[0] != 0x23, let keyEnd = separator ?? strpbrk(keyStart, " \t\n\r\u{0B}\u{0C}"), keyEnd > keyStart else { continue }
                let bytes = UnsafeRawBufferPointer(start: keyStart, count: keyEnd - keyStart)
                let entry = K.key(String(decoding: bytes, as: UTF8.self).trimmingCharacters(in: CharacterSet(charactersIn: " \t\n\r\u{0B}\u{0C}")))
                // One for each character: UTF-8 continues with 10xxxxxx, and only spaces come before "!".
                var phonemes = 0
                var c = separator.map { $0 + 2 } ?? keyEnd
                while c.pointee != 0 {
                    let byte = UInt8(bitPattern: c.pointee)
                    if byte > 0x20 && byte & 0xC0 != 0x80 { phonemes += 1 }
                    c += 1
                }
                if let known = found[entry] { found[entry] = max(known, phonemes) }
                var letters = entry.unicodeScalars.count
                if entry.unicodeScalars.contains(where: { !K.isWord($0) || K.isCjk($0) }) {
                    let scalars = Array(entry.unicodeScalars)
                    let parts = K.pieces(scalars).filter { K.isWord(scalars[$0.lowerBound]) }.map { K.string(scalars[$0]) }
                    letters = parts.reduce(0) { $0 + $1.unicodeScalars.count }
                    for part in parts {
                        if let known = found[part] { found[part] = max(known, K.divideUp(phonemes, parts.count)) }
                    }
                }
                if letters > 0 { phonemesPerLetter = max(phonemesPerLetter, K.divideUp(phonemes, letters)) }
            }
        }
        return words.map { word in
            max(found[word] ?? 0, word.split(separator: "-").reduce(0) { $0 + (found[String($1)] ?? 0) })
        }
    }

    /// Words in between separators, and each separator and each CJK character on its own.
    private static func pieces(_ scalars: [Unicode.Scalar]) -> [Range<Int>] {
        var ranges: [Range<Int>] = []
        var start = 0
        for (i, c) in scalars.enumerated() where !isWord(c) || isCjk(c) {
            if start < i { ranges.append(start..<i) }
            ranges.append(i..<(i + 1))
            start = i + 1
        }
        if start < scalars.count { ranges.append(start..<scalars.count) }
        return ranges
    }

    private static func string(_ scalars: ArraySlice<Unicode.Scalar>) -> String {
        var view = String.UnicodeScalarView()
        view.append(contentsOf: scalars)
        return String(view)
    }

    private static func isWord(_ c: Unicode.Scalar) -> Bool { !isSpace(c) && !isMark(c) }

    /// The characters the engine takes as a word each: IsCJK in its text-utils.cc.
    private static func isCjk(_ c: Unicode.Scalar) -> Bool {
        switch c.value {
        case 0x1100...0x11FF, 0x2E80...0xA4CF, 0xA840...0xD7AF, 0xF900...0xFAFF, 0xFE30...0xFE4F, 0xFF65...0xFFDC, 0x20000...0x2FFFF: return true
        default: return false
        }
    }

    private static func divideUp(_ a: Int, _ b: Int) -> Int { (a + b - 1) / b }

    /// The engine adds a space after each full stop in phonemes.
    private static func phonemeTokens(_ phoneme: Int32) -> Int { phoneme == 0x2E ? 2 : 1 }

    /// The key the engine looks a word up with.
    private static func key(_ word: String) -> String {
        if word.utf8.allSatisfy({ $0 < 0x80 }) { return word.lowercased() }
        var lower = String.UnicodeScalarView()
        for c in word.precomposedStringWithCanonicalMapping.unicodeScalars {
            lower.append(c.properties.lowercaseMapping.unicodeScalars.first ?? c)
        }
        return String(lower).precomposedStringWithCanonicalMapping
    }

    private static func isSpace(_ c: Unicode.Scalar) -> Bool { c == " " || (0x09...0x0D).contains(c.value) }

    private static func isMark(_ c: Unicode.Scalar) -> Bool {
        switch c {
        case ",", ".", ";", ":", "!", "?", "，", "、", "。", "！", "？", "；", "：", "…": return true
        default: return false
        }
    }

    private static func isSentenceEnd(_ c: Unicode.Scalar) -> Bool { ".!?。！？…".unicodeScalars.contains(c) }
}
