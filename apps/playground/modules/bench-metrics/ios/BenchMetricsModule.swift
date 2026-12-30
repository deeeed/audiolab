import ExpoModulesCore
import UIKit

public class BenchMetricsModule: Module {
  private let queue = DispatchQueue(label: "net.siteed.benchmetrics")
  private var timer: DispatchSourceTimer?
  private var peakBytes: UInt64 = 0

  public func definition() -> ModuleDefinition {
    Name("BenchMetrics")

    AsyncFunction("read") { () -> [String: Any?] in
      UIDevice.current.isBatteryMonitoringEnabled = true
      let level = UIDevice.current.batteryLevel
      let state = UIDevice.current.batteryState
      return [
        "memoryMetric": "phys_footprint",
        "memoryBytes": Double(Self.footprint()),
        "thermal": Self.thermal(ProcessInfo.processInfo.thermalState),
        "batteryPercent": level < 0 ? nil : Double((level * 100).rounded()),
        "charging": state == .unknown ? nil : state != .unplugged,
        "batteryCelsius": nil,
        "soc": nil,
        "cpuCount": ProcessInfo.processInfo.processorCount
      ]
    }.runOnQueue(.main)

    // Samples on its own queue, so a busy JavaScript thread does not hide the peak.
    AsyncFunction("startPeak") {
      self.queue.sync {
        self.timer?.cancel()
        self.peakBytes = Self.footprint()
        let timer = DispatchSource.makeTimerSource(queue: self.queue)
        timer.schedule(deadline: .now(), repeating: .milliseconds(50))
        timer.setEventHandler { [weak self] in
          guard let self else { return }
          self.peakBytes = max(self.peakBytes, Self.footprint())
        }
        timer.resume()
        self.timer = timer
      }
    }

    AsyncFunction("stopPeak") { () -> Double in
      self.queue.sync {
        self.timer?.cancel()
        self.timer = nil
        self.peakBytes = max(self.peakBytes, Self.footprint())
        return Double(self.peakBytes)
      }
    }

    OnDestroy {
      self.queue.sync {
        self.timer?.cancel()
        self.timer = nil
      }
    }
  }

  private static func footprint() -> UInt64 {
    var info = task_vm_info_data_t()
    var count = mach_msg_type_number_t(MemoryLayout<task_vm_info_data_t>.size / MemoryLayout<natural_t>.size)
    let result = withUnsafeMutablePointer(to: &info) {
      $0.withMemoryRebound(to: integer_t.self, capacity: Int(count)) {
        task_info(mach_task_self_, task_flavor_t(TASK_VM_INFO), $0, &count)
      }
    }
    return result == KERN_SUCCESS ? info.phys_footprint : 0
  }

  private static func thermal(_ state: ProcessInfo.ThermalState) -> String {
    switch state {
    case .nominal: return "nominal"
    case .fair: return "fair"
    case .serious: return "serious"
    case .critical: return "critical"
    @unknown default: return "unknown"
    }
  }
}
