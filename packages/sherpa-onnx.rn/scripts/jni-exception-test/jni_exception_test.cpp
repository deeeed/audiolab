// Fails every JNI and ONNX Runtime call that onnx_inference_jni.cpp makes, one at a time, and
// checks that each entry point reports a Java exception, leaks nothing and makes no illegal
// JNI call. Run with ./run.sh.
#include <cstdarg>
#include <cstdio>
#include <cstdlib>
#include <map>
#include <new>
#include <set>

#include "../../android/src/main/cpp/onnx_inference_jni.cpp"

#define CHECK(cond) \
    do { \
        if (!(cond)) { \
            std::fprintf(stderr, "FAIL %s:%d [%s] %s\n", __FILE__, __LINE__, g_case.c_str(), #cond); \
            std::fflush(stdout); \
            std::_Exit(1); \
        } \
    } while (0)

static std::string g_case;

// Makes the next allocation throw, to test copies that run out of memory.
static bool g_fail_new = false;
void* operator new(size_t size) {
    void* p = g_fail_new ? nullptr : std::malloc(size ? size : 1);
    g_fail_new = false;
    if (p == nullptr) throw std::bad_alloc();
    return p;
}
void operator delete(void* p) noexcept { std::free(p); }
void operator delete(void* p, size_t) noexcept { std::free(p); }

// ---- fault injection ----
// REPORT is the API's own error: null plus a pending exception for JNI, an OrtStatus for ORT.
enum class Fault { REPORT, STD_EXCEPTION, INT };
static int g_calls = 0;
static int g_fail_at = 0;  // 1-based call to fail, 0 for none
static Fault g_fault = Fault::REPORT;

// True when the current call must report an error.
static bool fault_here() {
    if (++g_calls != g_fail_at) return false;
    if (g_fault == Fault::STD_EXCEPTION) throw std::runtime_error("injected");
    if (g_fault == Fault::INT) throw 42;
    return true;
}

// ---- native resources that must be released ----
static std::multiset<std::string> g_live;
static std::map<std::string, int> g_released;

template <typename T>
static T* acquire(const char* kind) {
    g_live.insert(kind);
    return reinterpret_cast<T*>(new std::string(kind));
}

template <typename T>
static void release(T* p) {
    CHECK(p != nullptr);
    auto* kind = reinterpret_cast<std::string*>(p);
    auto it = g_live.find(*kind);
    CHECK(it != g_live.end());
    g_live.erase(it);
    g_released[*kind]++;
    delete kind;
}

// ---- JNI ----
struct Str : _jstring { std::string value; };
struct Objects : _jobjectArray { std::vector<jobject> items; };
struct Ints : _jintArray { std::vector<jint> items; };
struct Bytes : _jbyteArray { std::vector<jbyte> items; };

static bool g_pending = false;
static bool g_java_fault = false;  // the pending exception came from a failed JNI call
static bool g_no_classes = false;
static int g_throw_new = 0;
static std::string g_message;
static _jobject g_result;
static std::vector<Objects*> g_result_args;  // names, types, shapes, data

static std::map<std::string, _jclass> g_classes;
static std::map<const _jobject*, std::string> g_types;  // class of each value; component class of each object array
static const char* const kString = "java/lang/String";

static const std::string& class_name(jclass cls) {
    for (auto& entry : g_classes) {
        if (&entry.second == cls) return entry.first;
    }
    CHECK(!"unknown class");
    std::abort();
}

// Most JNI functions are undefined behaviour with an exception pending.
static bool jni_fails() {
    CHECK(!g_pending);
    if (!fault_here()) return false;
    g_pending = true;
    g_java_fault = true;
    return true;
}

// Java objects belong to the garbage collector, so the test never frees them.
static jstring str(const char* value) {
    auto* s = new Str;
    s->value = value;
    g_types[s] = kString;
    return s;
}

template <typename Array, typename Item>
static Array* array_of(std::vector<Item> items) {
    auto* a = new Array;
    a->length = (jsize)items.size();
    a->items = std::move(items);
    return a;
}

bool JNIEnv::ExceptionCheck() { return g_pending; }
jclass JNIEnv::FindClass(const char* name) {
    if (g_no_classes) {
        CHECK(!g_pending);
        return nullptr;
    }
    return jni_fails() ? nullptr : &g_classes[name];
}
jint JNIEnv::ThrowNew(jclass cls, const char* msg) {
    CHECK(!g_pending);
    CHECK(cls != nullptr);
    g_pending = true;
    g_throw_new++;
    g_message = msg;
    return 0;
}
jmethodID JNIEnv::GetMethodID(jclass cls, const char*, const char*) {
    CHECK(cls != nullptr);
    return jni_fails() ? nullptr : reinterpret_cast<jmethodID>(&g_result);
}
jobject JNIEnv::NewObject(jclass cls, jmethodID ctor, ...) {
    CHECK(cls != nullptr && ctor != nullptr);
    va_list args;
    va_start(args, ctor);
    g_result_args.clear();
    for (int i = 0; i < 4; i++) g_result_args.push_back(static_cast<Objects*>(va_arg(args, jobjectArray)));
    va_end(args);
    return jni_fails() ? nullptr : &g_result;
}
jstring JNIEnv::NewStringUTF(const char* chars) { return jni_fails() ? nullptr : str(chars); }
const char* JNIEnv::GetStringUTFChars(jstring s, jboolean*) {
    CHECK(s != nullptr);
    if (jni_fails()) return nullptr;
    g_live.insert("chars");
    return static_cast<Str*>(s)->value.c_str();
}
void JNIEnv::ReleaseStringUTFChars(jstring s, const char* chars) {
    CHECK(s != nullptr && chars != nullptr);
    CHECK(g_live.count("chars") > 0);
    g_live.erase(g_live.find("chars"));
}
jsize JNIEnv::GetArrayLength(jarray array) {
    CHECK(array != nullptr && !g_pending);
    return array->length;
}
jobjectArray JNIEnv::NewObjectArray(jsize size, jclass cls, jobject) {
    CHECK(cls != nullptr);
    if (jni_fails()) return nullptr;
    auto* array = array_of<Objects>(std::vector<jobject>(size));
    g_types[array] = class_name(cls);
    return array;
}
jobject JNIEnv::GetObjectArrayElement(jobjectArray array, jsize i) {
    CHECK(array != nullptr);
    return jni_fails() ? nullptr : static_cast<Objects*>(array)->items.at(i);
}
void JNIEnv::SetObjectArrayElement(jobjectArray array, jsize i, jobject value) {
    CHECK(array != nullptr && value != nullptr && !g_pending);
    CHECK(g_types.at(array) == g_types.at(value));  // ArrayStoreException
    static_cast<Objects*>(array)->items.at(i) = value;
}
jintArray JNIEnv::NewIntArray(jsize size) {
    if (jni_fails()) return nullptr;
    auto* array = array_of<Ints>(std::vector<jint>(size));
    g_types[array] = "[I";
    return array;
}
void JNIEnv::GetIntArrayRegion(jintArray array, jsize start, jsize len, jint* out) {
    CHECK(array != nullptr && !g_pending);
    for (jsize i = 0; i < len; i++) out[i] = static_cast<Ints*>(array)->items.at(start + i);
}
void JNIEnv::SetIntArrayRegion(jintArray array, jsize start, jsize len, const jint* in) {
    CHECK(array != nullptr && !g_pending);
    for (jsize i = 0; i < len; i++) static_cast<Ints*>(array)->items.at(start + i) = in[i];
}
jbyteArray JNIEnv::NewByteArray(jsize size) {
    if (jni_fails()) return nullptr;
    auto* array = array_of<Bytes>(std::vector<jbyte>(size));
    g_types[array] = "[B";
    return array;
}
static std::string bytes_key(const jbyte* data) {
    return "bytes " + std::to_string(reinterpret_cast<uintptr_t>(data));
}
jbyte* JNIEnv::GetByteArrayElements(jbyteArray array, jboolean*) {
    CHECK(array != nullptr);
    if (jni_fails()) return nullptr;
    jbyte* data = static_cast<Bytes*>(array)->items.data();
    g_live.insert(bytes_key(data));
    return data;
}
void JNIEnv::ReleaseByteArrayElements(jbyteArray array, jbyte* data, jint mode) {
    CHECK(data != nullptr && data == static_cast<Bytes*>(array)->items.data() && mode == JNI_ABORT);
    CHECK(g_live.erase(bytes_key(data)) == 1);
    g_released["bytes"]++;
}
void JNIEnv::SetByteArrayRegion(jbyteArray array, jsize start, jsize len, const jbyte* in) {
    CHECK(array != nullptr && !g_pending);
    for (jsize i = 0; i < len; i++) static_cast<Bytes*>(array)->items.at(start + i) = in[i];
}

// ---- ONNX Runtime: a model with two float inputs and two float outputs of shape [2] ----
static OrtStatus* ort_status() { return fault_here() ? acquire<OrtStatus>("status") : nullptr; }

template <typename T>
static OrtStatus* ort_new(const char* kind, T** out) {
    OrtStatus* status = ort_status();
    if (status == nullptr) *out = acquire<T>(kind);
    return status;
}

template <typename T>
static OrtStatus* ort_get(T* out, T value) {
    OrtStatus* status = ort_status();
    if (status == nullptr) *out = value;
    return status;
}

static const char kLongText[] = "text that is too long for the small string buffer of std::string";
static char* g_name = nullptr;  // each name is freed before the next is read
static char* new_name() {
    CHECK(g_name == nullptr);
    g_live.insert("name");
    return g_name = strdup(kLongText);
}
static bool g_not_a_tensor = false;
static char g_tensor_info;
static float g_output[] = {1.0f, 2.0f};

static OrtStatus* get_name(const OrtSession*, size_t, OrtAllocator*, char** out) {
    OrtStatus* status = ort_status();
    if (status == nullptr) {
        *out = new_name();
    }
    return status;
}
static OrtStatus* get_count(const OrtSession*, size_t* out) { return ort_get<size_t>(out, 2); }
static OrtStatus* get_type_info(const OrtSession*, size_t, OrtTypeInfo** out) {
    return ort_new("type_info", out);
}

static OrtApi make_api() {
    OrtApi api{};
    api.GetErrorMessage = [](const OrtStatus*) { return g_fail_at ? "injected" : kLongText; };
    api.CreateEnv = [](OrtLoggingLevel, const char*, OrtEnv** out) { return ort_new("env", out); };
    api.CreateSessionOptions = [](OrtSessionOptions** out) { return ort_new("options", out); };
    api.SetIntraOpNumThreads = [](OrtSessionOptions*, int) { return ort_status(); };
    api.SetSessionGraphOptimizationLevel = [](OrtSessionOptions*, GraphOptimizationLevel) {
        return ort_status();
    };
    api.CreateSession = [](const OrtEnv*, const char*, const OrtSessionOptions*, OrtSession** out) {
        return ort_new("session", out);
    };
    api.GetAllocatorWithDefaultOptions = [](OrtAllocator** out) {
        return ort_get<OrtAllocator*>(out, nullptr);
    };
    api.AllocatorFree = [](OrtAllocator*, void* name) -> OrtStatus* {
        CHECK(name != nullptr && name == g_name);
        g_name = nullptr;
        g_live.erase("name");
        std::free(name);
        return nullptr;
    };
    api.SessionGetInputCount = get_count;
    api.SessionGetOutputCount = get_count;
    api.SessionGetInputName = get_name;
    api.SessionGetOutputName = get_name;
    api.SessionGetInputTypeInfo = get_type_info;
    api.SessionGetOutputTypeInfo = get_type_info;
    api.CastTypeInfoToTensorInfo = [](const OrtTypeInfo*, const OrtTensorTypeAndShapeInfo** out) {
        auto* info = reinterpret_cast<const OrtTensorTypeAndShapeInfo*>(&g_tensor_info);
        return ort_get<const OrtTensorTypeAndShapeInfo*>(out, g_not_a_tensor ? nullptr : info);
    };
    api.GetTensorElementType = [](const OrtTensorTypeAndShapeInfo* info, ONNXTensorElementDataType* out) {
        CHECK(info != nullptr);
        return ort_get(out, ONNX_TENSOR_ELEMENT_DATA_TYPE_FLOAT);
    };
    api.CreateCpuMemoryInfo = [](OrtAllocatorType, OrtMemType, OrtMemoryInfo** out) {
        return ort_new("memory_info", out);
    };
    api.CreateTensorWithDataAsOrtValue = [](const OrtMemoryInfo*, void*, size_t, const int64_t*, size_t,
                                            ONNXTensorElementDataType, OrtValue** out) {
        return ort_new("input", out);
    };
    // Fills the outputs before it can fail, so a failed Run has outputs to release.
    api.Run = [](OrtSession*, const OrtRunOptions*, const char* const*, const OrtValue* const*, size_t,
                 const char* const*, size_t num_outputs, OrtValue** out) {
        for (size_t i = 0; i < num_outputs; i++) out[i] = acquire<OrtValue>("output");
        return ort_status();
    };
    api.GetTensorTypeAndShape = [](const OrtValue*, OrtTensorTypeAndShapeInfo** out) {
        return ort_new("tensor_info", out);
    };
    api.GetDimensionsCount = [](const OrtTensorTypeAndShapeInfo*, size_t* out) {
        return ort_get<size_t>(out, 1);
    };
    api.GetDimensions = [](const OrtTensorTypeAndShapeInfo*, int64_t* out, size_t) {
        return ort_get<int64_t>(out, 2);
    };
    api.GetTensorMutableData = [](OrtValue*, void** out) { return ort_get<void*>(out, g_output); };
    api.ReleaseStatus = release<OrtStatus>;
    api.ReleaseSession = release<OrtSession>;
    api.ReleaseSessionOptions = release<OrtSessionOptions>;
    api.ReleaseMemoryInfo = release<OrtMemoryInfo>;
    api.ReleaseTypeInfo = release<OrtTypeInfo>;
    api.ReleaseTensorTypeAndShapeInfo = release<OrtTensorTypeAndShapeInfo>;
    api.ReleaseValue = release<OrtValue>;
    return api;
}

const OrtApiBase* OrtGetApiBase() {
    static const OrtApi api = make_api();
    static const OrtApiBase base{[](uint32_t) { return &api; }};
    return &base;
}

// ---- tests ----
#define NATIVE(name) Java_net_siteed_sherpaonnx_handlers_OnnxInferenceHandler_native##name

static JNIEnv g_jni;

static void reset(int fail_at = 0, Fault fault = Fault::REPORT) {
    g_calls = 0;
    g_fail_at = fail_at;
    g_fault = fault;
    g_pending = g_java_fault = g_no_classes = g_not_a_tensor = false;
    g_throw_new = 0;
    g_message.clear();
    g_released.clear();
}

static void check_reported(Fault fault) {
    CHECK(g_pending);
    if (g_java_fault) {
        CHECK(g_throw_new == 0);  // the original Java exception must survive
    } else {
        CHECK(g_throw_new == 1);
        CHECK(g_message == (fault == Fault::INT ? "Unknown native exception" : "injected"));
    }
}

static const std::pair<Fault, const char*> kFaults[] = {
    {Fault::REPORT, "reported error"}, {Fault::STD_EXCEPTION, "std::exception"}, {Fault::INT, "throw 42"}};

// Calls entry() with its 1st, 2nd, 3rd... JNI or ORT call failing until it makes no more calls.
// entry() returns whether it returned a value. undo() reverts a successful call.
template <typename Entry, typename Undo>
static void sweep(const char* name, Entry entry, Undo undo) {
    for (auto [fault, fault_name] : kFaults) {
        const auto before = g_live;
        int n = 1;
        for (;; n++) {
            g_case = std::string(name) + ", " + fault_name + " at call " + std::to_string(n);
            reset(n, fault);
            bool returned = entry();
            if (g_calls < n) {
                CHECK(returned && !g_pending);
                undo();
                break;
            }
            CHECK(!returned);
            check_reported(fault);
            CHECK(g_live == before);
        }
        CHECK(n > 1);
        CHECK(g_live == before);
        std::printf("ok %-15s %-15s %d failure points\n", name, fault_name, n - 1);
    }
}

static jstring create() { return NATIVE(CreateSession)(&g_jni, nullptr, str("/model.onnx"), 1); }

static void release_session(jstring id) {
    reset();
    NATIVE(ReleaseSession)(&g_jni, nullptr, id);
    CHECK(!g_pending);
}

static jobject run(jstring id) {
    auto strings = [](const char* v) { return array_of<Objects>(std::vector<jobject>{str(v), str(v)}); };
    auto shape = [] { return array_of<Ints>(std::vector<jint>{2}); };
    auto data = [] { return array_of<Bytes>(std::vector<jbyte>(8)); };
    return NATIVE(RunSession)(&g_jni, nullptr, id, strings("tensor"), strings("float32"),
                              array_of<Objects>(std::vector<jobject>{shape(), shape()}),
                              array_of<Objects>(std::vector<jobject>{data(), data()}));
}

static void test_throw_jni_exception() {
    g_case = "throw_jni_exception, exception already pending";
    reset();
    g_pending = true;
    throw_jni_exception(&g_jni, "second");  // the FindClass and ThrowNew stubs reject a pending exception
    CHECK(g_pending && g_throw_new == 0);

    g_case = "throw_jni_exception, FindClass returns null";
    reset();
    g_no_classes = true;
    throw_jni_exception(&g_jni, "lost");
    CHECK(g_throw_new == 0);
    std::printf("ok throw_jni_exception\n");
}

static void test_env_creation() {
    for (auto [fault, fault_name] : kFaults) {
        g_case = std::string("CreateEnv, ") + fault_name;
        reset(1, fault);
        CHECK(create() == nullptr);
        check_reported(fault);
        CHECK(g_live.empty());
    }
    std::printf("ok CreateEnv\n");
}

static void test_out_of_memory_copies() {
    reset();
    OrtStatus* status = acquire<OrtStatus>("status");
    char* name = new_name();
    const auto run_out = [](auto call) {
        bool thrown = false;
        g_fail_new = true;
        try {
            call();
        } catch (const std::bad_alloc&) {
            thrown = true;
        }
        CHECK(thrown);
    };
    g_case = "out of memory copying an ORT error";
    run_out([&] { check_ort_status(g_ort, status); });
    CHECK(g_live.count("status") == 0);
    g_case = "out of memory copying an ORT name";
    run_out([&] { take_ort_name(nullptr, name); });
    CHECK(g_live.count("name") == 0);
    std::printf("ok out of memory copies\n");
}

static void test_not_a_tensor() {
    g_case = "model with a non-tensor input";
    const auto before = g_live;
    reset();
    g_not_a_tensor = true;
    CHECK(create() == nullptr);
    CHECK(g_pending && g_message == std::string("Not a tensor: ") + kLongText);
    CHECK(g_live == before);
    std::printf("ok non-tensor input\n");
}

static void test_run_result(jstring id) {
    g_case = "runSession result";
    reset();
    CHECK(run(id) == &g_result);
    const std::vector<std::string> classes = {kString, kString, "[I", "[B"};
    for (size_t i = 0; i < 4; i++) CHECK(g_types.at(g_result_args[i]) == classes[i]);
    for (size_t i = 0; i < 2; i++) {
        CHECK(static_cast<Str*>(g_result_args[0]->items.at(i))->value == kLongText);
        CHECK(static_cast<Str*>(g_result_args[1]->items.at(i))->value == "float32");
        CHECK(static_cast<Ints*>(g_result_args[2]->items.at(i))->items == std::vector<jint>{2});
        auto& data = static_cast<Bytes*>(g_result_args[3]->items.at(i))->items;
        CHECK(data.size() == sizeof(g_output) && std::memcmp(data.data(), g_output, data.size()) == 0);
    }
    std::printf("ok runSession result\n");
}

// The sweep covers this too. Spelled out here because it is the case that used to abort the app.
static void test_run_cleanup(jstring id) {
    reset();
    CHECK(run(id) != nullptr);
    const int last_call = g_calls;
    int failed_runs = 0;
    for (Fault fault : {Fault::STD_EXCEPTION, Fault::INT}) {
        for (int n = 1; n <= last_call; n++) {
            g_case = "runSession cleanup at call " + std::to_string(n);
            reset(n, fault);
            CHECK(run(id) == nullptr);
            if (g_released["output"] == 2 && g_released["tensor_info"] == 0) {
                CHECK(g_released["input"] == 2);
                CHECK(g_released["bytes"] == 2);
                CHECK(g_released["memory_info"] == 1);
                failed_runs++;
            }
        }
    }
    CHECK(failed_runs > 0);
    std::printf("ok runSession cleanup\n");
}

int main() {
    test_throw_jni_exception();
    test_env_creation();

    reset();
    jstring id = create();
    CHECK(id != nullptr);

    test_out_of_memory_copies();
    test_not_a_tensor();
    test_run_result(id);

    jstring created = nullptr;
    sweep("createSession", [&] { return (created = create()) != nullptr; }, [&] { release_session(created); });

    auto nothing = [] {};
    sweep("getInputNames", [&] { return NATIVE(GetInputNames)(&g_jni, nullptr, id) != nullptr; }, nothing);
    sweep("getOutputNames", [&] { return NATIVE(GetOutputNames)(&g_jni, nullptr, id) != nullptr; }, nothing);
    sweep("getInputTypes", [&] { return NATIVE(GetInputTypes)(&g_jni, nullptr, id) != nullptr; }, nothing);
    sweep("getOutputTypes", [&] { return NATIVE(GetOutputTypes)(&g_jni, nullptr, id) != nullptr; }, nothing);
    sweep("runSession", [&] { return run(id) != nullptr; }, nothing);
    test_run_cleanup(id);
    // An unknown id keeps the session count stable. Release returns void, so read the pending flag.
    sweep("releaseSession", [&] {
        NATIVE(ReleaseSession)(&g_jni, nullptr, str("unknown"));
        return !g_pending;
    }, nothing);

    g_case = "final release";
    release_session(id);
    CHECK(g_live == std::multiset<std::string>{"env"});  // the global OrtEnv lives for the process
    std::printf("PASS\n");
}
