import AVFoundation

/// Decodes `[startMs, endMs)` of an audio file at its own sample rate and mixes
/// all channels to mono, like `librosa.load(path, sr=None, mono=True)`.
/// The range is checked against `maxDurationMs` before any samples are read.
func loadMonoAudioRange(
    _ fileUri: String,
    startMs: Double?,
    endMs: Double?,
    maxDurationMs: Double
) throws -> (samples: [Float], sampleRate: Int) {
    func failure(_ message: String) -> NSError {
        NSError(domain: "AudioStudio", code: -1, userInfo: [NSLocalizedDescriptionKey: message])
    }
    guard let url = URL(string: fileUri) else { throw failure("Invalid file URL") }

    let file = try AVAudioFile(forReading: url)
    let format = file.processingFormat
    let sampleRate = format.sampleRate
    let total = file.length

    let startTimeMs = startMs ?? 0
    guard startTimeMs >= 0 else { throw failure("Invalid time range") }
    let start = AVAudioFramePosition(startTimeMs / 1000 * sampleRate)
    let end = min(total, endMs.map { AVAudioFramePosition($0 / 1000 * sampleRate) } ?? total)
    guard start < end else { throw failure("Invalid time range") }
    let durationMs = Double(end - start) / sampleRate * 1000
    guard durationMs <= maxDurationMs else {
        throw failure(
            "Audio range is \(Int(durationMs)) ms; at most \(Int(maxDurationMs)) ms can be analysed per call. Pass startTimeMs/endTimeMs."
        )
    }

    // read(into:) may return fewer frames than requested, so read in chunks
    // until the range is complete, mixing each chunk to mono.
    let count = Int(end - start)
    let chunk = AVAudioFrameCount(min(count, 65536))
    guard let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: chunk) else {
        throw failure("Failed to allocate audio buffer")
    }
    let channelCount = Int(format.channelCount)
    let scale = 1 / Float(channelCount)
    var mono = [Float]()
    mono.reserveCapacity(count)
    file.framePosition = start
    while mono.count < count {
        try file.read(into: buffer, frameCount: min(chunk, AVAudioFrameCount(count - mono.count)))
        let frames = Int(buffer.frameLength)
        guard frames > 0, let channels = buffer.floatChannelData else { break }
        for i in 0..<frames {
            var sum: Float = 0
            for c in 0..<channelCount { sum += channels[c][i] }
            mono.append(channelCount > 1 ? sum * scale : sum)
        }
    }
    Logger.debug("LibrosaAudioLoader", "file.length=\(total) requested=\(count) read=\(mono.count)")
    return (mono, Int(sampleRate))
}
