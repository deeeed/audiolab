# libtinyasr-jni.so looks these up by name.
-keep class net.siteed.tinyasr.TinyAsrNative { native <methods>; }
-keep class net.siteed.tinyasr.TinyAsrException { <init>(byte[], byte[]); }
# Keeping the interface keeps the name in its implementations, also in the ones R8 makes from lambdas.
-keep interface net.siteed.tinyasr.TinyAsrProgressListener { *; }
