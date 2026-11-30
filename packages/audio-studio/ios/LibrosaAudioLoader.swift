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

    let count = AVAudioFrameCount(end - start)
    guard let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: count) else {
        throw failure("Failed to allocate audio buffer")
    }
    file.framePosition = start
    try file.read(into: buffer, frameCount: count)
    guard let channels = buffer.floatChannelData else { throw failure("Failed to read audio data") }

    let frames = Int(buffer.frameLength)
    let channelCount = Int(format.channelCount)
    var mono = [Float](repeating: 0, count: frames)
    for c in 0..<channelCount {
        let data = channels[c]
        for i in 0..<frames { mono[i] += data[i] }
    }
    if channelCount > 1 {
        let scale = 1 / Float(channelCount)
        for i in 0..<frames { mono[i] *= scale }
    }
    return (mono, Int(sampleRate))
}
