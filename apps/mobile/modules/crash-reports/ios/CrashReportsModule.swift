// CrashReportsModule.swift -- whether this device shares usage data, kept where the app's launch reads it before any JavaScript runs, and when this process started, which a launch's count is timed from.
//
// Sentry's native half starts as the app launches, before React Native loads,
// so a crash before the JavaScript bundle runs is reported on the next launch
// (`src/crash-reports.ts`). The choice itself lives in the host's settings
// file, which only the JavaScript reads, and only once the bundle runs; so the
// JavaScript keeps a copy of it here, in the app's standard defaults, each
// time it reads it, and the AppDelegate's start reads that copy
// (`withCrashReportsLaunch` in `app.config.ts`). Nothing kept yet, as on a
// first launch, reads as on, as the switch is by default. Note that the start
// itself stays in the AppDelegate, as Sentry's own plugin writes it, since
// only the app's target is handed Sentry's framework search paths.

import ExpoModulesCore
import Foundation

/// The key the choice is kept under in the app's standard defaults.
private let sharesUsageDataKey = "VespinSharesUsageData"

/// What the AppDelegate reads as the app launches.
public enum CrashReportsLaunch {
  /// Whether this device shares usage data, as the JavaScript last kept it; on where nothing is kept yet.
  public static func sharesUsageData() -> Bool {
    UserDefaults.standard.object(forKey: sharesUsageDataKey) as? Bool ?? true
  }
}

/// When this process started, in epoch milliseconds, as the kernel keeps it; none where the kernel answers nothing.
///
/// Note that this is read from the kernel's own record of the process
/// (`sysctl` `KERN_PROC_PID`'s `p_starttime`), as Sentry reads its app start,
/// because React Native's own startup mark is set just before Hermes runs the
/// bundle, after the native launch a person already waited through.
private func processStartedAt() -> Double? {
  var name: [Int32] = [CTL_KERN, KERN_PROC, KERN_PROC_PID, getpid()]
  var info = kinfo_proc()
  var size = MemoryLayout<kinfo_proc>.stride

  guard sysctl(&name, u_int(name.count), &info, &size, nil, 0) == 0, size > 0 else { return nil }

  // Note that `p_starttime` is a C macro for this union member, which Swift doesn't import, so the member is read by its own name.
  let started = info.kp_proc.p_un.__p_starttime

  return Double(started.tv_sec) * 1000 + Double(started.tv_usec) / 1000
}

public final class CrashReportsModule: Module {
  public func definition() -> ModuleDefinition {
    Name("CrashReports")

    Function("sharesUsageData") { () -> Bool in
      CrashReportsLaunch.sharesUsageData()
    }

    Function("keepSharesUsageData") { (shares: Bool) in
      UserDefaults.standard.set(shares, forKey: sharesUsageDataKey)
    }

    Function("processStartedAt") { () -> Double? in
      processStartedAt()
    }
  }
}
