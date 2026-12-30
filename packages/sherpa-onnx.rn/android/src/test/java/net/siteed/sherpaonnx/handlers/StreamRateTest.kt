package net.siteed.sherpaonnx.handlers

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Test

class StreamRateTest {
    @Test fun `a stream keeps its first rate that is resampled`() {
        val stream = StreamRate()
        assertNull(stream.error(16000, 10))
        assertNull(stream.error(48000, 10))
        assertNull(stream.error(48000, 10))
        val message = "The sample rate changed from 48000 to 16000 Hz. Reset the stream first."
        assertEquals(message, stream.error(16000, 10))
        // The refused audio did not reach the stream, so its rate still holds.
        assertNull(stream.error(48000, 10))
    }

    @Test fun `a stream keeps its first rate when the rate of the model is not known`() {
        val stream = StreamRate(modelRate = null)
        assertNull(stream.error(16000, 10))
        assertEquals("The sample rate changed from 16000 to 8000 Hz. Reset the stream first.", stream.error(8000, 10))
        assertNull(stream.error(16000, 10))
    }

    @Test fun `empty audio does not bind or break a stream`() {
        val stream = StreamRate()
        assertNull(stream.error(44100, 0))
        assertNull(stream.error(48000, 10))
        assertNull(stream.error(44100, 0))
    }

    @Test fun `the VAD window size must be one that Silero models know`() {
        assertEquals(512, checkedWindowSize(512))
        assertThrows(IllegalArgumentException::class.java) { checkedWindowSize(256) }
        assertThrows(IllegalArgumentException::class.java) { checkedWindowSize(0) }
    }
}
