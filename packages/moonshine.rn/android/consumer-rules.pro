# libmoonshine-jni.so looks these classes up by name.
-keep class ai.moonshine.voice.** { *; }

# Optional dependencies of Moonshine helpers that this package does not use.
-dontwarn androidx.appcompat.app.**
-dontwarn androidx.work.**
-dontwarn com.google.common.util.concurrent.**
-dontwarn okhttp3.**
