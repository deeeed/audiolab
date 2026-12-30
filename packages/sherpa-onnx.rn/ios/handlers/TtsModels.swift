import Foundation
import CSherpaOnnx

/// Turns the JS config into the engine config. To add a model, write its builder and add it
/// to `build`; TtsModelFiles does the file lookup and names whatever is missing.
enum TtsModels {
    /// Models that copy the voice in referenceAudioFile and cannot speak without it.
    static let needsReferenceAudio: Set<String> = ["pocket"]
    /// Models that can speak several sentences in one run. Kokoro crashes on -1.
    private static let runsSentencesTogether: Set<String> = ["vits", "matcha"]

    static func build(_ config: NSDictionary) throws -> SherpaOnnxOfflineTtsModelConfig {
        let type = config["ttsModelType"] as? String ?? "vits"
        var model: SherpaOnnxOfflineTtsModelConfig
        switch type {
        case "vits": model = try vits(TtsModelFiles(config: config), config)
        case "matcha": model = try matcha(TtsModelFiles(config: config), config)
        case "kokoro": model = try kokoro(TtsModelFiles(config: config), config)
        case "kitten": model = try kitten(TtsModelFiles(config: config))
        case "pocket": model = try pocket(TtsModelFiles(config: config, anchorKey: "lmMainFile"))
        default: throw TtsConfigError("Unsupported model type: \(type)")
        }
        model.num_threads = (config["numThreads"] as? NSNumber)?.int32Value ?? 1
        model.debug = (config["debug"] as? Bool ?? false) ? 1 : 0
        return model
    }

    /// Paths of the text rules in ruleFstsFile or ruleFarsFile, which say how to read numbers and dates.
    static func rules(_ config: NSDictionary, _ key: String) throws -> String {
        guard let names = config[key] as? String, !names.isEmpty else { return "" }
        return try TtsModelFiles(config: config)
            .rules(key, archive: key == "ruleFarsFile")
    }

    /// Nil when the option is not set. A string or a boolean is an error, as on Android.
    private static func number(_ config: NSDictionary, _ key: String) throws -> Double? {
        guard let value = config[key] else { return nil }
        guard let number = value as? NSNumber, CFGetTypeID(number) != CFBooleanGetTypeID() else {
            throw TtsConfigError("\(key) must be a number")
        }
        return number.doubleValue
    }

    /// Sentences per engine run, -1 for all. The engine crashes on a very large number.
    static func maxNumSentences(_ config: NSDictionary) throws -> Int {
        guard let value = try number(config, "maxNumSentences") else { return 1 }
        guard value == -1 || (value >= 1 && value <= 10_000 && value == value.rounded()) else {
            throw TtsConfigError("maxNumSentences must be -1 or a whole number from 1 to 10000")
        }
        return runsSentencesTogether.contains(config["ttsModelType"] as? String ?? "vits") ? Int(value) : 1
    }

    /// How much of each pause is kept, in the range the engine accepts.
    static func silenceScale(_ config: NSDictionary) throws -> Float {
        guard let value = try number(config, "silenceScale") else { return 0.2 }
        guard value >= 0.01, value <= 10 else { throw TtsConfigError("silenceScale must be from 0.01 to 10") }
        return Float(value)
    }

    private static func vits(_ files: TtsModelFiles, _ config: NSDictionary) throws -> SherpaOnnxOfflineTtsModelConfig {
        sherpaOnnxOfflineTtsModelConfig(vits: sherpaOnnxOfflineTtsVitsModelConfig(
            model: try files.required("modelFile"),
            lexicon: try files.optionalList("lexiconFile"),
            tokens: try files.required("tokensFile"),
            dataDir: files.directory("dataDir"),
            noiseScale: noise(config, "noiseScale") ?? 0.667,
            noiseScaleW: noise(config, "noiseScaleW") ?? 0.8,
            lengthScale: float(config, "lengthScale") ?? 1.0
        ))
    }

    private static func matcha(_ files: TtsModelFiles, _ config: NSDictionary) throws -> SherpaOnnxOfflineTtsModelConfig {
        sherpaOnnxOfflineTtsModelConfig(matcha: sherpaOnnxOfflineTtsMatchaModelConfig(
            acousticModel: try files.required("modelFile"),
            // Some models have a built-in vocoder. voicesFile is the old name of vocoderFile.
            vocoder: try files.optional(files.has("vocoderFile") ? "vocoderFile" : "voicesFile"),
            lexicon: try files.optionalList("lexiconFile"),
            tokens: try files.required("tokensFile"),
            dataDir: files.directory("dataDir"),
            noiseScale: noise(config, "noiseScale") ?? 0.667,
            lengthScale: float(config, "lengthScale") ?? 1.0
        ))
    }

    private static func kokoro(_ files: TtsModelFiles, _ config: NSDictionary) throws -> SherpaOnnxOfflineTtsModelConfig {
        sherpaOnnxOfflineTtsModelConfig(kokoro: sherpaOnnxOfflineTtsKokoroModelConfig(
            model: try files.required("modelFile"),
            voices: try files.voices("voicesFile"),
            tokens: try files.required("tokensFile"),
            dataDir: files.directory("dataDir"),
            lengthScale: float(config, "lengthScale") ?? 1.0,
            lexicon: try files.optionalList("lexiconFile"),
            lang: config["lang"] as? String ?? ""
        ))
    }

    private static func kitten(_ files: TtsModelFiles) throws -> SherpaOnnxOfflineTtsModelConfig {
        sherpaOnnxOfflineTtsModelConfig(kitten: sherpaOnnxOfflineTtsKittenModelConfig(
            model: try files.required("modelFile"),
            voices: try files.voices("voicesFile"),
            tokens: try files.required("tokensFile"),
            lexicon: try files.optionalList("lexiconFile")
        ))
    }

    private static func pocket(_ files: TtsModelFiles) throws -> SherpaOnnxOfflineTtsModelConfig {
        sherpaOnnxOfflineTtsModelConfig(pocket: sherpaOnnxOfflineTtsPocketModelConfig(
            lmFlow: try files.required("lmFlowFile"),
            lmMain: try files.required("lmMainFile"),
            encoder: try files.required("encoderFile"),
            decoder: try files.required("decoderFile"),
            textConditioner: try files.required("textConditionerFile"),
            vocabJson: try files.required("vocabFile"),
            tokenScoresJson: try files.required("tokenScoresFile")
        ))
    }

    // `as? Float` on the bridge's double-backed NSNumber returns nil unless the value is
    // exactly representable as Float32 (Swift SE-0170), so convert explicitly.
    /// The C API reads 0 as "not set" and uses its default, so 0 becomes a value too small to hear.
    private static func noise(_ config: NSDictionary, _ key: String) -> Float? {
        float(config, key).map { $0 == 0 ? 1e-6 : $0 }
    }

    private static func float(_ config: NSDictionary, _ key: String) -> Float? {
        (config[key] as? NSNumber)?.floatValue
    }
}
