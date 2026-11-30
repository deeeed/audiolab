package net.siteed.audiostudio

/** JNI bridge to the librosa-compatible C++ feature extractor (cpp/LibrosaFeaturesBridge.h). */
object LibrosaFeaturesNative {
    init {
        System.loadLibrary("audio-studio-cpp")
    }

    /**
     * [params] follows the LibrosaParam order. Returns null on invalid input, else
     * [stftFrames, then per LibrosaFeature: numFrames, numBins, values...].
     */
    external fun compute(samples: FloatArray, sampleRate: Int, params: FloatArray): FloatArray?
}
