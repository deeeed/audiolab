/// The sample rate a stream is bound to. The engine ends the app when the rate changes after audio
/// it had to resample. Make a new one for each stream. Mirrors StreamRate.kt.
struct StreamRate {
    /// Audio at the rate of the models is not resampled, so another rate can still follow it.
    private static let modelRate = 16000

    private var rate: Int?

    /// What is wrong with the next audio, or nil when the engine can take it.
    mutating func error(sampleRate: Int, sampleCount: Int) -> String? {
        if sampleCount == 0 { return nil }
        if let rate, rate != sampleRate {
            return "The sample rate changed from \(rate) to \(sampleRate) Hz. Reset the stream first."
        }
        if sampleRate != Self.modelRate { rate = sampleRate }
        return nil
    }
}
