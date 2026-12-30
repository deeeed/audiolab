package net.siteed.sherpaonnx.handlers

/**
 * The sample rate a stream is bound to. The engine ends the app when the rate changes after audio
 * it had to resample. Audio at [modelRate] is not resampled, so another rate can still follow it.
 * Null when the rate of the model is not known. Make a new one for each stream.
 */
internal class StreamRate(private val modelRate: Int? = 16000) {
    private var rate: Int? = null

    /** What is wrong with the next audio, or null when the engine can take it. */
    fun error(sampleRate: Int, sampleCount: Int): String? {
        if (sampleCount == 0) return null
        val bound = rate
        if (bound != null && bound != sampleRate) {
            return "The sample rate changed from $bound to $sampleRate Hz. Reset the stream first."
        }
        if (sampleRate != modelRate) rate = sampleRate
        return null
    }
}
