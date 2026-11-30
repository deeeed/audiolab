#include <jni.h>

#include <cmath>
#include <vector>

#include "LibrosaFeaturesBridge.h"

// Returns a flat float array, or null on invalid input:
//   [stftFrames, then per LibrosaFeature: numFrames, numBins, values...]
extern "C" JNIEXPORT jfloatArray JNICALL
Java_net_siteed_audiostudio_LibrosaFeaturesNative_compute(JNIEnv* env, jobject /* this */,
                                                          jfloatArray samples, jint sampleRate,
                                                          jfloatArray params) {
    const jsize numSamples = env->GetArrayLength(samples);
    std::vector<float> p(LIBROSA_PARAM_COUNT, NAN);
    const jsize numParams = std::min<jsize>(env->GetArrayLength(params), LIBROSA_PARAM_COUNT);
    env->GetFloatArrayRegion(params, 0, numParams, p.data());

    jfloat* input = env->GetFloatArrayElements(samples, nullptr);
    if (input == nullptr) return nullptr;
    LibrosaFeaturesResult* result =
        librosa_features_compute(input, numSamples, sampleRate, p.data(), LIBROSA_PARAM_COUNT);
    env->ReleaseFloatArrayElements(samples, input, JNI_ABORT);
    if (!result) return nullptr;

    std::vector<float> out;
    out.push_back(static_cast<float>(librosa_features_stft_frames(result)));
    for (int f = 0; f < LIBROSA_FEATURE_COUNT; ++f) {
        const int frames = librosa_features_num_frames(result, f);
        const int bins = librosa_features_num_bins(result, f);
        out.push_back(static_cast<float>(frames));
        out.push_back(static_cast<float>(bins));
        const float* data = librosa_features_data(result, f);
        if (data) out.insert(out.end(), data, data + frames * bins);
    }
    librosa_features_free(result);

    jfloatArray array = env->NewFloatArray(static_cast<jsize>(out.size()));
    if (array == nullptr) return nullptr;
    env->SetFloatArrayRegion(array, 0, static_cast<jsize>(out.size()), out.data());
    return array;
}
