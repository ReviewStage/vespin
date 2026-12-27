import ExpoModulesCore
import Foundation
import QuartzCore
import UIKit

private let sharesUsageDataKey = "VespinSharesUsageData"

public enum CrashReportsLaunch {
  public static func sharesUsageData() -> Bool {
    UserDefaults.standard.object(forKey: sharesUsageDataKey) as? Bool ?? true
  }
}

private func processStartedAt() -> Double? {
  var name: [Int32] = [CTL_KERN, KERN_PROC, KERN_PROC_PID, getpid()]
  var info = kinfo_proc()
  var size = MemoryLayout<kinfo_proc>.stride

  guard sysctl(&name, u_int(name.count), &info, &size, nil, 0) == 0, size > 0 else { return nil }

  let started = info.kp_proc.p_un.__p_starttime

  return Double(started.tv_sec) * 1000 + Double(started.tv_usec) / 1000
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

private struct ViewFrame: Sendable {
  let name: String
  let inWindow: CGRect

  @MainActor init(_ view: UIView) {
    name = String(String(describing: type(of: view)).prefix { $0 != "<" })
    inWindow = view.convert(view.bounds, to: nil)
  }
}

@MainActor
private func framesAround(_ mark: UIView) -> [ViewFrame] {
  guard mark.window != nil else { return [] }
  var frames: [ViewFrame] = []
  var outer = mark.superview

  while let view = outer {
    frames.append(ViewFrame(view))
    outer = view.superview
  }

  var inner = mark.superview.flatMap { largest(in: $0, besides: mark) }

  while let view = inner {
    frames.append(ViewFrame(view))
    inner = view is UIScrollView ? nil : largest(in: view, besides: mark)
  }

  return frames
}

@MainActor
private func largest(in view: UIView, besides mark: UIView) -> UIView? {
  let held = view.bounds.size

  return view.subviews
    .filter { $0 !== mark && $0.bounds.width * 3 > held.width && $0.bounds.height * 3 > held.height }
    .max { $0.bounds.width * $0.bounds.height < $1.bounds.width * $1.bounds.height }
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

    Function("installedBuildNumber") { () -> String? in
      Bundle.main.object(forInfoDictionaryKey: "CFBundleVersion") as? String
    }

    Function("installedFromTestFlight") { () -> Bool in
      Bundle.main.appStoreReceiptURL?.lastPathComponent == "sandboxReceipt"
    }

    Function("processStartedAt") { () -> Double? in
      processStartedAt()
    }

    AsyncFunction("nextFrameShownAt") { (promise: Promise) in
      NextFrame { promise.resolve($0) }.start()
    }.runOnQueue(.main)

    AsyncFunction("framesAround") { (viewTag: Int) -> [[String: Any]] in
      guard let mark = self.appContext?.findView(withTag: viewTag, ofType: UIView.self) else { return [] }

      return MainActor.assumeIsolated { framesAround(mark) }.map {
        [
          "name": $0.name, "x": $0.inWindow.minX, "y": $0.inWindow.minY,
          "width": $0.inWindow.width, "height": $0.inWindow.height,
        ]
      }
    }.runOnQueue(.main)
  }
}
