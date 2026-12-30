import Foundation

/// Splits Kitten input that is too long for one model run. Mirrors KittenText.kt.
///
/// The engine joins all sentences of a call into one model input, and the model has 512
/// positions. One token more makes ONNX Runtime throw, which ends the app process. So the
/// tokens are counted here first, never too low, and long input becomes several calls.
final class KittenText {
    /// The lexicon, read once like the engine does, so that a file changed later does not
    /// matter. It has the hash of each key and its number of phonemes.
    private var entries: [UInt64: Int] = [:]

    /// Most phonemes the lexicon gives for one letter of a word.
    private var phonemesPerLetter = 1
    /// Set when the last file has no entries. The engine then no longer finds whole words, only the parts between hyphens.
    private var lastFileIsEmpty = false
    /// Set when a key has a letter newer than this system. The engine can find it for a letter that is not new.
    private var hasNewKeys = false
    /// Set when a phrase has a letter that is not ASCII, so a new letter in the text can change what its neighbours say.
    private var hasNonAsciiPhrases = false
    /// Phonemes of the phrases, by the hash of each with the spaces it has in the lexicon.
    private var exactPhrases: [UInt64: Int] = [:]

    /// Words and marks in the longest phrase of the lexicon.
    private var longestPhrase = 1

    init(lexicon: String) throws {
        typealias K = KittenText
        var phrases: [String: (hash: UInt64, phonemes: Int)] = [:]
        let spaces = CharacterSet(charactersIn: " \t\n\r\u{0B}\u{0C}")
        for path in lexicon.split(separator: ",") {
            guard let file = fopen(String(path), "r") else { throw TtsConfigError("Could not read the lexicon: \(path)") }
            defer { fclose(file) }
            lastFileIsEmpty = true
            var line: UnsafeMutablePointer<CChar>?
            var capacity = 0
            defer { free(line) }
            while case let length = getline(&line, &capacity, file), length > 0 {
                guard let line else { break }
                // To the engine NUL ends a word but not its phonemes. No good lexicon has one.
                if memchr(line, 0, length) != nil { throw TtsConfigError("The lexicon is not a text file: \(path)") }
                // "word || phonemes", or "word phonemes" in older files. Either may be indented.
                let separator = strstr(line, "||")
                let keyStart = line + strspn(line, " \t\n\r\u{0B}\u{0C}")
                guard line[0] != 0x23, let keyEnd = separator ?? strpbrk(keyStart, " \t\n\r\u{0B}\u{0C}"), keyEnd > keyStart else { continue }
                // One for each character: UTF-8 continues with 10xxxxxx, and only spaces come before "!".
                var phonemes = 0
                var c = separator.map { $0 + 2 } ?? keyEnd
                while c.pointee != 0 {
                    let byte = UInt8(bitPattern: c.pointee)
                    if byte > 0x20 && byte & 0xC0 != 0x80 { phonemes += 1 }
                    c += 1
                }
                guard phonemes > 0 else { continue }
                lastFileIsEmpty = false
                // Any more do not fit either, and sums stay small.
                phonemes = min(phonemes, K.maxTokens * 2)
                let bytes = UnsafeRawBufferPointer(start: keyStart, count: keyEnd - keyStart)
                var entry = K.key(String(decoding: bytes, as: UTF8.self).trimmingCharacters(in: spaces))
                var letters = entry.unicodeScalars.count
                if K.hasNewLetters(entry) { hasNewKeys = true }
                if entry.unicodeScalars.contains(where: { !K.isWord($0) || K.isCjk($0) }) {
                    if entry.utf8.contains(where: { $0 >= 0x80 }) { hasNonAsciiPhrases = true }
                    let scalars = Array(entry.unicodeScalars)
                    // The engine drops some spaces of the text, so a phrase is compared without its spaces.
                    let parts = K.pieces(scalars).filter { !K.isSpace(scalars[$0.lowerBound]) }
                    // The engine joins words with one space and makes each space of the text a word, except between CJK characters.
                    let canMatch = zip(parts, parts.dropFirst()).allSatisfy { a, b in
                        let spaces = b.lowerBound - a.upperBound
                        return spaces % 2 == 1 || spaces == 0 && K.isCjk(scalars[a.lowerBound]) && K.isCjk(scalars[b.lowerBound])
                    }
                    // It changes other marks to these in the text, but not in the lexicon.
                    if !canMatch || parts.contains(where: { K.isMark(scalars[$0.lowerBound]) && !",.;!?".unicodeScalars.contains(scalars[$0.lowerBound]) }) { continue }
                    letters = parts.reduce(0) { $0 + (K.isWord(scalars[$1.lowerBound]) ? $1.count : 0) }
                    longestPhrase = max(longestPhrase, parts.count)
                    let phrase = entry
                    entry = parts.map { K.isWord(scalars[$0.lowerBound]) ? K.string(scalars[$0]) : K.engineMark(scalars[$0.lowerBound]) }
                        .joined(separator: " ")
                    phrases[phrase] = (K.hash(entry), phonemes)
                } else {
                    // The last entry of a word counts.
                    entries[K.hash(entry)] = phonemes
                }
                if letters > 0 { phonemesPerLetter = max(phonemesPerLetter, K.divideUp(phonemes, letters)) }
            }
        }
        // Phrases that differ in spaces are different to the engine. The longest counts.
        for (hash, phonemes) in phrases.values { entries[hash] = max(phonemes, entries[hash] ?? 0) }
        for (phrase, entry) in phrases { exactPhrases[K.hash(phrase)] = entry.phonemes }
    }

    static let maxTokens = 512

    /// The `extra` options that change how the engine makes sentences, and their defaults.
    private static let sentenceOptions = ["min_words_in_sentence": "5", "max_words_in_sentence": "20"]

    static func hasCustomSentences(_ extra: [String: Any]) -> Bool {
        sentenceOptions.contains { name, value in "\(extra[name] ?? value)" != value }
    }

    /// Kitten 0.8 is made for 400 tokens. Closer to 512 it can drop or repeat words, so
    /// input that has to be split anyway is split to this.
    private static let partTokens = 400

    /// Start, end and padding around each sentence the engine makes, and a repeated full stop.
    private static let tokensPerSentence = 4

    /// Phonemes per sentence that every Kitten model takes without cutting it in the middle of a word.
    /// Some models take more, but this code cannot read which. So about 500 phonemes without a space can be
    /// refused although they fit: a wrong guess crashes the app.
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
    func split(_ raw: String, customSentences: Bool = false) throws -> [String] {
        typealias K = KittenText
        // To the engine two of these are a space in some places and part of a word in others. NUL ends the text.
        let input = K.string(raw.unicodeScalars.map { $0 == "\u{0B}" || $0 == "\u{0C}" || $0 == "\0" ? " " : $0 }[...])
        // Every letter as dense as the lexicon gets, and a sentence of its own.
        let letters = K.key(input).unicodeScalars.count
        if letters * (max(phonemesPerLetter, 3) + K.tokensPerSentence) + K.tokensPerSentence <= K.maxTokens {
            return [input]
        }

        // The engine composes the text first, which can make other separators and words.
        let scalars = Array(input.precomposedStringWithCanonicalMapping.unicodeScalars)
        let ranges = K.pieces(scalars)
        func string(_ range: Range<Int>) -> String { K.string(scalars[range]) }
        let (tokens, last, inside) = countTokens(scalars, ranges)

        var beforeSpace = Cut.space
        let pieces = ranges.enumerated().map { i, range -> Atom in
            let c = scalars[range.lowerBound]
            // The engine looks this space up like a Chinese character.
            if c == "\u{3000}" { return Atom(tokens: tokens[i], words: 1, cut: beforeSpace) }
            if K.isSpace(c) {
                if c == "\n" { beforeSpace = .sentence }
                return Atom(tokens: 1, cut: beforeSpace)
            }
            if K.isMark(c) {
                beforeSpace = K.isSentenceEnd(c) ? .sentence : .clause
                return Atom(tokens: c == "…" ? 3 : 1, words: K.isSentenceEnd(c) || c == "、" ? 1 : 0, marks: 1,
                            // A full stop can be part of a number or a name, but a full-width one cannot.
                            cut: c.value < 0x80 ? .punctuation : beforeSpace)
            }
            // A closing quote or bracket does not hide the full stop before it.
            if scalars[range].contains(where: { CharacterSet.alphanumerics.contains($0) }) { beforeSpace = .space }
            return Atom(tokens: tokens[i], words: 1, cut: K.isCjk(c) ? .punctuation : .no)
        }

        // A phrase of the lexicon stays in one part.
        let starts = Array(sequence(first: 0) { last[$0] + 1 < pieces.count ? last[$0] + 1 : nil }.prefix(pieces.count))
        let atoms = starts.map { start -> Atom in
            let phrase = pieces[start...last[start]]
            return Atom(tokens: phrase.reduce(0) { $0 + $1.tokens }, words: phrase.reduce(0) { $0 + $1.words },
                        marks: phrase.reduce(0) { $0 + $1.marks }, cut: inside[last[start]] ? .no : pieces[last[start]].cut)
        }

        // The engine cuts after each mark, joins up to 5 words again and cuts after 20. It
        // goes back to a space or mark for that cut, but two sentences hold at least 20 words.
        let overhead = { (words: Int, marks: Int) in
            K.tokensPerSentence * (customSentences ? words + marks + 1 : min(marks, words / 5) + 1 + words / 10)
        }
        if K.cut(atoms, limit: K.maxTokens, overhead: overhead).count == 1 && atoms.count > 1 { return [input] }
        return try K.cut(atoms, limit: K.partTokens, overhead: overhead).map { part in
            let range = ranges[starts[part.lowerBound]].lowerBound..<ranges[last[starts[part.upperBound - 1]]].upperBound
            let atom = atoms[part.lowerBound]
            if part.count == 1 && atom.tokens + overhead(atom.words, atom.marks) > K.maxTokens {
                throw K.tooLong(string(range))
            }
            return string(range)
        }
    }

    /// Phoneme sentences to generate one after the other. Input that fits comes back unchanged.
    static func split(_ sentences: [[Int32]]) throws -> [[[Int32]]] {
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
            // A number that is no character is part of a word.
            let scalars = sentence.map { Unicode.Scalar(UInt32(bitPattern: $0)) ?? "\u{FFFD}" }
            let ranges = pieces(scalars, cjk: false)
            let atoms = ranges.map { range -> Atom in
                let c = scalars[range.lowerBound]
                if isSpace(c) { return Atom(tokens: 1, cut: beforeSpace) }
                beforeSpace = isSentenceEnd(c) ? .sentence : isMark(c) ? .clause : .space
                return Atom(tokens: sentence[range].reduce(0) { $0 + phonemeTokens($1) }, cut: isMark(c) ? .punctuation : .no)
            }
            for part in cut(atoms, limit: maxPhonemes, overhead: { _, _ in 0 }) {
                let piece = Array(sentence[ranges[part.lowerBound].lowerBound..<ranges[part.upperBound - 1].upperBound])
                if tokens(piece) > maxTokens { throw tooLong(string(scalars[ranges[part.lowerBound]])) }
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

    private static func tooLong(_ word: String) -> TtsConfigError {
        TtsConfigError("Kitten cannot speak a word of more than \(maxTokens) tokens. Put spaces in '\(word.prefix(40))...'")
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

    /// The phonemes the lexicon has for `key`, or 0.
    private func phonemes(_ key: String) -> Int { entries[KittenText.hash(key)] ?? 0 }

    /// Tokens of each word, never too low: its phonemes in the lexicon, or else those of its
    /// parts between hyphens. The engine skips a word it does not find. It also finds phrases: each
    /// word of a phrase counts for at least its share, and for its own phonemes, because the
    /// engine can end a sentence inside the phrase and compares its spaces. A phrase whose words do
    /// not fit is refused even if the phrase would: a wrong guess crashes the app. `last` is the
    /// last piece of the phrase that starts at a piece, or the piece itself. A cut after a piece that
    /// is `inside` another phrase is the last choice: the engine can use that phrase instead.
    private func countTokens(_ scalars: [Unicode.Scalar], _ ranges: [Range<Int>]) -> (tokens: [Int], last: [Int], inside: [Bool]) {
        typealias K = KittenText
        let words = ranges.map { K.isWord(scalars[$0.lowerBound]) ? K.key(K.string(scalars[$0])) : "" }
        let allCanHide = hasNewKeys || hasNonAsciiPhrases && words.contains(where: K.hasNewLetters)
        var tokens = words.map { word -> Int in
            let exact = word.isEmpty ? 0 : phonemes(word)
            let known = exact > 0 && !lastFileIsEmpty ? exact
                : max(exact, word.unicodeScalars.split(separator: "-").reduce(0) { $0 + phonemes(String($1)) })
            // Letters newer than this system have no lower case here, but the engine can know them.
            let isNew = allCanHide || K.hasNewLetters(word)
            return isNew ? max(known, word.unicodeScalars.count * phonemesPerLetter) : known
        }
        var last = Array(words.indices)
        var inside = words.map { _ in false }
        var next = 0
        for start in words.indices where !words[start].isEmpty {
            var phrase = words[start]
            var exact = phrase
            var hasMark = false
            var pieces = 1
            var count = 1
            var i = start + 1
            var end = start
            while pieces < longestPhrase && i < words.count {
                defer { i += 1 }
                let c = scalars[ranges[i].lowerBound]
                if K.isSpace(c) {
                    exact += "  "
                    continue
                }
                if words[i].isEmpty { hasMark = true } else {
                    count += 1
                    let joined = K.isCjk(exact.unicodeScalars.last!) && K.isCjk(words[i].unicodeScalars.first!)
                    exact += (joined ? "" : " ") + words[i]
                }
                // Three full stops for "…", and a phrase can end at each of them.
                for piece in words[i].isEmpty ? K.engineMark(c).components(separatedBy: " ") : [words[i]] {
                    phrase += " " + piece
                    pieces += 1
                    // The engine drops spaces next to a mark, and no others.
                    let phonemes = hasMark ? phonemes(phrase) : exactPhrases[K.hash(exact)] ?? 0
                    if phonemes == 0 { continue }
                    for word in start...i where !words[word].isEmpty { tokens[word] = max(tokens[word], K.divideUp(phonemes, count)) }
                    end = i
                }
            }
            // The engine takes the longest phrase and goes on after it.
            if start >= next { last[start] = end }
            for piece in start..<end { inside[piece] = true }
            next = max(next, last[start] + 1)
        }
        return (tokens, last, inside)
    }

    /// Words in between separators, and each separator and, with `cjk`, each CJK character on its own.
    private static func pieces(_ scalars: [Unicode.Scalar], cjk: Bool = true) -> [Range<Int>] {
        var ranges: [Range<Int>] = []
        var start = 0
        for (i, c) in scalars.enumerated() where !isWord(c) || cjk && isCjk(c) {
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

    private static func hasNewLetters(_ word: String) -> Bool {
        if word.utf8.allSatisfy({ $0 < 0x80 }) { return false }
        return word.unicodeScalars.contains { $0.properties.generalCategory == .unassigned }
    }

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

    /// What the engine makes of a mark before it looks for phrases.
    private static func engineMark(_ c: Unicode.Scalar) -> String {
        switch c {
        case ",", "，", "、", ":", "：": return ","
        case "…": return ". . ."
        case ";", "；": return ";"
        case "!", "！": return "!"
        case "?", "？": return "?"
        default: return "."
        }
    }

    /// FNV-1a.
    private static func hash(_ key: String) -> UInt64 {
        var hash: UInt64 = 0xCBF29CE484222325
        for byte in key.utf8 { hash = (hash ^ UInt64(byte)) &* 0x100000001B3 }
        return hash
    }

    private static func isSentenceEnd(_ c: Unicode.Scalar) -> Bool { ".!?。！？…".unicodeScalars.contains(c) }
}
