// InputWatch.swift -- when the app's touches land and lift, as the system stamps them, and how long a row's menu took to be built from its finger's landing: what JavaScript times its own lag behind the finger from (`tap:lag`, `menu:shown`, `apps/mobile/src/input-lag.ts`).
//
// A gesture recognizer stands on every window and never recognizes: it
// reads each touch's system timestamp as it lands and lifts, fails as the
// touch ends, and holds nothing back from any other recognizer or view, so
// it sees a touch on a SwiftUI list, a React Native view, and the system's
// tab bar alike. A tap, a touch that lifted near where it landed and soon,
// is told to JavaScript with its lifting's stamp; JavaScript, which hears
// it only once its thread is free, reads its own clock against it. The two
// share one clock: a touch's timestamp is the system's uptime, which React
// Native's performance clock counts too (`RCTHighResTimeStampFromSeconds`).
// Nothing of where a touch landed or what it touched leaves this file.

import ExpoModulesCore
import UIKit
import UIKit.UIGestureRecognizerSubclass

/// How far a tap's finger may move, in points, before its touch is a drag or a scroll rather than a tap.
private let tapSlop: CGFloat = 10

/// How long a tap's finger may stay down, in seconds, before its touch is a long press rather than a tap.
private let tapHold: TimeInterval = 0.5

/// How long after its finger landed a menu may be built and still be counted from it, in seconds: past this the menu was opened some other way, by a pointer or VoiceOver, and the landing was another touch's.
private let menuWithin: TimeInterval = 10

/// A recognizer that watches every touch of its window and recognizes none.
private final class TouchWatchRecognizer: UIGestureRecognizer, UIGestureRecognizerDelegate {
  /// The touch being watched, the first finger of a sequence, which a second finger never stands in for.
  private var watched: UITouch?

  /// Where and when the touch being watched landed, in the window's points and the system's uptime.
  private var landing: (point: CGPoint, at: TimeInterval)?

  /// Whether the touch being watched has moved past the slop at any point, so a drag that comes back to where it landed is still no tap.
  private var strayed = false

  /// A watch that cancels, delays, and excludes nothing, standing beside every other recognizer.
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

  // Note that a second finger lifting is let pass, so the watched touch's own lifting is still heard.
  override func touchesEnded(_ touches: Set<UITouch>, with event: UIEvent) {
    guard let touch = watched, touches.contains(touch) else { return }
    if let landing, !strayed, !movedPastSlop(touch), touch.timestamp - landing.at <= tapHold {
      InputWatch.tapped(at: touch.timestamp)
    }
    state = .failed
  }

  /// Whether `touch` stands farther than the slop from where the watched touch landed.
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

  // Note that it never stands in another recognizer's way, nor waits on one.
  func gestureRecognizer(_ gestureRecognizer: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith other: UIGestureRecognizer) -> Bool {
    true
  }
}

/// The touch watch on the app's windows, and the events it tells JavaScript through the interactions module.
enum InputWatch {
  /// The events the module sends, which `native-interactions-module.ts` names too.
  static let tappedEvent = "onTapped"
  static let menuShownEvent = "onMenuShown"

  /// The module the events go out through, once it is made.
  nonisolated(unsafe) static weak var module: NativeInteractionsModule?

  /// When the latest touch landed, in the system's uptime; none before one has.
  nonisolated(unsafe) private static var lastLanding: TimeInterval?

  /// Whether the watch stands, so a module made again, as a reload makes it, never stands a second.
  nonisolated(unsafe) private static var started = false

  /// The landing a menu was last counted from, so a menu whose items are built again while it stands is counted once.
  nonisolated(unsafe) private static var countedLanding: TimeInterval?

  /// Stands the watch on every window there is, and on each window as it becomes key, once each.
  static func start() {
    guard !started else { return }
    started = true
    // Note that both are handed the main queue, where UIKit's windows live, so each runs on the main actor.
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

  /// Tells JavaScript a tap lifted, at its stamp in milliseconds on the performance clock.
  fileprivate static func tapped(at: TimeInterval) {
    module?.sendEvent(tappedEvent, ["at": at * 1000])
  }

  /// Tells JavaScript how long a row's menu took to be built from its finger's landing, once a landing, as SwiftUI builds its items or its preview.
  static func menuBuilt() {
    let now = ProcessInfo.processInfo.systemUptime
    guard let landing = lastLanding, landing != countedLanding, now - landing <= menuWithin else { return }
    countedLanding = landing
    module?.sendEvent(menuShownEvent, ["ms": (now - landing) * 1000])
  }
}
