import ExpoModulesCore
import OSLog
import UIKit

private let scrollEndedEvent = "onScrollEnded"

private let log = Logger(subsystem: "dev.vespin.ios", category: "scroll-hitches")

private let clockSlop: CFTimeInterval = 0.001

@MainActor private final class ScrollWatch: NSObject {
  let list: String
  private(set) weak var scroller: UIScrollView?
  private let ended: @MainActor (ScrollWatch) -> Void
  private var link: CADisplayLink?
  private var startedAt: CFTimeInterval = 0
  private var lastAt: CFTimeInterval = 0
  private var frame: CFTimeInterval = 0
  private var due: CFTimeInterval?
  private var frames = 0
  private var late: [[String: Double]] = []

  init(list: String, scroller: UIScrollView, ended: @escaping @MainActor (ScrollWatch) -> Void) {
    self.list = list
    self.scroller = scroller
    self.ended = ended
  }

  func start() {
    let link = CADisplayLink(target: self, selector: #selector(ticked(_:)))
    link.add(to: .main, forMode: .common)
    self.link = link
    log.debug("\(self.list, privacy: .public) watched")
  }

  func stop() {
    guard let link else { return }
    link.invalidate()
    self.link = nil
    log.debug("\(self.list, privacy: .public) let go: \(self.frames) frames, \(self.late.count) late")
    ended(self)
  }

  var told: [String: Any]? {
    guard frames > 0 else { return nil }
    return ["list": list, "frames": frames, "durationMs": (lastAt - startedAt) * 1000, "late": late]
  }

  @objc private func ticked(_ link: CADisplayLink) {
    guard let scroller, scroller.window != nil, scroller.isDragging || scroller.isDecelerating else { return stop() }
    if let due {
      frames += 1
      let lateBy = link.timestamp - due
      if lateBy > clockSlop { late.append(["lateMs": lateBy * 1000, "frameMs": frame * 1000]) }
    } else {
      startedAt = link.timestamp
    }
    lastAt = link.timestamp
    due = link.targetTimestamp
    frame = link.targetTimestamp - link.timestamp
  }
}

public final class ScrollHitchesModule: Module {
  private var watch: ScrollWatch?

  public func definition() -> ModuleDefinition {
    Name("ScrollHitches")

    Events(scrollEndedEvent)

    AsyncFunction("watch") { (tag: Int, list: String) in
      let view = self.appContext?.findView(withTag: tag, ofType: UIView.self)
      MainActor.assumeIsolated { self.begin(list, in: view) }
    }.runOnQueue(.main)

    OnAppEntersBackground {
      MainActor.assumeIsolated { self.stop() }
    }

    OnDestroy {
      DispatchQueue.main.async {
        MainActor.assumeIsolated { self.stop() }
      }
    }
  }

  @MainActor private func stop() {
    watch?.stop()
  }

  @MainActor private func begin(_ list: String, in view: UIView?) {
    guard let view, let scroller = Self.scroller(of: view), scroller.isDragging || scroller.isDecelerating else { return }
    if let watch, watch.scroller === scroller { return }
    stop()
    let started = ScrollWatch(list: list, scroller: scroller) { [weak self] in self?.end($0) }
    watch = started
    started.start()
  }

  @MainActor private func end(_ ended: ScrollWatch) {
    if watch === ended { watch = nil }
    if let told = ended.told { sendEvent(scrollEndedEvent, told) }
  }

  @MainActor private static func scroller(of view: UIView) -> UIScrollView? {
    view as? UIScrollView ?? view.subviews.lazy.compactMap { $0 as? UIScrollView }.first
  }
}
