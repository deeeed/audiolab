/**
 * Handler for Audio Tagging functionality
 */
package net.siteed.sherpaonnx.handlers

import android.util.Log
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReadableArray
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.WritableMap
import com.k2fsa.sherpa.onnx.*
import net.siteed.sherpaonnx.SherpaOnnxImpl
import net.siteed.sherpaonnx.utils.AssetUtils
import net.siteed.sherpaonnx.utils.AudioExtractor
import java.io.File
import java.util.concurrent.Executors

class AudioTaggingHandler(private val reactContext: ReactApplicationContext) {
    
    private val executor = Executors.newSingleThreadExecutor()
    private var audioTagging: AudioTagging? = null
    // Temporarily comment out since OfflineAudioTagger might not exist
    // private var audioTagger: OfflineAudioTagger? = null
    
    companion object {
        private const val TAG = "SherpaOnnxAudioTagging"
    }
    
    /**
     * Initialize audio tagging with the provided model configuration
     */
    fun init(modelConfig: ReadableMap, promise: Promise) {
        if (!SherpaOnnxImpl.isLibraryLoaded) {
            promise.reject("ERR_LIBRARY_NOT_LOADED", "Sherpa ONNX library is not loaded")
            return
        }
        
        executor.execute {
            try {
                Log.i(TAG, "===== AUDIO TAGGING INITIALIZATION START =====")
                Log.i(TAG, "Received model config: ${modelConfig.toHashMap()}")
                
                // Extract paths from config
                val modelDir = AssetUtils.cleanFilePath(modelConfig.getString("modelDir") ?: "")
                val modelFile = modelConfig.getString("modelFile") ?: "model.onnx"
                val labelsFile = modelConfig.getString("labelsFile") ?: "labels.txt"
                val numThreads = if (modelConfig.hasKey("numThreads")) modelConfig.getInt("numThreads") else 1
                val topK = if (modelConfig.hasKey("topK")) modelConfig.getInt("topK") else 3
                val modelType = modelConfig.getString("modelType") ?: "zipformer"
                val debug = if (modelConfig.hasKey("debug")) modelConfig.getBoolean("debug") else false
                
                // Build file paths
                val modelPath = File(modelDir, modelFile).absolutePath
                val labelsPath = File(modelDir, labelsFile).absolutePath
                
                // Log file existence
                Log.i(TAG, "Model file: $modelPath (exists: ${File(modelPath).exists()})")
                Log.i(TAG, "Labels file: $labelsPath (exists: ${File(labelsPath).exists()})")
                Log.i(TAG, "Model type: $modelType")
                
                // Create audio tagging config directly with all properties
                val config = if (modelType.equals("zipformer", ignoreCase = true)) {
                    AudioTaggingConfig(
                        model = AudioTaggingModelConfig(
                            zipformer = OfflineZipformerAudioTaggingModelConfig(model = modelPath),
                            numThreads = numThreads,
                            provider = "cpu",
                            debug = debug
                        ),
                        labels = labelsPath,
                        topK = topK
                    )
                } else if (modelType.equals("ced", ignoreCase = true)) {
                    AudioTaggingConfig(
                        model = AudioTaggingModelConfig(
                            ced = modelPath,
                            numThreads = numThreads,
                            provider = "cpu",
                            debug = debug
                        ),
                        labels = labelsPath,
                        topK = topK
                    )
                } else {
                    throw Exception("Unsupported model type: $modelType. Must be 'zipformer' or 'ced'")
                }
                
                Log.i(TAG, "Initializing with config: model=$modelPath, labels=$labelsPath, topK=$topK, debug=$debug")
                
                OnnxFile.check(modelPath)

                // Free the previous engine before the next one takes its memory
                releaseResources()

                // Initialize audio tagging
                audioTagging = AudioTagging(null, config)
                
                // Check initialization
                if (audioTagging == null) {
                    throw Exception("Failed to initialize audio tagging")
                }
                
                // Get sample rate - avoid using direct property access
                val sampleRate = 16000 // Default since sampleRate() method may not exist
                
                Log.i(TAG, "Audio tagging initialized successfully with sample rate: $sampleRate")
                
                // Return success result
                val resultMap = Arguments.createMap()
                resultMap.putBoolean("success", true)
                resultMap.putInt("sampleRate", sampleRate)
                
                Log.i(TAG, "===== AUDIO TAGGING INITIALIZATION COMPLETE =====")
                
                reactContext.runOnUiQueueThread {
                    promise.resolve(resultMap)
                }
            } catch (e: Exception) {
                Log.e(TAG, "Error initializing audio tagging: ${e.message}")
                e.printStackTrace()
                
                // Release resources in case of error
                releaseResources()
                
                Log.i(TAG, "===== AUDIO TAGGING INITIALIZATION FAILED =====")
                
                reactContext.runOnUiQueueThread {
                    promise.reject("ERR_AUDIO_TAGGING_INIT", "Failed to initialize audio tagging: ${e.message}")
                }
            }
        }
    }
    
    /**
     * Process audio samples and compute their events
     */
    fun processAudioSamples(sampleRate: Int, audioBuffer: ReadableArray, topK: Int = -1, promise: Promise) {
        executor.execute {
            try {
                Log.d(TAG, "Processing audio samples - sampleRate: $sampleRate, bufferSize: ${audioBuffer.size()}, topK: $topK")
                
                val startTime = System.currentTimeMillis()
                
                // Convert ReadableArray to FloatArray
                val samples = FloatArray(audioBuffer.size())
                for (i in 0 until audioBuffer.size()) {
                    samples[i] = audioBuffer.getDouble(i).toFloat()
                }
                
                Log.d(TAG, "Converted ${samples.size} samples to FloatArray")
                
                val resultMap = tag(samples, sampleRate, topK, startTime)
                
                reactContext.runOnUiQueueThread {
                    promise.resolve(resultMap)
                }
            } catch (e: Exception) {
                Log.e(TAG, "Error processing audio samples: ${e.message}")
                e.printStackTrace()
                
                reactContext.runOnUiQueueThread {
                    promise.reject("ERR_AUDIO_TAGGING_PROCESS", "Failed to process audio samples: ${e.message}")
                }
            }
        }
    }
    
    /**
     * Compute the events of one clip. Each clip has its own stream, because a stream takes no more
     * audio after its first.
     */
    private fun tag(samples: FloatArray, sampleRate: Int, topK: Int, startTime: Long): WritableMap {
        val tagging = audioTagging ?: throw Exception("Audio tagging is not initialized")
        if (samples.isEmpty()) throw Exception("The audio is empty")
        
        val stream = tagging.createStream()
        val events = try {
            stream.acceptWaveform(samples, sampleRate)
            tagging.compute(stream, topK)
        } finally {
            stream.release()
        }
        
        val eventsArray = Arguments.createArray()
        events.forEach { event ->
            val eventMap = Arguments.createMap()
            eventMap.putString("name", event.name)
            eventMap.putString("label", event.name) // For backward compatibility
            eventMap.putDouble("prob", event.prob.toDouble())
            eventMap.putDouble("confidence", event.prob.toDouble()) // For backward compatibility
            eventMap.putDouble("probability", event.prob.toDouble()) // Additional alias
            if (event.index >= 0) {
                eventMap.putInt("index", event.index)
            }
            eventsArray.pushMap(eventMap)
        }
        
        val resultMap = Arguments.createMap()
        resultMap.putBoolean("success", true)
        resultMap.putDouble("durationMs", (System.currentTimeMillis() - startTime).toDouble())
        resultMap.putArray("events", eventsArray)
        return resultMap
    }
    
    /**
     * Process and compute audio tagging
     */
    fun processAndComputeAudioTagging(filePath: String, topK: Int = -1, promise: Promise) {
        Log.d(TAG, "Processing and computing audio tagging for file: $filePath with topK: $topK")
        processAudioFile(filePath, topK, promise)
    }
    
    /**
     * Process audio file
     */
    fun processAudioFile(filePath: String, topK: Int = -1, promise: Promise) {
        executor.execute {
            try {
                Log.d(TAG, "Processing audio file: $filePath with topK: $topK")
                val startTime = System.currentTimeMillis()
                
                if (audioTagging == null) {
                    Log.e(TAG, "Audio tagging not initialized")
                    throw Exception("Audio tagging is not initialized")
                }
                
                // Clean the file path to remove any file:/ or file:// prefixes
                val cleanedFilePath = AssetUtils.cleanFilePath(filePath)
                Log.d(TAG, "Cleaned file path: $cleanedFilePath")
                
                // Extract audio from file - fix type mismatch by creating a File object
                Log.d(TAG, "Extracting audio from file")
                val audioData = AudioExtractor.extractAudioFromFile(File(cleanedFilePath))
                    ?: throw Exception("Failed to extract audio from file: $cleanedFilePath")
                
                val resultMap = tag(audioData.samples, audioData.sampleRate, topK, startTime)
                
                Log.d(TAG, "Successfully processed audio file")
                
                reactContext.runOnUiQueueThread {
                    promise.resolve(resultMap)
                }
            } catch (e: Exception) {
                Log.e(TAG, "Error processing audio file: ${e.message}")
                e.printStackTrace()
                
                reactContext.runOnUiQueueThread {
                    promise.reject("ERR_AUDIO_TAGGING_FILE", "Failed to process audio file: ${e.message}")
                }
            }
        }
    }
    
    /**
     * Release resources
     */
    fun release(promise: Promise) {
        executor.execute {
            try {
                Log.d(TAG, "Releasing audio tagging resources")
                releaseResources()
                
                val resultMap = Arguments.createMap()
                resultMap.putBoolean("released", true)
                
                Log.d(TAG, "Successfully released resources")
                
                reactContext.runOnUiQueueThread {
                    promise.resolve(resultMap)
                }
            } catch (e: Exception) {
                Log.e(TAG, "Error releasing audio tagging: ${e.message}")
                e.printStackTrace()
                
                reactContext.runOnUiQueueThread {
                    promise.reject("ERR_AUDIO_TAGGING_RELEASE", "Failed to release audio tagging: ${e.message}")
                }
            }
        }
    }
    
    /**
     * Release resources
     */
    private fun releaseResources() {
        try {
            audioTagging?.release()
            audioTagging = null
            Log.d(TAG, "Released audio tagging")
        } catch (e: Exception) {
            Log.e(TAG, "Error releasing resources: ${e.message}")
            e.printStackTrace()
        }
    }
} 