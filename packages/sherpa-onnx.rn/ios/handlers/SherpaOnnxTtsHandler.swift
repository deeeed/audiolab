import Foundation
import AVFoundation
import CSherpaOnnx

// NOTE: toCPointer() is provided by the upstream SherpaOnnx.swift wrapper.

/**
 * SherpaOnnxTtsHandler - Text-to-Speech Handler
 * 
 * Manages Text-to-Speech functionality using Sherpa-ONNX C API.
 * Supports different model types: VITS, Kokoro, Matcha.
 * 
 * This handler mirrors the TtsHandler.kt implementation for Android
 * to ensure feature parity across platforms.
 */
@objc public class SherpaOnnxTtsHandler: NSObject {
    private var tts: OpaquePointer?
    private var isInitialized: Bool = false
    private var needsReferenceAudio = false
    /// Lexicon files of a Kitten model, or nil when another model is loaded.
    private var kittenText: KittenText?
    /// Most models read it from the options of each generation, not from the engine config.
    private var silenceScale: Float = 0.2
    private var sampleRate: Int = 16000
    private var audioPlayer: AVAudioPlayer?
    private var isGenerating: Bool = false
    /// Requests get a number before they are queued, so that a stop reaches the ones made
    /// before it, also those still in the queue, and none made after it.
    private let requestLock = NSLock()
    private var newestRequest = 0
    private var cancelledThrough = 0
    
    @objc public override init() {
        super.init()
    }
    
    deinit {
        cleanupTtsResources()
    }
    
    /**
     * Initialize TTS with configuration
     * 
     * @param config Dictionary containing TTS configuration
     * @return Dictionary with initialization result
     */
    @objc public func initTts(_ config: NSDictionary) -> NSDictionary {
        NSLog("[SherpaOnnxTtsHandler.swift] initTts entered with config: %@", config)

        if tts != nil {
            cleanupTtsResources()
        }

        NSLog("===== TTS INITIALIZATION START =====")
        NSLog("Initializing TTS with config: %@", config)

        do {
            // Create the final TTS config for the C API
            let model = try TtsModels.build(config)
            var cTtsConfig = sherpaOnnxOfflineTtsConfig(
                model: model,
                ruleFsts: try TtsModels.rules(config, "ruleFstsFile"),
                ruleFars: try TtsModels.rules(config, "ruleFarsFile"),
                maxNumSentences: try TtsModels.maxNumSentences(config),
                silenceScale: try TtsModels.silenceScale(config))
            silenceScale = cTtsConfig.silence_scale

            needsReferenceAudio = TtsModels.needsReferenceAudio.contains(config["ttsModelType"] as? String ?? "")
            kittenText = config["ttsModelType"] as? String == "kitten" ? try KittenText(lexicon: String(cString: model.kitten.lexicon)) : nil

            // Log and Create TTS instance
            NSLog("--> Calling SherpaOnnxCreateOfflineTts...")
            tts = SherpaOnnxCreateOfflineTts(&cTtsConfig)
            NSLog("<-- SherpaOnnxCreateOfflineTts returned. Pointer: \(String(describing: tts))")

            if tts == nil {
                throw NSError(domain: "SherpaOnnx", code: 2, userInfo: [NSLocalizedDescriptionKey: "Failed to initialize TTS engine (SherpaOnnxCreateOfflineTts returned nil)"])
            }

            NSLog("--> Calling SherpaOnnxOfflineTtsSampleRate...")
            sampleRate = Int(SherpaOnnxOfflineTtsSampleRate(tts))
            NSLog("<-- SherpaOnnxOfflineTtsSampleRate returned: \(sampleRate)")
            isInitialized = true

            let numSpeakers = Int(SherpaOnnxOfflineTtsNumSpeakers(tts))
            NSLog("TTS initialized successfully! Sample rate: \(sampleRate), numSpeakers: \(numSpeakers)")
            NSLog("===== TTS INITIALIZATION COMPLETE =====")

            return [
                "success": true,
                "sampleRate": sampleRate,
                "numSpeakers": numSpeakers,
                "error": NSNull()
            ]
        } catch {
            NSLog("TTS initialization failed: \(error.localizedDescription)")
             NSLog("===== TTS INITIALIZATION FAILED =====")
            // Ensure cleanup happens on failure
            cleanupTtsResources()
            return [
                "success": false,
                "error": error.localizedDescription
            ]
        }
    }
    
    /**
     * Generate speech from text
     * 
     * @param config Dictionary containing generation parameters
     * @return Dictionary with generation result
     */
    @objc public func generateTts(_ config: NSDictionary, request: Int) -> NSDictionary {
        if tts == nil || !isInitialized {
            return [
                "success": false,
                "error": "TTS not initialized"
            ]
        }
        
        if isGenerating {
            return [
                "success": false,
                "error": "TTS is already generating speech"
            ]
        }
        
        do {
            isGenerating = true
            
            // Extract parameters
            let text = config["text"] as? String ?? ""
            let speakerId = config["speakerId"] as? Int ?? 0
            let speakingRate = Float(config["speakingRate"] as? Double ?? 1.0)
            let playAudio = config["playAudio"] as? Bool ?? true
            let fileNamePrefix = config["fileNamePrefix"] as? String
            // Pre-phonemized input (sherpa-onnx v2.0+); when present it replaces `text`.
            // The engine skips an empty sentence, and with only those it would speak the text.
            var phonemeCodepoints = (config["phonemeCodepoints"] as? [[NSNumber]])?.map { $0.map { $0.int32Value } } ?? []
            if kittenText != nil { phonemeCodepoints.removeAll { $0.isEmpty } }
            
            // Apply custom parameters if provided
            if config["lengthScale"] as? NSNumber != nil { // Use _ to ignore the value
                // Note: Unlike Android, we don't have direct access to modify these parameters 
                // on existing TTS instance. Instead, we'd need to recreate the instance.
                NSLog("lengthScale parameter provided but cannot be applied to existing instance in iOS")
            }
            
            if config["noiseScale"] as? NSNumber != nil { // Use _ to ignore the value
                NSLog("noiseScale parameter provided but cannot be applied to existing instance in iOS")
            }
            
            if config["noiseScaleW"] as? NSNumber != nil { // Use _ to ignore the value
                NSLog("noiseScaleW parameter provided but cannot be applied to existing instance in iOS")
            }
            
            if text.isEmpty && phonemeCodepoints.isEmpty {
                throw NSError(domain: "SherpaOnnx", code: 3, userInfo: [NSLocalizedDescriptionKey: "Text cannot be empty"])
            }
            
            NSLog("Generating TTS for text: '\(text)' with speakerId: \(speakerId), speed: \(speakingRate)")
            
            // Generate speech
            var options = SherpaOnnxGenerationConfigSwift(
                silenceScale: silenceScale, speed: speakingRate, sid: speakerId, phonemeCodepoints: phonemeCodepoints)
            if let numSteps = config["numSteps"] as? NSNumber {
                // The engine takes a 32-bit step count. A JS number can be a fraction or out of range.
                guard let steps = Int32(exactly: numSteps.doubleValue), steps >= 1 else {
                    throw TtsConfigError("numSteps must be a whole number from 1 to \(Int32.max)")
                }
                options.numSteps = Int(steps)
            }
            if let extra = config["extra"] as? [String: String] { options.extra = extra }
            if needsReferenceAudio {
                (options.referenceAudio, options.referenceSampleRate) =
                    try readReferenceAudio(config["referenceAudioFile"] as? String)
            }
            // Create filename
            // Milliseconds, so that two requests do not get the same file.
            let time = Int(Date().timeIntervalSince1970 * 1000)
            let fileName = "\(fileNamePrefix ?? "generated_audio")_\(time)"
            let fileManager = FileManager.default
            let cacheDir = fileManager.urls(for: .cachesDirectory, in: .userDomainMask).first!
            let filePath = cacheDir.appendingPathComponent("\(fileName).wav")
            
            let (numSamples, saved): (Int, Bool)
            do {
                (numSamples, saved) = try generate(text, options, to: filePath, request: request)
                if playAudio { try playAudioFile(filePath: filePath.path, request: request) }
            } catch {
                try? fileManager.removeItem(at: filePath)
                throw error
            }
            
            isGenerating = false
            
            return [
                "success": true,
                "filePath": filePath.path,
                "sampleRate": sampleRate,
                "numSamples": numSamples,
                "samplesLength": numSamples,
                "saved": saved,
                "error": NSNull()
            ]
        } catch {
            isGenerating = false
            NSLog("TTS generation failed: \(error.localizedDescription)")
            return [
                "success": false,
                "error": error.localizedDescription
            ]
        }
    }
    
    /**
     * Stop TTS generation and playback
     * 
     * @return Dictionary with stop result
     */
    @objc public func stopTts() -> NSDictionary {
        NSLog("SherpaOnnxTtsHandler: Stopping TTS generation - isGenerating was: \(isGenerating)")
        
        // Set flag to stop callback-based generation
        isGenerating = false
        
        // Stop audio playback if playing
        if let player = audioPlayer, player.isPlaying {
            NSLog("SherpaOnnxTtsHandler: Stopping audio playback")
            player.stop()
            audioPlayer = nil
        }
        
        // Additional check for TTS instance
        if tts != nil {
            NSLog("SherpaOnnxTtsHandler: TTS instance exists, marking as stopping")
            // Note: The C library doesn't have a direct "stop" function for TTS,
            // but the isGenerating flag should stop any callback-based generation
        }
        
        NSLog("SherpaOnnxTtsHandler: TTS stop completed successfully")
        
        return [
            "stopped": true,
            "message": "TTS stopped successfully"
        ]
    }
    
    /**
     * Release TTS resources
     * 
     * @return Dictionary with release result
     */
    @objc public func releaseTts() -> NSDictionary {
        cleanupTtsResources()
        return ["released": true]
    }
    
    /// Call on the thread of the caller, before the generation is queued.
    @objc public func claimRequest() -> Int {
        requestLock.lock()
        defer { requestLock.unlock() }
        newestRequest += 1
        return newestRequest
    }

    /// Call on the thread of the caller: the queue is busy until the generation ends.
    @objc public func cancelRequests() {
        requestLock.lock()
        defer { requestLock.unlock() }
        cancelledThrough = newestRequest
    }

    // MARK: - Private Helper Methods

    /// Other models are one engine call, which cannot stop halfway.
    private func checkActive(_ request: Int) throws {
        if kittenText == nil { return }
        requestLock.lock()
        defer { requestLock.unlock() }
        if request <= cancelledThrough { throw TtsConfigError("TTS generation was cancelled") }
    }
    
    /// Runs the engine, more than once when the input is too long for one Kitten run, and
    /// writes each part to the WAV file before the next one. Returns the number of samples and,
    /// for other models, whether the file was saved. With Kitten a file that cannot be saved is an error.
    private func generate(_ text: String, _ options: SherpaOnnxGenerationConfigSwift, to filePath: URL, request: Int) throws -> (numSamples: Int, saved: Bool) {
        try checkActive(request)
        var numSamples = 0
        var saved = true
        func save(_ write: () throws -> Void) throws {
            do { try write() } catch {
                if kittenText != nil { throw error }
                NSLog("Error saving audio file: \(error.localizedDescription)")
                saved = false
            }
        }
        let format = AVAudioFormat(standardFormatWithSampleRate: Double(sampleRate), channels: 1)!
        var file: AVAudioFile?
        try save {
            if kittenText != nil {
                try FileManager.default.createDirectory(at: filePath.deletingLastPathComponent(), withIntermediateDirectories: true)
            }
            file = try AVAudioFile(forWriting: filePath, settings: format.settings)
        }
        func run(_ text: String, _ options: SherpaOnnxGenerationConfigSwift) throws {
            try checkActive(request)
            let generationConfig = SherpaOnnxGenerationConfigC(options)
            // NULL when the engine finds nothing to speak.
            guard let audio = withUnsafePointer(to: &generationConfig.cConfig, { configPtr in
                SherpaOnnxOfflineTtsGenerateWithConfig(tts, toCPointer(text), configPtr, nil, nil)
            }) else { return }
            defer { SherpaOnnxDestroyOfflineTtsGeneratedAudio(audio) }
            guard let samples = audio.pointee.samples, audio.pointee.n > 0 else { return }
            let count = AVAudioFrameCount(audio.pointee.n)
            guard let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: count) else {
                throw TtsConfigError("Not enough memory for the speech")
            }
            buffer.frameLength = count
            buffer.floatChannelData![0].update(from: samples, count: Int(count))
            try save { try file?.write(from: buffer) }
            numSamples += Int(count)
        }

        if kittenText != nil, !options.phonemeCodepoints.isEmpty {
            for sentences in try KittenText.split(options.phonemeCodepoints) {
                var part = options
                part.phonemeCodepoints = sentences
                try run(text, part)
            }
        } else if let kittenText {
            for part in try kittenText.split(text, customSentences: KittenText.hasCustomSentences(options.extra)) {
                try run(part, options)
            }
        } else {
            try run(text, options)
        }

        try checkActive(request)
        if numSamples == 0 {
            // Empty audio is what v2.0+ produces when a VITS/Piper, Kokoro or Matcha
            // model has no lexicon.
            throw NSError(domain: "SherpaOnnx", code: 4, userInfo: [NSLocalizedDescriptionKey: "Failed to generate speech. Since sherpa-onnx v2.0 this model may need a lexicon file or phonemeCodepoints."])
        }
        return (numSamples, saved)
    }

    /// Decodes the voice to clone, or says why it cannot be used.
    private func readReferenceAudio(_ path: String?) throws -> ([Float], Int) {
        guard let path, !path.isEmpty else {
            throw TtsConfigError("This model needs referenceAudioFile, the path to a WAV file with the voice to clone")
        }
        guard FileManager.default.fileExists(atPath: path) else {
            throw TtsConfigError("Reference audio file not found: \(path)")
        }
        let wave = SherpaOnnxReadWave(path)
        defer { SherpaOnnxFreeWave(wave) }
        guard let wave, let samples = wave.pointee.samples, wave.pointee.num_samples > 0 else {
            throw TtsConfigError("Could not read reference audio, expected a PCM or float WAV file: \(path)")
        }
        return (Array(UnsafeBufferPointer(start: samples, count: Int(wave.pointee.num_samples))),
                Int(wave.pointee.sample_rate))
    }

    /**
     * Release TTS resources
     */
    private func cleanupTtsResources() {
        isGenerating = false
        
        if let player = audioPlayer, player.isPlaying {
            player.stop()
            audioPlayer = nil
        }
        
        if let ttsPtr = tts {
            SherpaOnnxDestroyOfflineTts(ttsPtr)
            tts = nil
        }
        kittenText = nil
        
        isInitialized = false
    }
    
    /**
     * Play audio file
     * 
     * @param filePath Path to audio file
     * @throws Error if playback fails
     */
    private func playAudioFile(filePath: String, request: Int) throws {
        let url = URL(fileURLWithPath: filePath)
        audioPlayer = try AVAudioPlayer(contentsOf: url)
        audioPlayer?.prepareToPlay()
        try checkActive(request)
        audioPlayer?.play()
    }
}

// NOTE: TTS config builder functions (sherpaOnnxOfflineTtsVitsModelConfig, etc.)
// are now provided by the upstream SherpaOnnx.swift wrapper in prebuilt/swift/sherpa-onnx/.
// Do NOT re-declare them here. 