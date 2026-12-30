package net.siteed.sherpaonnx.handlers

import android.util.Log
import com.facebook.react.bridge.ReadableMap
import com.k2fsa.sherpa.onnx.*
import net.siteed.sherpaonnx.utils.AssetUtils

/** The engine takes a 32-bit step count. A JS number can be a fraction or out of range. */
internal fun checkedNumSteps(value: Double): Int {
    val steps = value.toInt()
    require(steps >= 1 && steps.toDouble() == value) {
        "numSteps must be a whole number from 1 to ${Int.MAX_VALUE}"
    }
    return steps
}

/** Sentences per engine run, -1 for all. The engine crashes on a very large number. */
internal fun checkedMaxNumSentences(value: Double): Int {
    require(value == -1.0 || value in 1.0..10_000.0 && value % 1 == 0.0) {
        "maxNumSentences must be -1 or a whole number from 1 to 10000"
    }
    return value.toInt()
}

/** The range the engine accepts. */
internal fun checkedSilenceScale(value: Double): Float {
    require(value in 0.01..10.0) { "silenceScale must be from 0.01 to 10" }
    return value.toFloat()
}

/**
 * Turns the JS config into the engine config. To add a model, write its builder and add it
 * to [build]; [TtsModelFiles] does the file lookup and names whatever is missing.
 */
internal object TtsModels {
    private const val TAG = "SherpaOnnxTTS"

    private val DEFAULT_NAMES = mapOf("modelFile" to "model.onnx", "tokensFile" to "tokens.txt")

    /** Models that copy the voice in referenceAudioFile and cannot speak without it. */
    val NEEDS_REFERENCE_AUDIO = setOf("pocket")

    /** Models that can speak several sentences in one run. Kokoro crashes on -1. */
    val RUNS_SENTENCES_TOGETHER = setOf("vits", "matcha")

    fun build(config: ReadableMap): OfflineTtsModelConfig {
        val modelDir = AssetUtils.cleanFilePath(config.getString("modelDir").orEmpty())
        fun files(anchorKey: String = "modelFile") =
            TtsModelFiles(modelDir, anchorKey) { config.getString(it) ?: DEFAULT_NAMES[it] }

        val model = when (val type = config.getString("ttsModelType") ?: "vits") {
            "vits" -> vits(files()).apply {
                config.scale("noiseScale") { vits.noiseScale = it }
                config.scale("noiseScaleW") { vits.noiseScaleW = it }
                config.scale("lengthScale") { vits.lengthScale = it }
            }
            "matcha" -> matcha(files()).apply {
                config.scale("noiseScale") { matcha.noiseScale = it }
                config.scale("lengthScale") { matcha.lengthScale = it }
            }
            "kokoro" -> kokoro(files(), config.getString("lang").orEmpty()).apply {
                config.scale("lengthScale") { kokoro.lengthScale = it }
            }
            "kitten" -> kitten(files())
            "pocket" -> pocket(files(anchorKey = "lmMainFile"))
            else -> throw Exception("Unsupported model type: $type")
        }
        model.numThreads = if (config.hasKey("numThreads")) config.getInt("numThreads") else 1
        model.debug = config.hasKey("debug") && config.getBoolean("debug")
        return model
    }

    /** Leaves the default of the engine when the config has no such key. */
    private fun ReadableMap.scale(key: String, set: (Float) -> Unit) {
        if (hasKey(key) && !isNull(key)) set(getDouble(key).toFloat())
    }

    /** Paths of the text rules in ruleFstsFile or ruleFarsFile, which say how to read numbers and dates. */
    fun rules(config: ReadableMap, key: String): String {
        if (config.getString(key).isNullOrBlank()) return ""
        val modelDir = AssetUtils.cleanFilePath(config.getString("modelDir").orEmpty())
        return TtsModelFiles(modelDir) { config.getString(it) ?: DEFAULT_NAMES[it] }
            .rules(key, archive = key == "ruleFarsFile")
    }

    private fun vits(files: TtsModelFiles) = OfflineTtsModelConfig(
        vits = OfflineTtsVitsModelConfig(
            model = files.required("modelFile"),
            tokens = files.required("tokensFile"),
            lexicon = files.optionalList("lexiconFile", ::ignoreMissingLexicon),
            dataDir = files.directory("dataDir"),
        )
    )

    private fun matcha(files: TtsModelFiles) = OfflineTtsModelConfig(
        matcha = OfflineTtsMatchaModelConfig(
            acousticModel = files.required("modelFile"),
            // Some models have a built-in vocoder. voicesFile is the old name of vocoderFile.
            vocoder = files.optional(if (files.has("vocoderFile")) "vocoderFile" else "voicesFile"),
            tokens = files.required("tokensFile"),
            lexicon = files.optionalList("lexiconFile", ::ignoreMissingLexicon),
            dataDir = files.directory("dataDir"),
        )
    )

    private fun kokoro(files: TtsModelFiles, lang: String) = OfflineTtsModelConfig(
        kokoro = OfflineTtsKokoroModelConfig(
            model = files.required("modelFile"),
            voices = files.voices("voicesFile"),
            tokens = files.required("tokensFile"),
            lexicon = files.optionalList("lexiconFile", ::ignoreMissingLexicon),
            lang = lang,
            dataDir = files.directory("dataDir"),
        )
    )

    private fun kitten(files: TtsModelFiles) = OfflineTtsModelConfig(
        kitten = OfflineTtsKittenModelConfig(
            model = files.required("modelFile"),
            voices = files.voices("voicesFile"),
            tokens = files.required("tokensFile"),
            lexicon = files.optionalList("lexiconFile"),
        )
    )

    private fun pocket(files: TtsModelFiles) = OfflineTtsModelConfig(
        pocket = OfflineTtsPocketModelConfig(
            lmFlow = files.required("lmFlowFile"),
            lmMain = files.required("lmMainFile"),
            encoder = files.required("encoderFile"),
            decoder = files.required("decoderFile"),
            textConditioner = files.required("textConditionerFile"),
            vocabJson = files.required("vocabFile"),
            tokenScoresJson = files.required("tokenScoresFile"),
        )
    )

    /** vits, matcha and kokoro can still speak phonemeCodepoints, so a missing lexicon stays a warning. */
    private fun ignoreMissingLexicon(path: String) {
        Log.w(TAG, "Lexicon file not found, ignoring: $path")
    }
}
