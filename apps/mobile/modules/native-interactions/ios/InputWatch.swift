import ExpoModulesCore
import UIKit
import UIKit.UIGestureRecognizerSubclass

private let tapSlop: CGFloat = 10

private let tapHold: TimeInterval = 0.5

private let menuWithin: TimeInterval = 10

private final class TouchWatchRecognizer: UIGestureRecognizer, UIGestureRecognizerDelegate {
  private var watched: UITouch?

  private var landing: (point: CGPoint, at: TimeInterval)?

  private var strayed = false

  static func make() -> TouchWatchRecognizer {
    let watch = TouchWatchRecognizer(target: nil, action: nil)
    watch.cancelsTouchesInView = false
    watch.delaysTouchesBegan = false
    watch.delaysTouchesEnded = false
    watch.requiresExclusiveTouchType = false
    watch.delegate = watch
    return watch
  }

  override func touchesBegan(_ touches: Set<UITouch>, with event: UIEvent) {
    guard let touch = touches.first, watched == nil else { return }
    watched = touch
    landing = (touch.location(in: view), touch.timestamp)
    InputWatch.landed(at: touch.timestamp)
  }

  override func touchesMoved(_ touches: Set<UITouch>, with event: UIEvent) {
    if let touch = watched, touches.contains(touch), !strayed { strayed = movedPastSlop(touch) }
  }

  override func touchesEnded(_ touches: Set<UITouch>, with event: UIEvent) {
    guard let touch = watched, touches.contains(touch) else { return }
    if let landing, !strayed, !movedPastSlop(touch), touch.timestamp - landing.at <= tapHold {
      InputWatch.tapped(at: touch.timestamp, point: landing.point)
    }
    state = .failed
  }

  private func movedPastSlop(_ touch: UITouch) -> Bool {
    guard let landing else { return true }
    let point = touch.location(in: view)
    return hypot(point.x - landing.point.x, point.y - landing.point.y) > tapSlop
  }

  override func touchesCancelled(_ touches: Set<UITouch>, with event: UIEvent) {
    state = .failed
  }

  override func reset() {
    super.reset()
    watched = nil
    landing = nil
    strayed = false
  }

  func gestureRecognizer(_ gestureRecognizer: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith other: UIGestureRecognizer) -> Bool {
    true
  }
}

enum InputWatch {
  static let tappedEvent = "onTapped"
  static let menuShownEvent = "onMenuShown"

  nonisolated(unsafe) static weak var module: NativeInteractionsModule?

  nonisolated(unsafe) private static var lastLanding: TimeInterval?

  nonisolated(unsafe) private static var started = false

  nonisolated(unsafe) private static var countedLanding: TimeInterval?

  static func start() {
    guard !started else { return }
    started = true
    NotificationCenter.default.addObserver(forName: UIWindow.didBecomeKeyNotification, object: nil, queue: .main) { note in
      let window = note.object as? UIWindow
      MainActor.assumeIsolated { if let window { watch(window) } }
    }
    DispatchQueue.main.async {
      MainActor.assumeIsolated {
        UIApplication.shared.connectedScenes
          .compactMap { $0 as? UIWindowScene }
          .flatMap(\.windows)
          .forEach(watch)
      }
    }
  }

  @MainActor private static func watch(_ window: UIWindow) {
    guard !(window.gestureRecognizers ?? []).contains(where: { $0 is TouchWatchRecognizer }) else { return }
    window.addGestureRecognizer(TouchWatchRecognizer.make())
  }

  fileprivate static func landed(at: TimeInterval) {
    lastLanding = at
  }

  fileprivate static func tapped(at: TimeInterval, point: CGPoint) {
    module?.sendEvent(tappedEvent, ["at": at * 1000, "x": point.x, "y": point.y])
  }

  static func menuBuilt() {
    let now = ProcessInfo.processInfo.systemUptime
    guard let landing = lastLanding, landing != countedLanding, now - landing <= menuWithin else { return }
    countedLanding = landing
    module?.sendEvent(menuShownEvent, ["ms": (now - landing) * 1000])
  }
}
