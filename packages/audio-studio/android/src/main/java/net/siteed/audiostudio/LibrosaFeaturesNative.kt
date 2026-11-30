package net.siteed.audiostudio

/** JNI bridge to the librosa-compatible C++ feature extractor (cpp/LibrosaFeatures). */
object LibrosaFeaturesNative {
    init {
        System.loadLibrary("audio-studio-cpp")
    }

    /**
     * Frame-mean features ordered mfcc | melspectrogram | chroma_stft |
     * spectral_contrast | tonnetz (skipped features omitted), prefixed with the
     * STFT frame count: [numFrames, values...]. Returns null on invalid input.
     */
    external fun computeMeans(
        samples: FloatArray,
        sampleRate: Int,
        nFft: Int,
        hopLength: Int,
        winLength: Int,
        nMfcc: Int,
        mfccNMels: Int,
        nMels: Int,
        nChroma: Int,
        contrastBands: Int,
        contrastFmin: Float,
        tonnetz: Boolean
    ): FloatArray?
}
