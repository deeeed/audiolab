package net.siteed.benchmetrics

import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.BatteryManager
import android.os.Build
import android.os.Debug
import android.os.PowerManager
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledExecutorService
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicLong

class BenchMetricsModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()
  private var sampler: ScheduledExecutorService? = null
  private val peakBytes = AtomicLong()

  override fun definition() = ModuleDefinition {
    Name("BenchMetrics")

    AsyncFunction("read") {
      val battery = context.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
      val level = battery?.getIntExtra(BatteryManager.EXTRA_LEVEL, -1) ?: -1
      val scale = battery?.getIntExtra(BatteryManager.EXTRA_SCALE, -1) ?: -1
      val tenths = battery?.getIntExtra(BatteryManager.EXTRA_TEMPERATURE, Int.MIN_VALUE) ?: Int.MIN_VALUE
      mapOf(
        "memoryMetric" to "total_pss",
        "memoryBytes" to pssBytes().toDouble(),
        "thermal" to thermal(),
        "batteryPercent" to if (level >= 0 && scale > 0) 100.0 * level / scale else null,
        "charging" to battery?.let { it.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0) != 0 },
        "batteryCelsius" to if (tenths != Int.MIN_VALUE) tenths / 10.0 else null,
        "soc" to if (Build.VERSION.SDK_INT >= 31) "${Build.SOC_MANUFACTURER} ${Build.SOC_MODEL}" else null,
        "cpuCount" to Runtime.getRuntime().availableProcessors()
      )
    }

    // Total PSS is what `dumpsys meminfo` reports. Reading it walks the page tables, so not too often.
    AsyncFunction("startPeak") {
      stopSampler()
      peakBytes.set(pssBytes())
      sampler = Executors.newSingleThreadScheduledExecutor().also {
        it.scheduleWithFixedDelay({ recordPeak() }, 500, 500, TimeUnit.MILLISECONDS)
      }
    }

    AsyncFunction("stopPeak") {
      stopSampler()
      recordPeak()
      peakBytes.get().toDouble()
    }

    OnDestroy { stopSampler() }
  }

  private fun recordPeak() {
    val now = pssBytes()
    peakBytes.updateAndGet { maxOf(it, now) }
  }

  private fun stopSampler() {
    sampler?.shutdownNow()
    sampler = null
  }

  private fun pssBytes(): Long = Debug.getPss() * 1024

  private fun thermal(): String {
    if (Build.VERSION.SDK_INT < 29) return "unknown"
    val power = context.getSystemService(Context.POWER_SERVICE) as PowerManager
    return when (power.currentThermalStatus) {
      PowerManager.THERMAL_STATUS_NONE -> "nominal"
      PowerManager.THERMAL_STATUS_LIGHT -> "light"
      PowerManager.THERMAL_STATUS_MODERATE -> "moderate"
      PowerManager.THERMAL_STATUS_SEVERE -> "severe"
      else -> "critical"
    }
  }
}
