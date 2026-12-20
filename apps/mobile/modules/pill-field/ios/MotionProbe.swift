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

  nonisolated(unsafe) static var watched = NSHashTable<UIWindow>.weakObjects()

  static func watchTaps(_ window: UIWindow?) {
    guard let window, !watched.contains(window) else { return }
    watched.add(window)
    let tap = UITapGestureRecognizer(target: TapWatcher.shared, action: #selector(TapWatcher.tapped(_:)))
    tap.cancelsTouchesInView = false
    tap.delaysTouchesEnded = false
    window.addGestureRecognizer(tap)
    say("focus watching window")
  }

  static func after(frames: Int, _ run: @escaping () -> Void) {
    guard frames > 0 else { return run() }
    DispatchQueue.main.asyncAfter(deadline: .now() + Double(frames) / 60) { run() }
  }
}

final class TapWatcher: NSObject {
  nonisolated(unsafe) static let shared = TapWatcher()

  @objc func tapped(_ tap: UITapGestureRecognizer) {
    guard let window = tap.view as? UIWindow else { return }
    let point = tap.location(in: window)
    var chain: [String] = []
    var v = window.hitTest(point, with: nil)
    while let u = v, chain.count < 16 {
      chain.append("\(type(of: u))\(u.isUserInteractionEnabled ? "" : "!ui")")
      v = u.superview
    }
    MotionProbe.say("focus windowTap point=\(point) first=\(UIResponder.probeFirst()) chain=\(chain.joined(separator: ">"))")
  }
}

extension UIResponder {
  nonisolated(unsafe) private static weak var probeFound: UIResponder?

  static func probeFirst() -> String {
    probeFound = nil
    UIApplication.shared.sendAction(#selector(probeCapture), to: nil, from: nil, for: nil)
    return probeFound.map { String(describing: type(of: $0)) } ?? "none"
  }

  @objc private func probeCapture() {
    UIResponder.probeFound = self
  }
}
