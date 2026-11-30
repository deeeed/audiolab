#import <Foundation/Foundation.h>

NS_ASSUME_NONNULL_BEGIN

/// Objective-C wrapper around the librosa-compatible C++ feature extractor
/// (cpp/LibrosaFeaturesBridge.h).
@interface LibrosaFeaturesWrapper : NSObject

/// `params` follows the LibrosaParam order. Returns nil on invalid input, else
/// @{ @"stftFrames": n, @"features": @[ (per LibrosaFeature) NSNull or
///    @{ @"numFrames", @"numBins", @"values": row-major floats } ] }.
+ (nullable NSDictionary *)computeWithSamples:(const float *)samples
                                   numSamples:(int)numSamples
                                   sampleRate:(int)sampleRate
                                       params:(NSArray<NSNumber *> *)params;

@end

NS_ASSUME_NONNULL_END
