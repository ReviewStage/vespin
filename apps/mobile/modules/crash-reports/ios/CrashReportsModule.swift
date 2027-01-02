import ExpoModulesCore
import Foundation
import QuartzCore

private let sharesUsageDataKey = "VespinSharesUsageData"

private let powerStateChangedEvent = "onPowerStateChanged"

public enum CrashReportsLaunch {
  public static func sharesUsageData() -> Bool {
    UserDefaults.standard.object(forKey: sharesUsageDataKey) as? Bool ?? true
  }
}

func processStartedAt() -> Double? {
  var name: [Int32] = [CTL_KERN, KERN_PROC, KERN_PROC_PID, getpid()]
  var info = kinfo_proc()
  var size = MemoryLayout<kinfo_proc>.stride

  guard sysctl(&name, u_int(name.count), &info, &size, nil, 0) == 0, size > 0 else { return nil }

  let started = info.kp_proc.p_un.__p_starttime

  return Double(started.tv_sec) * 1000 + Double(started.tv_usec) / 1000
}

private func physFootprintMegabytes() -> Double? {
  var info = task_vm_info_data_t()
  var count = mach_msg_type_number_t(
    MemoryLayout<task_vm_info_data_t>.size / MemoryLayout<integer_t>.size)
  let result = withUnsafeMutablePointer(to: &info) {
    $0.withMemoryRebound(to: integer_t.self, capacity: Int(count)) {
      task_info(mach_task_self_, task_flavor_t(TASK_VM_INFO), $0, &count)
    }
  }

  guard result == KERN_SUCCESS else { return nil }

  return Double(info.phys_footprint) / 1_048_576
}

private func thermalStateName(_ state: ProcessInfo.ThermalState) -> String? {
  switch state {
  case .nominal: "nominal"
  case .fair: "fair"
  case .serious: "serious"
  case .critical: "critical"
  @unknown default: nil
  }
}

private func powerState() -> [String: Any] {
  let process = ProcessInfo.processInfo
  var state: [String: Any] = ["lowPowerMode": process.isLowPowerModeEnabled]
  if let thermal = thermalStateName(process.thermalState) { state["thermalState"] = thermal }

  return state
}

private final class PowerStateWatch {
  private let observers: [NSObjectProtocol]

  init(changed: @escaping () -> Void) {
    // iOS posts thermal changes only to a process that read the state before it registered.
    _ = ProcessInfo.processInfo.thermalState
    observers = [
      ProcessInfo.thermalStateDidChangeNotification,
      Notification.Name.NSProcessInfoPowerStateDidChange,
    ].map { name in
      NotificationCenter.default.addObserver(forName: name, object: nil, queue: .main) { _ in changed() }
    }
  }

  deinit {
    for observer in observers { NotificationCenter.default.removeObserver(observer) }
  }
}

private final class NextFrame: NSObject {
  private let presented: (Double) -> Void

  init(presented: @escaping (Double) -> Void) {
    self.presented = presented
  }

  func start() {
    CADisplayLink(target: self, selector: #selector(tick(_:))).add(to: .main, forMode: .common)
  }

  @objc private func tick(_ link: CADisplayLink) {
    link.invalidate()
    let untilShown = link.targetTimestamp - CACurrentMediaTime()

    presented(Date().timeIntervalSince1970 * 1000 + untilShown * 1000)
  }
}

public final class CrashReportsModule: Module {
  private var powerStateWatch: PowerStateWatch?

  public func definition() -> ModuleDefinition {
    Name("CrashReports")

    Events(powerStateChangedEvent)

    // Expo calls this after addListener has returned, so a change before it is told here.
    OnStartObserving(powerStateChangedEvent) {
      DispatchQueue.main.async {
        self.powerStateWatch = PowerStateWatch { [weak self] in self?.tellPowerState() }
        self.tellPowerState()
      }
    }

    OnStopObserving(powerStateChangedEvent) {
      DispatchQueue.main.async { self.powerStateWatch = nil }
    }

    OnDestroy {
      DispatchQueue.main.async { self.powerStateWatch = nil }
    }

    Function("powerState") { () -> [String: Any] in
      powerState()
    }

    Function("sharesUsageData") { () -> Bool in
      CrashReportsLaunch.sharesUsageData()
    }

    Function("keepSharesUsageData") { (shares: Bool) in
      UserDefaults.standard.set(shares, forKey: sharesUsageDataKey)
    }

    Function("installedBuildNumber") { () -> String? in
      Bundle.main.object(forInfoDictionaryKey: "CFBundleVersion") as? String
    }

    Function("installedFromTestFlight") { () -> Bool in
      Bundle.main.appStoreReceiptURL?.lastPathComponent == "sandboxReceipt"
    }

    Function("processStartedAt") { () -> Double? in
      processStartedAt()
    }

    Function("physFootprintMegabytes") { () -> Double? in
      physFootprintMegabytes()
    }

    Function("launchTimes") { () -> [String: Double] in
      let times: [String: Double?] = [
        "preMainMs": LaunchTimes.preMainMs,
        "mainAt": LaunchTimes.mainAt,
        "finishedLaunchingAt": LaunchTimes.finishedLaunchingAt,
      ]

      return times.compactMapValues { $0 }
    }

    AsyncFunction("nextFrameShownAt") { (promise: Promise) in
      NextFrame { promise.resolve($0) }.start()
    }.runOnQueue(.main)
  }

  private func tellPowerState() {
    sendEvent(powerStateChangedEvent, powerState())
  }
}
