/// The sample rate a stream is bound to. The engine ends the app when the rate changes after audio
/// it had to resample. Audio at `modelRate` is not resampled, so another rate can still follow it.
/// Nil when the rate of the model is not known. Make a new one for each stream. Mirrors StreamRate.kt.
struct StreamRate {
    private let modelRate: Int?
    private var rate: Int?

    init(modelRate: Int? = 16000) { self.modelRate = modelRate }

    /// What is wrong with the next audio, or nil when the engine can take it.
    mutating func error(sampleRate: Int, sampleCount: Int) -> String? {
        if sampleCount == 0 { return nil }
        if let rate, rate != sampleRate {
            return "The sample rate changed from \(rate) to \(sampleRate) Hz. Reset the stream first."
        }
        if sampleRate != modelRate { rate = sampleRate }
        return nil
    }
}
