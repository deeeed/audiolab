#import "LibrosaFeaturesWrapper.h"

#include <vector>

// Include C++ implementation directly since CocoaPods doesn't compile
// source files from outside the pod's root directory (../cpp/).
// kiss_fft is already compiled into MelSpectrogramWrapper.mm.
#include "LibrosaFeatures.cpp"
#include "LibrosaFeaturesBridge.cpp"

@implementation LibrosaFeaturesWrapper

+ (nullable NSArray<NSNumber *> *)computeMeansWithSamples:(const float *)samples
                                               numSamples:(int)numSamples
                                               sampleRate:(int)sampleRate
                                                     nFft:(int)nFft
                                                hopLength:(int)hopLength
                                                winLength:(int)winLength
                                                    nMfcc:(int)nMfcc
                                                mfccNMels:(int)mfccNMels
                                                    nMels:(int)nMels
                                                  nChroma:(int)nChroma
                                            contrastBands:(int)contrastBands
                                             contrastFmin:(float)contrastFmin
                                                  tonnetz:(BOOL)tonnetz
                                                numFrames:(int *)numFrames
{
    const int size = librosa_features_output_size(nMfcc, nMels, nChroma, contrastBands, tonnetz ? 1 : 0);
    std::vector<float> out(size > 0 ? size : 1);
    const int frames = librosa_features_compute_means(samples, numSamples, sampleRate, nFft,
                                                      hopLength, winLength, nMfcc, mfccNMels,
                                                      nMels, nChroma, contrastBands, contrastFmin,
                                                      tonnetz ? 1 : 0, out.data());
    if (frames < 0) return nil;
    if (numFrames) *numFrames = frames;
    NSMutableArray<NSNumber *> *result = [NSMutableArray arrayWithCapacity:size];
    for (int i = 0; i < size; ++i) [result addObject:@(out[i])];
    return result;
}

@end
