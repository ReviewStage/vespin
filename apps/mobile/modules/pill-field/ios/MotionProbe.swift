import ObjectiveC
import QuartzCore
import UIKit
import os

enum MotionProbe {
  static let log = Logger(subsystem: "dev.vespin.probe", category: "motion")

  static func say(_ words: String) {
    let at = String(format: "%.4f", CACurrentMediaTime())
    log.notice("PROBE \(at, privacy: .public) \(words, privacy: .public)")
  }

  static var takeDelayFrames: Int { UserDefaults.standard.integer(forKey: "probeTakeDelayFrames") }

  static var awaitLanding: Bool { UserDefaults.standard.bool(forKey: "probeAwaitLanding") }

  static var landingCap: Double {
    let ms = UserDefaults.standard.integer(forKey: "probeLandingCapMs")
    return Double(ms > 0 ? ms : 50) / 1000
  }

  static var stepNow: Bool { UserDefaults.standard.bool(forKey: "probeStepNow") }

  static let landed = Notification.Name("VespinProbeTranscriptGrew")

  static func budget(_ view: UIView) -> String {
    var cls: AnyClass? = type(of: view)
    while let c = cls {
      if let used = class_getInstanceVariable(c, "_immediateSizeUpdatesInTurn") {
        let base = Unmanaged.passUnretained(view).toOpaque()
        var words = "used=\(base.advanced(by: ivar_getOffset(used)).assumingMemoryBound(to: UInt.self).pointee)"
        if let sched = class_getInstanceVariable(c, "_sizeGuardResetScheduled") {
          words += " sched=\(base.advanced(by: ivar_getOffset(sched)).assumingMemoryBound(to: Bool.self).pointee)"
        }
        return words
      }
      cls = class_getSuperclass(c)
    }
    return "used=?"
  }

  static func after(frames: Int, _ run: @escaping () -> Void) {
    guard frames > 0 else { return run() }
    DispatchQueue.main.asyncAfter(deadline: .now() + Double(frames) / 60) { run() }
  }
}
