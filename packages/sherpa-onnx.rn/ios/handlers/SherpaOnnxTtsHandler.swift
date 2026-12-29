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
    private var kittenLexicon: String?
    private var sampleRate: Int = 16000
    private var audioPlayer: AVAudioPlayer?
    private var isGenerating: Bool = false
    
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
            var cTtsConfig = sherpaOnnxOfflineTtsConfig(model: model)

            needsReferenceAudio = TtsModels.needsReferenceAudio.contains(config["ttsModelType"] as? String ?? "")
            kittenLexicon = config["ttsModelType"] as? String == "kitten" ? String(cString: model.kitten.lexicon) : nil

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
    @objc public func generateTts(_ config: NSDictionary) -> NSDictionary {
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
            let phonemeCodepoints = (config["phonemeCodepoints"] as? [[NSNumber]])?.map { $0.map { $0.int32Value } } ?? []
            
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
                speed: speakingRate, sid: speakerId, phonemeCodepoints: phonemeCodepoints)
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
            let samples = try generate(text, options)
            let numSamples = samples.count
            
            // Create filename
            let fileName = fileNamePrefix != nil ? "\(fileNamePrefix!)_\(Int(Date().timeIntervalSince1970))" : "generated_audio_\(Int(Date().timeIntervalSince1970))"
            let fileManager = FileManager.default
            let cacheDir = fileManager.urls(for: .cachesDirectory, in: .userDomainMask).first!
            let filePath = cacheDir.appendingPathComponent("\(fileName).wav")
            
            // Save audio to file
            let saved = saveAudioToFile(samples, numSamples: numSamples, sampleRate: sampleRate, filePath: filePath)
            
            if playAudio {
                // Play audio
                try playAudioFile(filePath: filePath.path)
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
    
    // MARK: - Private Helper Methods
    
    /// Runs the engine, more than once when the input is too long for one Kitten run.
    private func generate(_ text: String, _ options: SherpaOnnxGenerationConfigSwift) throws -> [Float] {
        var samples: [Float] = []
        func run(_ text: String, _ options: SherpaOnnxGenerationConfigSwift) {
            let generationConfig = SherpaOnnxGenerationConfigC(options)
            // NULL when the engine finds nothing to speak.
            guard let audio = withUnsafePointer(to: &generationConfig.cConfig, { configPtr in
                SherpaOnnxOfflineTtsGenerateWithConfig(tts, toCPointer(text), configPtr, nil, nil)
            }) else { return }
            defer { SherpaOnnxDestroyOfflineTtsGeneratedAudio(audio) }
            samples += UnsafeBufferPointer(start: audio.pointee.samples, count: Int(audio.pointee.n))
        }

        if kittenLexicon != nil, !options.phonemeCodepoints.isEmpty {
            for sentences in KittenText.split(options.phonemeCodepoints) {
                var part = options
                part.phonemeCodepoints = sentences
                run(text, part)
            }
        } else if let kittenLexicon {
            for part in try KittenText.split(text, lexicon: kittenLexicon, customSentences: !options.extra.isEmpty) {
                run(part, options)
            }
        } else {
            run(text, options)
        }

        if samples.isEmpty {
            // Empty audio is what v2.0+ produces when a VITS/Piper, Kokoro or Matcha
            // model has no lexicon.
            throw NSError(domain: "SherpaOnnx", code: 4, userInfo: [NSLocalizedDescriptionKey: "Failed to generate speech. Since sherpa-onnx v2.0 this model may need a lexicon file or phonemeCodepoints."])
        }
        return samples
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
        
        isInitialized = false
    }
    
    /**
     * Save audio to WAV file
     * 
     * @param samples Float array of audio samples
     * @param numSamples Number of samples
     * @param sampleRate Sample rate
     * @param filePath Output file path
     * @return Boolean indicating success
     */
    private func saveAudioToFile(_ samples: UnsafePointer<Float>?, numSamples: Int, sampleRate: Int, filePath: URL) -> Bool {
        guard let samples = samples else {
            NSLog("Error: samples pointer is nil")
            return false
        }
        
        do {
            // Create a WAV file
            let format = AVAudioFormat(standardFormatWithSampleRate: Double(sampleRate), channels: 1)
            let file = try AVAudioFile(forWriting: filePath, settings: format!.settings)
            
            // Create a buffer
            let buffer = AVAudioPCMBuffer(pcmFormat: format!, frameCapacity: AVAudioFrameCount(numSamples))
            buffer!.frameLength = AVAudioFrameCount(numSamples)
            
            // Copy samples to buffer
            let samplesPtr = UnsafeMutablePointer<Float>(mutating: samples)
            for i in 0..<numSamples {
                buffer!.floatChannelData![0][i] = samplesPtr[i]
            }
            
            // Write buffer to file
            try file.write(from: buffer!)
            
            NSLog("Saved audio file to: \(filePath.path)")
            return true
        } catch {
            NSLog("Error saving audio file: \(error.localizedDescription)")
            return false
        }
    }
    
    /**
     * Play audio file
     * 
     * @param filePath Path to audio file
     * @throws Error if playback fails
     */
    private func playAudioFile(filePath: String) throws {
        let url = URL(fileURLWithPath: filePath)
        audioPlayer = try AVAudioPlayer(contentsOf: url)
        audioPlayer?.prepareToPlay()
        audioPlayer?.play()
    }
}

// NOTE: TTS config builder functions (sherpaOnnxOfflineTtsVitsModelConfig, etc.)
// are now provided by the upstream SherpaOnnx.swift wrapper in prebuilt/swift/sherpa-onnx/.
// Do NOT re-declare them here. 