#import "TinyAsr.h"

#import <TinyAsrSpec/TinyAsrSpec.h>

#include <memory>
#include <string>
#include <vector>

#include "tinyasr_core.h"

using siteed::tinyasr::Context;
using siteed::tinyasr::Engine;
using siteed::tinyasr::Error;

static NSString *const TinyAsrProgressEvent = @"TinyAsrProgress";

namespace {

std::string ToString(NSString *value) { return value == nil ? "" : std::string(value.UTF8String); }

NSString *ToNSString(const std::string &value) {
  return [[NSString alloc] initWithBytes:value.data()
                                  length:value.size()
                                encoding:NSUTF8StringEncoding]
             ?: @"";
}

std::vector<float> ToSamples(NSString *base64, NSString *format) {
  NSData *data = [[NSData alloc] initWithBase64EncodedString:base64 options:0];
  if (data == nil) {
    throw Error("INVALID_AUDIO", "The PCM data is not valid base64.");
  }
  return siteed::tinyasr::decodePcm(static_cast<const uint8_t *>(data.bytes), data.length,
                                    ToString(format));
}

Context ToContext(NSString *title, NSString *description, NSString *caption, double score) {
  return {ToString(title), ToString(description), ToString(caption), static_cast<float>(score)};
}

}  // namespace

@interface TinyAsr () <NativeTinyAsrSpec>
@end

@implementation TinyAsr {
  dispatch_queue_t _workQueue;
  // One serial queue per session keeps its audio in order while other work runs beside it.
  NSMutableDictionary<NSString *, dispatch_queue_t> *_sessionQueues;
  BOOL _hasListeners;
}

RCT_EXPORT_MODULE(TinyAsr)

+ (BOOL)requiresMainQueueSetup {
  return NO;
}

- (instancetype)init {
  if (self = [super init]) {
    // High QoS keeps the engine on the performance cores.
    _workQueue = dispatch_queue_create(
        "net.siteed.tinyasr.work",
        dispatch_queue_attr_make_with_qos_class(DISPATCH_QUEUE_CONCURRENT, QOS_CLASS_USER_INITIATED, 0));
    _sessionQueues = [NSMutableDictionary dictionary];
  }
  return self;
}

- (NSArray<NSString *> *)supportedEvents {
  return @[ TinyAsrProgressEvent ];
}

- (void)startObserving {
  _hasListeners = YES;
}

- (void)stopObserving {
  _hasListeners = NO;
}

- (void)invalidate {
  Engine::shared().reset();
  @synchronized(_sessionQueues) {
    [_sessionQueues removeAllObjects];
  }
  [super invalidate];
}

- (std::shared_ptr<facebook::react::TurboModule>)getTurboModule:
    (const facebook::react::ObjCTurboModule::InitParams &)params {
  return std::make_shared<facebook::react::NativeTinyAsrSpecJSI>(params);
}

- (dispatch_queue_t)queueForSession:(NSString *)sessionId {
  @synchronized(_sessionQueues) {
    // Unknown ids still go through the engine, which reports them.
    return _sessionQueues[sessionId] ?: _workQueue;
  }
}

- (void)run:(std::string (^)(void))work
         on:(dispatch_queue_t)queue
    resolve:(RCTPromiseResolveBlock)resolve
     reject:(RCTPromiseRejectBlock)reject {
  dispatch_async(queue, ^{
    try {
      resolve(ToNSString(work()));
    } catch (const Error &error) {
      reject(ToNSString(error.code()), ToNSString(error.what()), nil);
    } catch (const std::exception &error) {
      reject(@"TINYASR_ERROR", ToNSString(error.what()), nil);
    }
  });
}

- (siteed::tinyasr::ProgressCallback)progressForJob:(NSString *)jobId {
  __weak TinyAsr *weakSelf = self;
  return [weakSelf, jobId](double position, double duration, const std::string &words) {
    TinyAsr *strongSelf = weakSelf;
    if (strongSelf == nil || !strongSelf->_hasListeners) {
      return;
    }
    [strongSelf sendEventWithName:TinyAsrProgressEvent
                             body:@{
                               @"jobId" : jobId,
                               @"positionMs" : @(position * 1000),
                               @"durationMs" : @(duration * 1000),
                               @"words" : ToNSString(words)
                             }];
  };
}

- (void)getEngineInfo:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject {
  resolve(ToNSString(Engine::shared().info()));
}

- (void)loadModel:(NSString *)modelPath
               vadPath:(NSString *)vadPath
    paragraphModelPath:(NSString *)paragraphModelPath
               threads:(double)threads
               resolve:(RCTPromiseResolveBlock)resolve
                reject:(RCTPromiseRejectBlock)reject {
  [self run:^{
    return Engine::shared().loadModel(ToString(modelPath), ToString(vadPath),
                                      ToString(paragraphModelPath), static_cast<int>(threads));
  }
           on:_workQueue
      resolve:resolve
       reject:reject];
}

- (void)unloadModel:(NSString *)modelId
            resolve:(RCTPromiseResolveBlock)resolve
             reject:(RCTPromiseRejectBlock)reject {
  resolve(@(Engine::shared().unloadModel(ToString(modelId))));
}

- (void)createSession:(NSString *)modelId
             language:(NSString *)language
                 beam:(double)beam
               lowCpu:(BOOL)lowCpu
         contextTitle:(NSString *)contextTitle
   contextDescription:(NSString *)contextDescription
       contextCaption:(NSString *)contextCaption
         contextScore:(double)contextScore
              resolve:(RCTPromiseResolveBlock)resolve
               reject:(RCTPromiseRejectBlock)reject {
  [self run:^{
    const std::string session = Engine::shared().createSession(
        ToString(modelId), ToString(language), static_cast<int>(beam), lowCpu,
        ToContext(contextTitle, contextDescription, contextCaption, contextScore));
    NSData *json = [NSData dataWithBytes:session.data() length:session.size()];
    NSString *sessionId = [NSJSONSerialization JSONObjectWithData:json options:0 error:nil][@"sessionId"];
    @synchronized(self->_sessionQueues) {
      self->_sessionQueues[sessionId] = dispatch_queue_create(
          "net.siteed.tinyasr.session",
          dispatch_queue_attr_make_with_qos_class(DISPATCH_QUEUE_SERIAL, QOS_CLASS_USER_INITIATED, 0));
    }
    return session;
  }
           on:_workQueue
      resolve:resolve
       reject:reject];
}

- (void)feedSession:(NSString *)sessionId
          pcmBase64:(NSString *)pcmBase64
             format:(NSString *)format
            resolve:(RCTPromiseResolveBlock)resolve
             reject:(RCTPromiseRejectBlock)reject {
  [self run:^{
    return Engine::shared().feedSession(ToString(sessionId), ToSamples(pcmBase64, format));
  }
           on:[self queueForSession:sessionId]
      resolve:resolve
       reject:reject];
}

- (void)finishSession:(NSString *)sessionId
              resolve:(RCTPromiseResolveBlock)resolve
               reject:(RCTPromiseRejectBlock)reject {
  [self run:^{
    return Engine::shared().finishSession(ToString(sessionId));
  }
           on:[self queueForSession:sessionId]
      resolve:resolve
       reject:reject];
}

- (void)releaseSession:(NSString *)sessionId
               resolve:(RCTPromiseResolveBlock)resolve
                reject:(RCTPromiseRejectBlock)reject {
  dispatch_queue_t queue = [self queueForSession:sessionId];
  dispatch_async(queue, ^{
    const bool released = Engine::shared().releaseSession(ToString(sessionId));
    @synchronized(self->_sessionQueues) {
      [self->_sessionQueues removeObjectForKey:sessionId];
    }
    resolve(@(released));
  });
}

- (void)transcribeFile:(NSString *)modelId
                 jobId:(NSString *)jobId
                  path:(NSString *)path
              language:(NSString *)language
                  beam:(double)beam
          contextTitle:(NSString *)contextTitle
    contextDescription:(NSString *)contextDescription
        contextCaption:(NSString *)contextCaption
          contextScore:(double)contextScore
               resolve:(RCTPromiseResolveBlock)resolve
                reject:(RCTPromiseRejectBlock)reject {
  Engine::shared().registerJob(ToString(jobId));
  [self run:^{
    return Engine::shared().transcribeFile(
        ToString(modelId), ToString(jobId), ToString(path), ToString(language), static_cast<int>(beam),
        ToContext(contextTitle, contextDescription, contextCaption, contextScore),
        [self progressForJob:jobId]);
  }
           on:_workQueue
      resolve:resolve
       reject:reject];
}

- (void)transcribeSamples:(NSString *)modelId
                    jobId:(NSString *)jobId
                pcmBase64:(NSString *)pcmBase64
                   format:(NSString *)format
                 language:(NSString *)language
                     beam:(double)beam
             contextTitle:(NSString *)contextTitle
       contextDescription:(NSString *)contextDescription
           contextCaption:(NSString *)contextCaption
             contextScore:(double)contextScore
                  resolve:(RCTPromiseResolveBlock)resolve
                   reject:(RCTPromiseRejectBlock)reject {
  Engine::shared().registerJob(ToString(jobId));
  [self run:^{
    return Engine::shared().transcribeSamples(
        ToString(modelId), ToString(jobId), ToSamples(pcmBase64, format), ToString(language),
        static_cast<int>(beam), ToContext(contextTitle, contextDescription, contextCaption, contextScore),
        [self progressForJob:jobId]);
  }
           on:_workQueue
      resolve:resolve
       reject:reject];
}

- (void)cancelTranscription:(NSString *)jobId
                    resolve:(RCTPromiseResolveBlock)resolve
                     reject:(RCTPromiseRejectBlock)reject {
  resolve(@(Engine::shared().cancelJob(ToString(jobId))));
}

- (void)loadLanguageDetector:(NSString *)modelPath
                     vadPath:(NSString *)vadPath
                     threads:(double)threads
                     resolve:(RCTPromiseResolveBlock)resolve
                      reject:(RCTPromiseRejectBlock)reject {
  [self run:^{
    return Engine::shared().loadDetector(ToString(modelPath), ToString(vadPath), static_cast<int>(threads));
  }
           on:_workQueue
      resolve:resolve
       reject:reject];
}

- (void)unloadLanguageDetector:(NSString *)detectorId
                       resolve:(RCTPromiseResolveBlock)resolve
                        reject:(RCTPromiseRejectBlock)reject {
  resolve(@(Engine::shared().unloadDetector(ToString(detectorId))));
}

- (void)detectLanguage:(NSString *)detectorId
             pcmBase64:(NSString *)pcmBase64
                format:(NSString *)format
            candidates:(NSString *)candidates
               resolve:(RCTPromiseResolveBlock)resolve
                reject:(RCTPromiseRejectBlock)reject {
  [self run:^{
    return Engine::shared().detectLanguage(ToString(detectorId), ToSamples(pcmBase64, format),
                                           ToString(candidates));
  }
           on:_workQueue
      resolve:resolve
       reject:reject];
}

- (void)detectLanguageInFile:(NSString *)detectorId
                        path:(NSString *)path
                  candidates:(NSString *)candidates
                     resolve:(RCTPromiseResolveBlock)resolve
                      reject:(RCTPromiseRejectBlock)reject {
  [self run:^{
    return Engine::shared().detectLanguageInFile(ToString(detectorId), ToString(path), ToString(candidates));
  }
           on:_workQueue
      resolve:resolve
       reject:reject];
}

@end
