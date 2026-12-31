#include <jni.h>
#include <string>
#include <unordered_map>
#include <mutex>
#include <vector>
#include <sstream>
#include <atomic>
#include <memory>
#include <cstring>
#include <exception>
#include <stdexcept>
#include <android/log.h>

#include "onnxruntime/onnxruntime_c_api.h"

#define LOG_TAG "OnnxInferenceJNI"
#define LOGI(...) __android_log_print(ANDROID_LOG_INFO, LOG_TAG, __VA_ARGS__)
#define LOGE(...) __android_log_print(ANDROID_LOG_ERROR, LOG_TAG, __VA_ARGS__)

static const OrtApi* g_ort = nullptr;
static OrtEnv* g_env = nullptr;

struct SessionData {
    OrtSession* session = nullptr;
    OrtSessionOptions* session_options = nullptr;
    std::vector<std::string> input_names;
    std::vector<std::string> output_names;
    std::vector<ONNXTensorElementDataType> input_types;
    std::vector<ONNXTensorElementDataType> output_types;

    SessionData() = default;
    SessionData(SessionData&& o) noexcept
        : session(o.session), session_options(o.session_options),
          input_names(std::move(o.input_names)), output_names(std::move(o.output_names)),
          input_types(std::move(o.input_types)), output_types(std::move(o.output_types)) {
        o.session = nullptr;
        o.session_options = nullptr;
    }
    SessionData(const SessionData&) = delete;
    SessionData& operator=(const SessionData&) = delete;

    ~SessionData() {
        if (g_ort) {
            if (session) g_ort->ReleaseSession(session);
            if (session_options) g_ort->ReleaseSessionOptions(session_options);
        }
    }
};

static std::unordered_map<std::string, std::shared_ptr<SessionData>> g_sessions;
static std::mutex g_mutex;
static std::atomic<int> g_session_counter{0};

static void throw_jni_exception(JNIEnv* env, const char* msg) {
    // Keep the original Java exception. FindClass and ThrowNew are illegal while one is pending.
    if (env->ExceptionCheck()) return;
    jclass cls = env->FindClass("java/lang/RuntimeException");
    if (cls == nullptr) {
        LOGE("RuntimeException class not found, dropping error: %s", msg);
        return;
    }
    env->ThrowNew(cls, msg);
}

// Turns a caught C++ exception into a Java one.
static void throw_as_jni_exception(JNIEnv* env, std::exception_ptr error, const char* where) {
    try {
        std::rethrow_exception(error);
    } catch (const std::exception& e) {
        LOGE("%s error: %s", where, e.what());
        throw_jni_exception(env, e.what());
    } catch (...) {
        LOGE("%s error: unknown native exception", where);
        throw_jni_exception(env, "Unknown native exception");
    }
}

// Returns ref, or throws if the JNI call that produced it failed.
template <typename T>
static T check_jni(JNIEnv* env, T ref, const char* what) {
    if (ref == nullptr || env->ExceptionCheck()) {
        throw std::runtime_error(std::string("JNI call failed: ") + what);
    }
    return ref;
}

static std::string to_std_string(JNIEnv* env, jstring str) {
    check_jni(env, str, "string argument");
    auto release = [env, str](const char* chars) { env->ReleaseStringUTFChars(str, chars); };
    std::unique_ptr<const char, decltype(release)> chars(
        check_jni(env, env->GetStringUTFChars(str, nullptr), "GetStringUTFChars"), release);
    return std::string(chars.get());
}

static jobjectArray new_object_array(JNIEnv* env, size_t size, const char* class_name) {
    jclass cls = check_jni(env, env->FindClass(class_name), "FindClass");
    return check_jni(env, env->NewObjectArray((jsize)size, cls, nullptr), "NewObjectArray");
}

static void set_string_element(JNIEnv* env, jobjectArray array, size_t i, const char* value) {
    env->SetObjectArrayElement(array, (jsize)i, check_jni(env, env->NewStringUTF(value), "NewStringUTF"));
}

static void check_ort_status(const OrtApi* api, OrtStatus* status) {
    if (status != nullptr) {
        std::unique_ptr<OrtStatus, decltype(OrtApi::ReleaseStatus)> guard(status, api->ReleaseStatus);
        throw std::runtime_error(api->GetErrorMessage(status));
    }
}

using TypeInfoPtr = std::unique_ptr<OrtTypeInfo, decltype(OrtApi::ReleaseTypeInfo)>;
using TensorInfoPtr =
    std::unique_ptr<OrtTensorTypeAndShapeInfo, decltype(OrtApi::ReleaseTensorTypeAndShapeInfo)>;

static std::once_flag g_init_flag;

static void init_ort_api() {
    std::call_once(g_init_flag, []() {
        g_ort = OrtGetApiBase()->GetApi(ORT_API_VERSION);
        LOGI("ORT API initialized (version %d)", ORT_API_VERSION);
        check_ort_status(g_ort, g_ort->CreateEnv(ORT_LOGGING_LEVEL_WARNING, "onnx_inference", &g_env));
        LOGI("Global OrtEnv created");
    });
}

// Copies a name that ONNX Runtime allocated, then frees the original.
static std::string take_ort_name(OrtAllocator* allocator, char* name) {
    auto free_name = [allocator](char* p) {
        OrtStatus* status = g_ort->AllocatorFree(allocator, p);
        if (status) g_ort->ReleaseStatus(status);
    };
    std::unique_ptr<char, decltype(free_name)> guard(name, free_name);
    return std::string(name);
}

// Reads the element type, then releases type_info.
static ONNXTensorElementDataType take_tensor_type(OrtTypeInfo* type_info, const std::string& name) {
    TypeInfoPtr guard(type_info, g_ort->ReleaseTypeInfo);
    const OrtTensorTypeAndShapeInfo* tensor_info = nullptr;
    check_ort_status(g_ort, g_ort->CastTypeInfoToTensorInfo(type_info, &tensor_info));
    // ONNX Runtime reports success with a null result for sequences and maps
    if (tensor_info == nullptr) throw std::runtime_error("Not a tensor: " + name);
    ONNXTensorElementDataType elem_type;
    check_ort_status(g_ort, g_ort->GetTensorElementType(tensor_info, &elem_type));
    return elem_type;
}

static std::shared_ptr<SessionData> find_session(const std::string& session_id) {
    std::lock_guard<std::mutex> lock(g_mutex);
    auto it = g_sessions.find(session_id);
    if (it == g_sessions.end()) {
        throw std::runtime_error("Session not found: " + session_id);
    }
    return it->second;
}

static const char* type_to_string(ONNXTensorElementDataType type) {
    switch (type) {
        case ONNX_TENSOR_ELEMENT_DATA_TYPE_FLOAT: return "float32";
        case ONNX_TENSOR_ELEMENT_DATA_TYPE_INT32: return "int32";
        case ONNX_TENSOR_ELEMENT_DATA_TYPE_INT64: return "int64";
        case ONNX_TENSOR_ELEMENT_DATA_TYPE_UINT8: return "uint8";
        case ONNX_TENSOR_ELEMENT_DATA_TYPE_INT8: return "int8";
        case ONNX_TENSOR_ELEMENT_DATA_TYPE_DOUBLE: return "float64";
        case ONNX_TENSOR_ELEMENT_DATA_TYPE_BOOL: return "bool";
        default: return "unknown";
    }
}

static jobjectArray names_to_java(JNIEnv* env, const std::vector<std::string>& names) {
    jobjectArray result = new_object_array(env, names.size(), "java/lang/String");
    for (size_t i = 0; i < names.size(); i++) {
        set_string_element(env, result, i, names[i].c_str());
    }
    return result;
}

static jobjectArray types_to_java(JNIEnv* env, const std::vector<ONNXTensorElementDataType>& types) {
    jobjectArray result = new_object_array(env, types.size(), "java/lang/String");
    for (size_t i = 0; i < types.size(); i++) {
        set_string_element(env, result, i, type_to_string(types[i]));
    }
    return result;
}

extern "C" {

JNIEXPORT jstring JNICALL
Java_net_siteed_sherpaonnx_handlers_OnnxInferenceHandler_nativeCreateSession(
    JNIEnv* env, jobject /* thiz */, jstring model_path, jint num_threads) {

    try {
        init_ort_api();

        std::string model_path_str = to_std_string(env, model_path);

        SessionData data;

        check_ort_status(g_ort, g_ort->CreateSessionOptions(&data.session_options));
        check_ort_status(g_ort, g_ort->SetIntraOpNumThreads(data.session_options, num_threads));
        check_ort_status(g_ort, g_ort->SetSessionGraphOptimizationLevel(data.session_options, ORT_ENABLE_ALL));

        LOGI("Creating session from: %s", model_path_str.c_str());
        check_ort_status(g_ort, g_ort->CreateSession(g_env, model_path_str.c_str(), data.session_options, &data.session));

        OrtAllocator* allocator;
        check_ort_status(g_ort, g_ort->GetAllocatorWithDefaultOptions(&allocator));

        // Get input info
        size_t num_inputs;
        check_ort_status(g_ort, g_ort->SessionGetInputCount(data.session, &num_inputs));
        for (size_t i = 0; i < num_inputs; i++) {
            char* name;
            check_ort_status(g_ort, g_ort->SessionGetInputName(data.session, i, allocator, &name));
            data.input_names.push_back(take_ort_name(allocator, name));

            OrtTypeInfo* type_info;
            check_ort_status(g_ort, g_ort->SessionGetInputTypeInfo(data.session, i, &type_info));
            data.input_types.push_back(take_tensor_type(type_info, data.input_names.back()));
        }

        // Get output info
        size_t num_outputs;
        check_ort_status(g_ort, g_ort->SessionGetOutputCount(data.session, &num_outputs));
        for (size_t i = 0; i < num_outputs; i++) {
            char* name;
            check_ort_status(g_ort, g_ort->SessionGetOutputName(data.session, i, allocator, &name));
            data.output_names.push_back(take_ort_name(allocator, name));

            OrtTypeInfo* type_info;
            check_ort_status(g_ort, g_ort->SessionGetOutputTypeInfo(data.session, i, &type_info));
            data.output_types.push_back(take_tensor_type(type_info, data.output_names.back()));
        }

        int id = g_session_counter.fetch_add(1);
        std::string session_id = "session_" + std::to_string(id);

        // Create the Java string first so a failure here does not leave an unreachable session
        jstring result = check_jni(env, env->NewStringUTF(session_id.c_str()), "NewStringUTF");

        {
            std::lock_guard<std::mutex> lock(g_mutex);
            g_sessions[session_id] = std::make_shared<SessionData>(std::move(data));
        }

        LOGI("Session created: %s (inputs=%zu, outputs=%zu)", session_id.c_str(), num_inputs, num_outputs);
        return result;

    } catch (...) {
        throw_as_jni_exception(env, std::current_exception(), "createSession");
        return nullptr;
    }
}

JNIEXPORT jobjectArray JNICALL
Java_net_siteed_sherpaonnx_handlers_OnnxInferenceHandler_nativeGetInputNames(
    JNIEnv* env, jobject /* thiz */, jstring session_id_j) {

    try {
        return names_to_java(env, find_session(to_std_string(env, session_id_j))->input_names);
    } catch (...) {
        throw_as_jni_exception(env, std::current_exception(), "getInputNames");
        return nullptr;
    }
}

JNIEXPORT jobjectArray JNICALL
Java_net_siteed_sherpaonnx_handlers_OnnxInferenceHandler_nativeGetOutputNames(
    JNIEnv* env, jobject /* thiz */, jstring session_id_j) {

    try {
        return names_to_java(env, find_session(to_std_string(env, session_id_j))->output_names);
    } catch (...) {
        throw_as_jni_exception(env, std::current_exception(), "getOutputNames");
        return nullptr;
    }
}

JNIEXPORT jobjectArray JNICALL
Java_net_siteed_sherpaonnx_handlers_OnnxInferenceHandler_nativeGetInputTypes(
    JNIEnv* env, jobject /* thiz */, jstring session_id_j) {

    try {
        return types_to_java(env, find_session(to_std_string(env, session_id_j))->input_types);
    } catch (...) {
        throw_as_jni_exception(env, std::current_exception(), "getInputTypes");
        return nullptr;
    }
}

JNIEXPORT jobjectArray JNICALL
Java_net_siteed_sherpaonnx_handlers_OnnxInferenceHandler_nativeGetOutputTypes(
    JNIEnv* env, jobject /* thiz */, jstring session_id_j) {

    try {
        return types_to_java(env, find_session(to_std_string(env, session_id_j))->output_types);
    } catch (...) {
        throw_as_jni_exception(env, std::current_exception(), "getOutputTypes");
        return nullptr;
    }
}

static size_t element_size_for_type(ONNXTensorElementDataType type) {
    switch (type) {
        case ONNX_TENSOR_ELEMENT_DATA_TYPE_FLOAT: return 4;
        case ONNX_TENSOR_ELEMENT_DATA_TYPE_INT32: return 4;
        case ONNX_TENSOR_ELEMENT_DATA_TYPE_INT64: return 8;
        case ONNX_TENSOR_ELEMENT_DATA_TYPE_UINT8: return 1;
        case ONNX_TENSOR_ELEMENT_DATA_TYPE_INT8: return 1;
        case ONNX_TENSOR_ELEMENT_DATA_TYPE_DOUBLE: return 8;
        case ONNX_TENSOR_ELEMENT_DATA_TYPE_BOOL: return 1;
        default:
            throw std::runtime_error("Unsupported tensor element type: " + std::to_string((int)type));
    }
}

static ONNXTensorElementDataType type_from_string(const char* type_str) {
    if (strcmp(type_str, "float32") == 0) return ONNX_TENSOR_ELEMENT_DATA_TYPE_FLOAT;
    if (strcmp(type_str, "int32") == 0) return ONNX_TENSOR_ELEMENT_DATA_TYPE_INT32;
    if (strcmp(type_str, "int64") == 0) return ONNX_TENSOR_ELEMENT_DATA_TYPE_INT64;
    if (strcmp(type_str, "uint8") == 0) return ONNX_TENSOR_ELEMENT_DATA_TYPE_UINT8;
    if (strcmp(type_str, "int8") == 0) return ONNX_TENSOR_ELEMENT_DATA_TYPE_INT8;
    if (strcmp(type_str, "float64") == 0) return ONNX_TENSOR_ELEMENT_DATA_TYPE_DOUBLE;
    if (strcmp(type_str, "bool") == 0) return ONNX_TENSOR_ELEMENT_DATA_TYPE_BOOL;
    return ONNX_TENSOR_ELEMENT_DATA_TYPE_UNDEFINED;
}

// Owns what nativeRunSession acquires, so every exit path releases it.
struct RunResources {
    struct InputRef { jbyteArray data_j; jbyte* data_ptr; };

    JNIEnv* env;
    OrtMemoryInfo* memory_info = nullptr;
    std::vector<OrtValue*> input_tensors;
    std::vector<InputRef> input_refs;
    std::vector<OrtValue*> output_tensors;

    explicit RunResources(JNIEnv* e) : env(e) {}
    RunResources(const RunResources&) = delete;
    RunResources& operator=(const RunResources&) = delete;

    ~RunResources() {
        release_inputs();
        for (auto* t : output_tensors) { if (t) g_ort->ReleaseValue(t); }
    }

    // Safe to call twice. The Release* JNI calls are legal with a Java exception pending.
    void release_inputs() {
        for (auto* t : input_tensors) { if (t) g_ort->ReleaseValue(t); }
        input_tensors.clear();
        for (auto& ref : input_refs) {
            if (ref.data_ptr) env->ReleaseByteArrayElements(ref.data_j, ref.data_ptr, JNI_ABORT);
        }
        input_refs.clear();
        if (memory_info) g_ort->ReleaseMemoryInfo(memory_info);
        memory_info = nullptr;
    }
};

// nativeRunSession:
// inputNames: String[], inputTypes: String[], inputShapes: int[][], inputData: byte[][]
// Returns: RunResult object with outputNames, outputTypes, outputShapes, outputData
JNIEXPORT jobject JNICALL
Java_net_siteed_sherpaonnx_handlers_OnnxInferenceHandler_nativeRunSession(
    JNIEnv* env, jobject /* thiz */, jstring session_id_j,
    jobjectArray input_names_j, jobjectArray input_types_j,
    jobjectArray input_shapes_j, jobjectArray input_data_j) {

    try {
        std::string session_id = to_std_string(env, session_id_j);
        std::shared_ptr<SessionData> session_data = find_session(session_id);

        RunResources res(env);

        OrtAllocator* allocator;
        check_ort_status(g_ort, g_ort->GetAllocatorWithDefaultOptions(&allocator));

        check_ort_status(g_ort, g_ort->CreateCpuMemoryInfo(OrtArenaAllocator, OrtMemTypeDefault, &res.memory_info));

        int num_inputs = env->GetArrayLength(input_names_j);

        res.input_tensors.resize(num_inputs, nullptr);
        res.input_refs.resize(num_inputs, {nullptr, nullptr});
        std::vector<const char*> input_name_ptrs(num_inputs);
        std::vector<std::string> input_name_strs(num_inputs);

        for (int i = 0; i < num_inputs; i++) {
            // Get input name
            jstring name_j = (jstring)env->GetObjectArrayElement(input_names_j, i);
            input_name_strs[i] = to_std_string(env, name_j);
            input_name_ptrs[i] = input_name_strs[i].c_str();

            // Get input type
            jstring type_j = (jstring)env->GetObjectArrayElement(input_types_j, i);
            ONNXTensorElementDataType elem_type = type_from_string(to_std_string(env, type_j).c_str());

            if (elem_type == ONNX_TENSOR_ELEMENT_DATA_TYPE_UNDEFINED) {
                throw std::runtime_error("Unsupported tensor type for input: " + input_name_strs[i]);
            }

            // Get shape
            jintArray shape_j = (jintArray)check_jni(env, env->GetObjectArrayElement(input_shapes_j, i), "input shape");
            int num_dims = env->GetArrayLength(shape_j);
            std::vector<jint> shape_data(num_dims);
            env->GetIntArrayRegion(shape_j, 0, num_dims, shape_data.data());
            std::vector<int64_t> shape(num_dims);
            size_t total_elements = 1;
            for (int d = 0; d < num_dims; d++) {
                shape[d] = shape_data[d];
                total_elements *= shape_data[d];
            }

            // Get data — keep reference alive until after OrtRun
            jbyteArray data_j = (jbyteArray)check_jni(env, env->GetObjectArrayElement(input_data_j, i), "input data");
            int data_len = env->GetArrayLength(data_j);
            jbyte* data_ptr = check_jni(env, env->GetByteArrayElements(data_j, nullptr), "GetByteArrayElements");
            res.input_refs[i] = {data_j, data_ptr};

            size_t expected_size = total_elements * element_size_for_type(elem_type);
            if ((size_t)data_len != expected_size) {
                std::ostringstream oss;
                oss << "Data size mismatch for input " << input_name_strs[i]
                    << ": expected " << expected_size << " bytes, got " << data_len;
                throw std::runtime_error(oss.str());
            }

            check_ort_status(g_ort, g_ort->CreateTensorWithDataAsOrtValue(
                res.memory_info, (void*)data_ptr, data_len,
                shape.data(), num_dims, elem_type, &res.input_tensors[i]));
        }

        // Prepare output names
        size_t num_outputs = session_data->output_names.size();
        std::vector<const char*> output_name_ptrs(num_outputs);
        for (size_t i = 0; i < num_outputs; i++) {
            output_name_ptrs[i] = session_data->output_names[i].c_str();
        }

        // Run
        res.output_tensors.resize(num_outputs, nullptr);
        LOGI("Running session %s with %d inputs, %zu outputs", session_id.c_str(), num_inputs, num_outputs);

        check_ort_status(g_ort, g_ort->Run(
            session_data->session, nullptr,
            input_name_ptrs.data(), (const OrtValue* const*)res.input_tensors.data(), num_inputs,
            output_name_ptrs.data(), num_outputs, res.output_tensors.data()));

        // Inputs are no longer needed once Run returns
        res.release_inputs();

        // Build result object: RunResult(outputNames, outputTypes, outputShapes, outputData)
        jclass result_cls = check_jni(
            env, env->FindClass("net/siteed/sherpaonnx/handlers/OnnxRunResult"), "FindClass");
        jmethodID ctor = check_jni(env, env->GetMethodID(result_cls, "<init>",
            "([Ljava/lang/String;[Ljava/lang/String;[[I[[B)V"), "GetMethodID");

        jobjectArray out_names = new_object_array(env, num_outputs, "java/lang/String");
        jobjectArray out_types = new_object_array(env, num_outputs, "java/lang/String");
        jobjectArray out_shapes = new_object_array(env, num_outputs, "[I");
        jobjectArray out_data = new_object_array(env, num_outputs, "[B");

        for (size_t i = 0; i < num_outputs; i++) {
            // Name
            set_string_element(env, out_names, i, session_data->output_names[i].c_str());

            // Get tensor info
            OrtTensorTypeAndShapeInfo* tensor_info;
            check_ort_status(g_ort, g_ort->GetTensorTypeAndShape(res.output_tensors[i], &tensor_info));
            TensorInfoPtr tensor_info_guard(tensor_info, g_ort->ReleaseTensorTypeAndShapeInfo);

            ONNXTensorElementDataType elem_type;
            check_ort_status(g_ort, g_ort->GetTensorElementType(tensor_info, &elem_type));

            set_string_element(env, out_types, i, type_to_string(elem_type));

            // Shape
            size_t num_dims;
            check_ort_status(g_ort, g_ort->GetDimensionsCount(tensor_info, &num_dims));
            std::vector<int64_t> dims(num_dims);
            check_ort_status(g_ort, g_ort->GetDimensions(tensor_info, dims.data(), num_dims));

            jintArray shape_arr = check_jni(env, env->NewIntArray(num_dims), "NewIntArray");
            std::vector<jint> shape_ints(num_dims);
            size_t total_elements = 1;
            for (size_t d = 0; d < num_dims; d++) {
                shape_ints[d] = (jint)dims[d];
                total_elements *= dims[d];
            }
            env->SetIntArrayRegion(shape_arr, 0, num_dims, shape_ints.data());
            env->SetObjectArrayElement(out_shapes, i, shape_arr);

            // Data
            void* output_data;
            check_ort_status(g_ort, g_ort->GetTensorMutableData(res.output_tensors[i], &output_data));
            size_t data_size = total_elements * element_size_for_type(elem_type);

            jbyteArray data_arr = check_jni(env, env->NewByteArray(data_size), "NewByteArray");
            env->SetByteArrayRegion(data_arr, 0, data_size, (const jbyte*)output_data);
            env->SetObjectArrayElement(out_data, i, data_arr);

            g_ort->ReleaseValue(res.output_tensors[i]);
            res.output_tensors[i] = nullptr;
        }

        LOGI("Session %s run complete", session_id.c_str());
        return env->NewObject(result_cls, ctor, out_names, out_types, out_shapes, out_data);

    } catch (...) {
        throw_as_jni_exception(env, std::current_exception(), "runSession");
        return nullptr;
    }
}

JNIEXPORT void JNICALL
Java_net_siteed_sherpaonnx_handlers_OnnxInferenceHandler_nativeReleaseSession(
    JNIEnv* env, jobject /* thiz */, jstring session_id_j) {

    try {
        std::string session_id = to_std_string(env, session_id_j);

        {
            std::lock_guard<std::mutex> lock(g_mutex);
            auto it = g_sessions.find(session_id);
            if (it == g_sessions.end()) {
                LOGI("Session already released or not found: %s", session_id.c_str());
                return;
            }
            g_sessions.erase(it);
        }
        // SessionData destructor releases ORT resources when last shared_ptr drops
        LOGI("Session released: %s", session_id.c_str());

    } catch (...) {
        throw_as_jni_exception(env, std::current_exception(), "releaseSession");
    }
}

} // extern "C"
