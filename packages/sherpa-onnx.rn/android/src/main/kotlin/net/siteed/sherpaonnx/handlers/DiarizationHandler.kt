/**
 * Handler for Offline Speaker Diarization functionality
 */
package net.siteed.sherpaonnx.handlers

import android.os.Debug
import android.util.Log
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.bridge.ReactApplicationContext
import com.k2fsa.sherpa.onnx.FastClusteringConfig
import com.k2fsa.sherpa.onnx.OfflineSpeakerDiarization
import com.k2fsa.sherpa.onnx.OfflineSpeakerDiarizationCallback
import com.k2fsa.sherpa.onnx.OfflineSpeakerDiarizationConfig
import com.k2fsa.sherpa.onnx.OfflineSpeakerSegmentationModelConfig
import com.k2fsa.sherpa.onnx.OfflineSpeakerSegmentationPyannoteModelConfig
import com.k2fsa.sherpa.onnx.SpeakerEmbeddingExtractorConfig
import net.siteed.sherpaonnx.SherpaOnnxImpl
import net.siteed.sherpaonnx.utils.AssetUtils
import net.siteed.sherpaonnx.utils.AudioExtractor
import java.io.File
import java.io.RandomAccessFile
import java.util.concurrent.Executors
import java.lang.Integer
import kotlin.math.max

class DiarizationHandler(private val reactContext: ReactApplicationContext) {

    private val executor = Executors.newSingleThreadExecutor()
    private var sd: OfflineSpeakerDiarization? = null

    // What the caller passed to init. Null means they left it to the library.
    private var initNumClusters: Int? = null
    private var initThreshold: Float? = null
    private var modelHasLengthRule = false

    companion object {
        private const val TAG = "SherpaOnnxDiarization"
        private const val DEFAULT_CLUSTERING_THRESHOLD = 0.5f

        /** Part of the model name, which is in the metadata at the end of the file. */
        private const val LENGTH_RULE_MODEL = "campplus_sv_en_voxceleb"
        private const val METADATA_SEARCH_BYTES = 64 * 1024

        /** Same as automaticThreshold() in src/utils/clustering.ts. */
        private fun automaticThreshold(minutes: Double): Double = when {
            minutes <= 5 -> 0.70
            minutes <= 10 -> 0.70 + (minutes - 5) * 0.044
            minutes <= 15 -> 0.92 + (minutes - 10) * 0.012
            else -> 0.98
        }

        private fun hasLengthRule(embeddingModel: File): Boolean =
            RandomAccessFile(embeddingModel, "r").use { file ->
                file.seek(max(0L, file.length() - METADATA_SEARCH_BYTES))
                val tail = ByteArray((file.length() - file.filePointer).toInt())
                file.readFully(tail)
                String(tail, Charsets.ISO_8859_1).contains(LENGTH_RULE_MODEL)
            }
    }

    /**
     * Same as resolveClustering() in src/utils/clustering.ts: what the call
     * passes wins over the init config, and a threshold is used as given.
     * [minutes] is the length of the audio actually processed.
     */
    private fun resolveClustering(numClusters: Double?, threshold: Double?, minutes: Double): FastClusteringConfig {
        val count = (numClusters?.toInt() ?: initNumClusters)?.takeIf { it > 0 } ?: -1
        val defaultThreshold = if (count == -1 && modelHasLengthRule) {
            automaticThreshold(minutes).toFloat()
        } else {
            DEFAULT_CLUSTERING_THRESHOLD
        }
        val clustering = FastClusteringConfig(
            numClusters = count,
            threshold = threshold?.toFloat() ?: initThreshold ?: defaultThreshold,
        )
        Log.i(TAG, "Clustering ${minutes * 60}s of audio: numClusters=${clustering.numClusters} threshold=${clustering.threshold}")
        return clustering
    }

    private fun applyClustering(numClusters: Double?, threshold: Double?, sampleCount: Int, sampleRate: Int) {
        val minutes = sampleCount.toDouble() / sampleRate / 60
        sd!!.setConfig(sd!!.config.copy(clustering = resolveClustering(numClusters, threshold, minutes)))
    }

    fun initDiarization(config: ReadableMap, promise: Promise) {
        if (!SherpaOnnxImpl.isLibraryLoaded) {
            promise.reject("ERR_LIBRARY_NOT_LOADED", "Sherpa ONNX library is not loaded")
            return
        }

        executor.execute {
            try {
                Log.i(TAG, "===== DIARIZATION INITIALIZATION START =====")

                val segmentationModelDir = AssetUtils.cleanFilePath(config.getString("segmentationModelDir") ?: "")
                val embeddingModelFile = AssetUtils.cleanFilePath(config.getString("embeddingModelFile") ?: "")
                val numThreads = if (config.hasKey("numThreads")) config.getInt("numThreads") else 1
                val debug = if (config.hasKey("debug")) config.getBoolean("debug") else false
                val provider = config.getString("provider") ?: "cpu"
                val minDurationOn = if (config.hasKey("minDurationOn")) config.getDouble("minDurationOn").toFloat() else 0.3f
                val minDurationOff = if (config.hasKey("minDurationOff")) config.getDouble("minDurationOff").toFloat() else 0.5f
                initNumClusters = if (config.hasKey("numClusters") && !config.isNull("numClusters")) config.getInt("numClusters") else null
                initThreshold = if (config.hasKey("threshold") && !config.isNull("threshold")) config.getDouble("threshold").toFloat() else null

                val requestedSegmentationModelFile = if (config.hasKey("segmentationModelFile") && !config.isNull("segmentationModelFile")) {
                    AssetUtils.cleanFilePath(config.getString("segmentationModelFile") ?: "")
                } else {
                    ""
                }
                val segmentationModelPath = if (requestedSegmentationModelFile.isNotEmpty()) {
                    val requestedFile = File(requestedSegmentationModelFile)
                    if (requestedFile.isAbsolute) {
                        requestedFile.absolutePath
                    } else {
                        File(segmentationModelDir, requestedSegmentationModelFile).absolutePath
                    }
                } else {
                    // Quality default: use the full precision pyannote model.
                    // model.int8.onnx remains available by explicitly passing
                    // segmentationModelFile for size/speed tradeoff cases.
                    File(segmentationModelDir, "model.onnx").absolutePath
                }

                Log.i(TAG, "segmentationModelPath=$segmentationModelPath (exists: ${File(segmentationModelPath).exists()})")
                Log.i(TAG, "embeddingModelFile=$embeddingModelFile (exists: ${File(embeddingModelFile).exists()})")

                val diarizationConfig = OfflineSpeakerDiarizationConfig(
                    segmentation = OfflineSpeakerSegmentationModelConfig(
                        pyannote = OfflineSpeakerSegmentationPyannoteModelConfig(model = segmentationModelPath),
                        numThreads = numThreads,
                        debug = debug,
                        provider = provider,
                    ),
                    embedding = SpeakerEmbeddingExtractorConfig(
                        model = embeddingModelFile,
                        numThreads = numThreads,
                        debug = debug,
                        provider = provider,
                    ),
                    minDurationOn = minDurationOn,
                    minDurationOff = minDurationOff,
                )

                // Free the previous engine before the next one takes its memory
                releaseResources()
                sd = OfflineSpeakerDiarization(config = diarizationConfig)
                modelHasLengthRule = hasLengthRule(File(embeddingModelFile))

                val sampleRate = sd!!.sampleRate()
                Log.i(TAG, "Diarization initialized, sampleRate=$sampleRate")

                val resultMap = Arguments.createMap()
                resultMap.putBoolean("success", true)
                resultMap.putInt("sampleRate", sampleRate)

                Log.i(TAG, "===== DIARIZATION INITIALIZATION COMPLETE =====")

                reactContext.runOnUiQueueThread {
                    promise.resolve(resultMap)
                }
            } catch (e: Exception) {
                Log.e(TAG, "Error initializing diarization: ${e.message}")
                e.printStackTrace()
                releaseResources()
                reactContext.runOnUiQueueThread {
                    promise.reject("ERR_DIARIZATION_INIT", "Failed to initialize diarization: ${e.message}")
                }
            }
        }
    }

    fun processDiarizationFile(filePath: String, numClusters: Double?, threshold: Double?, promise: Promise) {
        executor.execute {
            try {
                if (sd == null) throw Exception("Diarization is not initialized")

                val cleanedFilePath = AssetUtils.cleanFilePath(filePath)
                Log.i(TAG, "Processing file for diarization: $cleanedFilePath")
                val expectedSampleRate = sd!!.sampleRate()
                logMemorySnapshot("before-audio-extract")

                val audioData = AudioExtractor.extractAudioFromFile(
                    file = File(cleanedFilePath),
                    targetSampleRate = expectedSampleRate,
                )
                    ?: throw Exception("Failed to extract audio from file")

                Log.i(
                    TAG,
                    "Audio extracted: ${audioData.samples.size} samples at ${audioData.sampleRate}Hz (model expects ${expectedSampleRate}Hz)",
                )
                Log.i(
                    TAG,
                    "Audio duration prepared for diarization: ${audioData.samples.size.toDouble() / audioData.sampleRate.toDouble()}s",
                )
                logMemorySnapshot("after-audio-extract")

                applyClustering(numClusters, threshold, audioData.samples.size, audioData.sampleRate)

                val startTime = System.currentTimeMillis()
                var lastProgressBucket = -1
                val progressBucketSize = 5
                val progressCallback = OfflineSpeakerDiarizationCallback { processedChunks, totalChunks, _ ->
                    val safeTotalChunks = max(totalChunks, 1)
                    val progressPercent = ((processedChunks * 100.0f) / safeTotalChunks.toFloat()).toInt()
                    val currentBucket = progressPercent / progressBucketSize
                    if (
                        processedChunks == 1 ||
                        processedChunks >= safeTotalChunks ||
                        currentBucket > lastProgressBucket
                    ) {
                        lastProgressBucket = currentBucket
                        val elapsedMs = System.currentTimeMillis() - startTime
                        Log.i(
                            TAG,
                            "Diarization progress: ${processedChunks}/${safeTotalChunks} chunks (${progressPercent}%) after ${elapsedMs}ms",
                        )
                        if (progressPercent >= 50 && progressPercent % 25 == 0) {
                            logMemorySnapshot("progress-${progressPercent}")
                        }
                    }
                    Integer.valueOf(0)
                }
                val segments = sd!!.processWithCallback(
                    samples = audioData.samples,
                    callback = progressCallback,
                )
                val durationMs = System.currentTimeMillis() - startTime

                Log.i(TAG, "Diarization complete: ${segments.size} segments in ${durationMs}ms")
                logMemorySnapshot("after-diarization")

                val segmentsArray = Arguments.createArray()
                val speakerSet = mutableSetOf<Int>()
                for (seg in segments) {
                    val segMap = Arguments.createMap()
                    segMap.putDouble("start", seg.start.toDouble())
                    segMap.putDouble("end", seg.end.toDouble())
                    segMap.putInt("speaker", seg.speaker)
                    segmentsArray.pushMap(segMap)
                    speakerSet.add(seg.speaker)
                }

                val resultMap = Arguments.createMap()
                resultMap.putBoolean("success", true)
                resultMap.putArray("segments", segmentsArray)
                resultMap.putInt("numSpeakers", speakerSet.size)
                resultMap.putInt("durationMs", durationMs.toInt())

                reactContext.runOnUiQueueThread {
                    promise.resolve(resultMap)
                }
            } catch (e: Exception) {
                Log.e(TAG, "Error processing diarization file: ${e.message}")
                e.printStackTrace()
                reactContext.runOnUiQueueThread {
                    promise.reject("ERR_DIARIZATION_PROCESS", "Failed to process diarization file: ${e.message}")
                }
            }
        }
    }

    fun processDiarizationFileWindow(
        filePath: String,
        startTimeMs: Double,
        durationMs: Double,
        numClusters: Double?,
        threshold: Double?,
        promise: Promise
    ) {
        executor.execute {
            try {
                if (sd == null) throw Exception("Diarization is not initialized")
                if (startTimeMs < 0.0) throw Exception("startTimeMs must be >= 0")
                if (durationMs <= 0.0) throw Exception("durationMs must be > 0")

                val cleanedFilePath = AssetUtils.cleanFilePath(filePath)
                val startTimeUs = (startTimeMs * 1000.0).toLong()
                val durationUs = (durationMs * 1000.0).toLong()
                val expectedSampleRate = sd!!.sampleRate()

                Log.i(
                    TAG,
                    "Processing diarization window: file=$cleanedFilePath startMs=$startTimeMs durationMs=$durationMs",
                )
                logMemorySnapshot("window-before-audio-extract")

                val audioData = AudioExtractor.extractAudioWindowFromFile(
                    file = File(cleanedFilePath),
                    startTimeUs = startTimeUs,
                    maxDurationUs = durationUs,
                    targetSampleRate = expectedSampleRate,
                )
                    ?: throw Exception("Failed to extract audio window from file")

                Log.i(
                    TAG,
                    "Audio window extracted: ${audioData.samples.size} samples at ${audioData.sampleRate}Hz",
                )
                logMemorySnapshot("window-after-audio-extract")

                applyClustering(numClusters, threshold, audioData.samples.size, audioData.sampleRate)

                val startedAt = System.currentTimeMillis()
                val segments = sd!!.processWithCallback(
                    samples = audioData.samples,
                    callback = OfflineSpeakerDiarizationCallback { _, _, _ -> Integer.valueOf(0) },
                )
                val processDurationMs = System.currentTimeMillis() - startedAt
                val offsetSeconds = startTimeMs / 1000.0

                Log.i(TAG, "Diarization window complete: ${segments.size} segments in ${processDurationMs}ms")
                logMemorySnapshot("window-after-diarization")

                val segmentsArray = Arguments.createArray()
                val speakerSet = mutableSetOf<Int>()
                for (seg in segments) {
                    val segMap = Arguments.createMap()
                    segMap.putDouble("start", seg.start.toDouble() + offsetSeconds)
                    segMap.putDouble("end", seg.end.toDouble() + offsetSeconds)
                    segMap.putInt("speaker", seg.speaker)
                    segmentsArray.pushMap(segMap)
                    speakerSet.add(seg.speaker)
                }

                val resultMap = Arguments.createMap()
                resultMap.putBoolean("success", true)
                resultMap.putArray("segments", segmentsArray)
                resultMap.putInt("numSpeakers", speakerSet.size)
                resultMap.putInt("durationMs", processDurationMs.toInt())
                resultMap.putDouble("startTimeMs", startTimeMs)
                resultMap.putDouble("windowDurationMs", durationMs)
                resultMap.putInt("sampleRate", audioData.sampleRate)
                resultMap.putInt("samples", audioData.samples.size)

                reactContext.runOnUiQueueThread {
                    promise.resolve(resultMap)
                }
            } catch (e: Exception) {
                Log.e(TAG, "Error processing diarization file window: ${e.message}")
                e.printStackTrace()
                reactContext.runOnUiQueueThread {
                    promise.reject("ERR_DIARIZATION_PROCESS_WINDOW", "Failed to process diarization file window: ${e.message}")
                }
            }
        }
    }

    fun releaseDiarization(promise: Promise) {
        executor.execute {
            try {
                releaseResources()
                val resultMap = Arguments.createMap()
                resultMap.putBoolean("released", true)
                reactContext.runOnUiQueueThread {
                    promise.resolve(resultMap)
                }
            } catch (e: Exception) {
                Log.e(TAG, "Error releasing diarization: ${e.message}")
                reactContext.runOnUiQueueThread {
                    promise.reject("ERR_DIARIZATION_RELEASE", "Failed to release diarization: ${e.message}")
                }
            }
        }
    }

    private fun releaseResources() {
        try {
            sd?.release()
            sd = null
            Log.i(TAG, "Diarization resources released")
        } catch (e: Exception) {
            Log.e(TAG, "Error in releaseResources: ${e.message}")
        }
    }

    private fun logMemorySnapshot(stage: String) {
        val runtime = Runtime.getRuntime()
        val javaUsedBytes = runtime.totalMemory() - runtime.freeMemory()
        val javaMaxBytes = runtime.maxMemory()
        val nativeBytes = Debug.getNativeHeapAllocatedSize()
        Log.i(
            TAG,
            "Memory[$stage]: javaUsedMb=${javaUsedBytes / (1024 * 1024)} javaMaxMb=${javaMaxBytes / (1024 * 1024)} nativeMb=${nativeBytes / (1024 * 1024)}",
        )
    }
}
