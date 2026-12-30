#include <jni.h>

#include <string>
#include <vector>

#include "tinyasr_core.h"

using siteed::tinyasr::Context;
using siteed::tinyasr::Engine;
using siteed::tinyasr::Error;

namespace {

// JNI's own UTF functions use a modified encoding that breaks characters outside the BMP, so text
// crosses as UTF-8 byte arrays.
std::string toString(JNIEnv *env, jbyteArray bytes) {
  if (bytes == nullptr) return "";
  std::string text(static_cast<size_t>(env->GetArrayLength(bytes)), '\0');
  env->GetByteArrayRegion(bytes, 0, static_cast<jsize>(text.size()), reinterpret_cast<jbyte *>(text.data()));
  return text;
}

jbyteArray toBytes(JNIEnv *env, const std::string &text) {
  jbyteArray bytes = env->NewByteArray(static_cast<jsize>(text.size()));
  if (bytes != nullptr) {
    env->SetByteArrayRegion(bytes, 0, static_cast<jsize>(text.size()),
                            reinterpret_cast<const jbyte *>(text.data()));
  }
  return bytes;
}

std::vector<float> toSamples(JNIEnv *env, jbyteArray pcm, jbyteArray format) {
  const std::string bytes = toString(env, pcm);
  return siteed::tinyasr::decodePcm(reinterpret_cast<const uint8_t *>(bytes.data()), bytes.size(),
                                    toString(env, format));
}

void throwJava(JNIEnv *env, const std::string &code, const std::string &message) {
  if (env->ExceptionCheck()) return;
  jclass type = env->FindClass("net/siteed/tinyasr/TinyAsrException");
  if (type == nullptr) return;
  jmethodID constructor = env->GetMethodID(type, "<init>", "([B[B)V");
  if (constructor == nullptr) return;
  auto *exception = static_cast<jthrowable>(
      env->NewObject(type, constructor, toBytes(env, code), toBytes(env, message)));
  if (exception != nullptr) env->Throw(exception);
}

template <typename Body>
auto guarded(JNIEnv *env, Body body) -> decltype(body()) {
  try {
    return body();
  } catch (const Error &error) {
    throwJava(env, error.code(), error.what());
  } catch (const std::exception &error) {
    throwJava(env, "TINYASR_ERROR", error.what());
  }
  return {};
}

siteed::tinyasr::ProgressCallback progress(JNIEnv *env, jobject listener) {
  if (listener == nullptr) return nullptr;
  jclass type = env->GetObjectClass(listener);
  jmethodID method = env->GetMethodID(type, "onProgress", "(DD[B)V");
  env->DeleteLocalRef(type);
  if (method == nullptr) throw Error("TINYASR_ERROR", "The progress listener has no onProgress.");
  // Called on the thread that made the JNI call, so env and listener stay valid.
  return [env, listener, method](double position, double duration, const std::string &words) {
    jbyteArray bytes = toBytes(env, words);
    env->CallVoidMethod(listener, method, position, duration, bytes);
    env->DeleteLocalRef(bytes);
    if (env->ExceptionCheck()) throw Error("TINYASR_ERROR", "The progress listener failed.");
  };
}

Context context(JNIEnv *env, jbyteArray title, jbyteArray description, jbyteArray caption, jfloat score) {
  return {toString(env, title), toString(env, description), toString(env, caption), score};
}

}  // namespace

#define TINYASR_JNI(type, name) \
  extern "C" JNIEXPORT type JNICALL Java_net_siteed_tinyasr_TinyAsrNative_##name

TINYASR_JNI(jbyteArray, info)(JNIEnv *env, jobject) {
  return guarded(env, [&] { return toBytes(env, Engine::shared().info()); });
}

TINYASR_JNI(jbyteArray, loadModel)
(JNIEnv *env, jobject, jbyteArray model, jbyteArray vad, jbyteArray paragraphs, jint threads) {
  return guarded(env, [&] {
    return toBytes(env, Engine::shared().loadModel(toString(env, model), toString(env, vad),
                                                   toString(env, paragraphs), threads));
  });
}

TINYASR_JNI(jboolean, unloadModel)(JNIEnv *env, jobject, jbyteArray id) {
  return guarded(env, [&] { return static_cast<jboolean>(Engine::shared().unloadModel(toString(env, id))); });
}

TINYASR_JNI(jbyteArray, createSession)
(JNIEnv *env, jobject, jbyteArray model, jbyteArray language, jint beam, jboolean lowCpu, jbyteArray title,
 jbyteArray description, jbyteArray caption, jfloat score) {
  return guarded(env, [&] {
    return toBytes(env, Engine::shared().createSession(toString(env, model), toString(env, language), beam,
                                                       lowCpu == JNI_TRUE,
                                                       context(env, title, description, caption, score)));
  });
}

TINYASR_JNI(jbyteArray, feedSession)
(JNIEnv *env, jobject, jbyteArray id, jbyteArray pcm, jbyteArray format) {
  return guarded(env, [&] {
    return toBytes(env, Engine::shared().feedSession(toString(env, id), toSamples(env, pcm, format)));
  });
}

TINYASR_JNI(jbyteArray, finishSession)(JNIEnv *env, jobject, jbyteArray id) {
  return guarded(env, [&] { return toBytes(env, Engine::shared().finishSession(toString(env, id))); });
}

TINYASR_JNI(jboolean, releaseSession)(JNIEnv *env, jobject, jbyteArray id) {
  return guarded(env, [&] { return static_cast<jboolean>(Engine::shared().releaseSession(toString(env, id))); });
}

TINYASR_JNI(void, registerJob)(JNIEnv *env, jobject, jbyteArray id) {
  guarded(env, [&] {
    Engine::shared().registerJob(toString(env, id));
    return true;
  });
}

TINYASR_JNI(jboolean, cancelJob)(JNIEnv *env, jobject, jbyteArray id) {
  return guarded(env, [&] { return static_cast<jboolean>(Engine::shared().cancelJob(toString(env, id))); });
}

TINYASR_JNI(jbyteArray, transcribeFile)
(JNIEnv *env, jobject, jbyteArray model, jbyteArray job, jbyteArray path, jbyteArray language, jint beam,
 jbyteArray title, jbyteArray description, jbyteArray caption, jfloat score, jobject listener) {
  return guarded(env, [&] {
    return toBytes(env, Engine::shared().transcribeFile(
                            toString(env, model), toString(env, job), toString(env, path),
                            toString(env, language), beam, context(env, title, description, caption, score),
                            progress(env, listener)));
  });
}

TINYASR_JNI(jbyteArray, transcribeSamples)
(JNIEnv *env, jobject, jbyteArray model, jbyteArray job, jbyteArray pcm, jbyteArray format,
 jbyteArray language, jint beam, jbyteArray title, jbyteArray description, jbyteArray caption, jfloat score,
 jobject listener) {
  return guarded(env, [&] {
    return toBytes(env, Engine::shared().transcribeSamples(
                            toString(env, model), toString(env, job), toSamples(env, pcm, format),
                            toString(env, language), beam, context(env, title, description, caption, score),
                            progress(env, listener)));
  });
}

TINYASR_JNI(jbyteArray, loadDetector)
(JNIEnv *env, jobject, jbyteArray model, jbyteArray vad, jint threads) {
  return guarded(env, [&] {
    return toBytes(env, Engine::shared().loadDetector(toString(env, model), toString(env, vad), threads));
  });
}

TINYASR_JNI(jboolean, unloadDetector)(JNIEnv *env, jobject, jbyteArray id) {
  return guarded(env, [&] { return static_cast<jboolean>(Engine::shared().unloadDetector(toString(env, id))); });
}

TINYASR_JNI(jbyteArray, detectLanguage)
(JNIEnv *env, jobject, jbyteArray id, jbyteArray pcm, jbyteArray format, jbyteArray candidates) {
  return guarded(env, [&] {
    return toBytes(env, Engine::shared().detectLanguage(toString(env, id), toSamples(env, pcm, format),
                                                        toString(env, candidates)));
  });
}

TINYASR_JNI(jbyteArray, detectLanguageInFile)
(JNIEnv *env, jobject, jbyteArray id, jbyteArray path, jbyteArray candidates) {
  return guarded(env, [&] {
    return toBytes(env, Engine::shared().detectLanguageInFile(toString(env, id), toString(env, path),
                                                              toString(env, candidates)));
  });
}

TINYASR_JNI(void, reset)(JNIEnv *env, jobject) {
  guarded(env, [&] {
    Engine::shared().reset();
    return true;
  });
}
