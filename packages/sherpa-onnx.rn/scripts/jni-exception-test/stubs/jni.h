// Host stand-in for the part of JNI that onnx_inference_jni.cpp calls.
#pragma once
#include <cstdint>
#include <string>
#include <vector>

#define JNIEXPORT
#define JNICALL
#define JNI_ABORT 2

using jint = int32_t;
using jsize = jint;
using jbyte = int8_t;
using jboolean = uint8_t;

class _jobject {};
class _jclass : public _jobject {};
class _jstring : public _jobject {};
class _jarray : public _jobject {
public:
    jsize length = 0;
};
class _jobjectArray : public _jarray {};
class _jintArray : public _jarray {};
class _jbyteArray : public _jarray {};
using jobject = _jobject*;
using jclass = _jclass*;
using jstring = _jstring*;
using jarray = _jarray*;
using jobjectArray = _jobjectArray*;
using jintArray = _jintArray*;
using jbyteArray = _jbyteArray*;
struct _jmethodID;
using jmethodID = _jmethodID*;

struct JNIEnv {
    bool ExceptionCheck();
    jclass FindClass(const char* name);
    jint ThrowNew(jclass cls, const char* msg);
    jmethodID GetMethodID(jclass cls, const char* name, const char* sig);
    jobject NewObject(jclass cls, jmethodID ctor, ...);
    jstring NewStringUTF(const char* chars);
    const char* GetStringUTFChars(jstring str, jboolean* is_copy);
    void ReleaseStringUTFChars(jstring str, const char* chars);
    jsize GetArrayLength(jarray array);
    jobjectArray NewObjectArray(jsize size, jclass cls, jobject init);
    jobject GetObjectArrayElement(jobjectArray array, jsize i);
    void SetObjectArrayElement(jobjectArray array, jsize i, jobject value);
    jintArray NewIntArray(jsize size);
    void GetIntArrayRegion(jintArray array, jsize start, jsize len, jint* out);
    void SetIntArrayRegion(jintArray array, jsize start, jsize len, const jint* in);
    jbyteArray NewByteArray(jsize size);
    jbyte* GetByteArrayElements(jbyteArray array, jboolean* is_copy);
    void ReleaseByteArrayElements(jbyteArray array, jbyte* data, jint mode);
    void SetByteArrayRegion(jbyteArray array, jsize start, jsize len, const jbyte* in);
};
