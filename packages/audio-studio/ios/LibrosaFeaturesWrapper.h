#import <Foundation/Foundation.h>

NS_ASSUME_NONNULL_BEGIN

/// Objective-C wrapper around the librosa-compatible C++ feature extractor.
@interface LibrosaFeaturesWrapper : NSObject

/// Frame-mean features in the order mfcc | melspectrogram | chroma_stft |
/// spectral_contrast | tonnetz (skipped features are omitted). Returns nil on invalid input.
/// `numFrames` receives the STFT frame count.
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
                                                numFrames:(int *)numFrames;

@end

NS_ASSUME_NONNULL_END
