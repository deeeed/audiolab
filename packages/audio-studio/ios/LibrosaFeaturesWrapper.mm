#import "LibrosaFeaturesWrapper.h"

#include <cmath>
#include <vector>

// Include C++ implementation directly since CocoaPods doesn't compile
// source files from outside the pod's root directory (../cpp/).
// kiss_fft is already compiled into MelSpectrogramWrapper.mm.
#include "LibrosaFeatures.cpp"
#include "LibrosaFeaturesBridge.cpp"

@implementation LibrosaFeaturesWrapper

+ (nullable NSDictionary *)computeWithSamples:(const float *)samples
                                   numSamples:(int)numSamples
                                   sampleRate:(int)sampleRate
                                       params:(NSArray<NSNumber *> *)params
{
    std::vector<float> p(LIBROSA_PARAM_COUNT, NAN);
    for (NSUInteger i = 0; i < params.count && i < LIBROSA_PARAM_COUNT; ++i) {
        p[i] = params[i].floatValue;
    }
    LibrosaFeaturesResult *result =
        librosa_features_compute(samples, numSamples, sampleRate, p.data(), LIBROSA_PARAM_COUNT);
    if (!result) return nil;

    NSMutableArray *features = [NSMutableArray arrayWithCapacity:LIBROSA_FEATURE_COUNT];
    for (int f = 0; f < LIBROSA_FEATURE_COUNT; ++f) {
        const float *data = librosa_features_data(result, f);
        if (!data) {
            [features addObject:[NSNull null]];
            continue;
        }
        const int frames = librosa_features_num_frames(result, f);
        const int bins = librosa_features_num_bins(result, f);
        NSMutableArray<NSNumber *> *values = [NSMutableArray arrayWithCapacity:frames * bins];
        for (int i = 0; i < frames * bins; ++i) [values addObject:@(data[i])];
        [features addObject:@{ @"numFrames": @(frames), @"numBins": @(bins), @"values": values }];
    }
    NSDictionary *out = @{
        @"stftFrames": @(librosa_features_stft_frames(result)),
        @"features": features
    };
    librosa_features_free(result);
    return out;
}

@end
