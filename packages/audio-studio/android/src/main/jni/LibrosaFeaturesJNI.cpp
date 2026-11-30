#include <jni.h>

#include <vector>

#include "LibrosaFeaturesBridge.h"

// Returns [numFrames, mean values...] or null on invalid input.
extern "C" JNIEXPORT jfloatArray JNICALL
Java_net_siteed_audiostudio_LibrosaFeaturesNative_computeMeans(
    JNIEnv* env, jobject /* this */, jfloatArray samples, jint sampleRate, jint nFft,
    jint hopLength, jint winLength, jint nMfcc, jint mfccNMels, jint nMels, jint nChroma,
    jint contrastBands, jfloat contrastFmin, jboolean tonnetz) {
    const jsize numSamples = env->GetArrayLength(samples);
    jfloat* input = env->GetFloatArrayElements(samples, nullptr);
    if (input == nullptr) return nullptr;

    const int size =
        librosa_features_output_size(nMfcc, nMels, nChroma, contrastBands, tonnetz ? 1 : 0);
    std::vector<float> out(static_cast<size_t>(size) + 1);
    const int frames = librosa_features_compute_means(
        input, numSamples, sampleRate, nFft, hopLength, winLength, nMfcc, mfccNMels, nMels,
        nChroma, contrastBands, contrastFmin, tonnetz ? 1 : 0, out.data() + 1);
    env->ReleaseFloatArrayElements(samples, input, JNI_ABORT);
    if (frames < 0) return nullptr;
    out[0] = static_cast<float>(frames);

    jfloatArray result = env->NewFloatArray(static_cast<jsize>(out.size()));
    if (result == nullptr) return nullptr;
    env->SetFloatArrayRegion(result, 0, static_cast<jsize>(out.size()), out.data());
    return result;
}
