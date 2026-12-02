// AppReturnsModule.swift -- when the app last came back from the background, and how long it was away, as UIKit told it on the main thread, which a return's count (`src/resume-load.ts`) is timed by.
//
// React Native tells JavaScript of a trip away through `AppState`'s events,
// which wait in line behind whatever task holds the JavaScript thread. So a
// task still running as the app leaves is suspended with it, ends only once
// the app is back, and only then are the leaving and the return read, both
// at once: the time away reads as none, and the task reads as long as the
// trip. UIKit's own notifications come on the main thread as they happen, so
// the moments are kept here, and JavaScript asks for them as it counts.

import ExpoModulesCore
import Foundation
import UIKit

/// The app's trips away as UIKit told them, written on the main thread and read on JavaScript's, each under the lock.
private final class Trips: @unchecked Sendable {
  private let lock = NSLock()
  /// When the app last went to the background, on the wall clock, since the device may sleep while it is away; none once it came back.
  private var leftAt: Date?
  /// How many times the app came back since the module was made.
  private var returns = 0
  /// How long the last trip away took, in milliseconds.
  private var awayMs: Double = 0
  /// When the app last came back, on the clock that stands still only while the device sleeps, which it never does with the app in front.
  private var returnedAt: TimeInterval = 0

  func left() {
    lock.withLock { leftAt = Date() }
  }

  /// Notes a return, where a leaving was noted before it; one that came before the module was made is not this launch's to count.
  func returned() {
    lock.withLock {
      guard let leftAt else { return }
      returns += 1
      awayMs = max(0, Date().timeIntervalSince(leftAt) * 1000)
      returnedAt = ProcessInfo.processInfo.systemUptime
      self.leftAt = nil
    }
  }

  /// The last return: how many there were, how long the app was away, and how long ago it came back, in milliseconds; none before the first.
  func last() -> [String: Double]? {
    lock.withLock {
      guard returns > 0 else { return nil }

      return [
        "returns": Double(returns),
        "awayMs": awayMs,
        "sinceMs": max(0, (ProcessInfo.processInfo.systemUptime - returnedAt) * 1000),
      ]
    }
  }
}

public final class AppReturnsModule: Module {
  private let trips = Trips()
  private var observers: [NSObjectProtocol] = []

  public func definition() -> ModuleDefinition {
    Name("AppReturns")

    OnCreate {
      let center = NotificationCenter.default
      let trips = self.trips
      self.observers = [
        center.addObserver(forName: UIApplication.didEnterBackgroundNotification, object: nil, queue: .main) { _ in
          trips.left()
        },
        center.addObserver(forName: UIApplication.willEnterForegroundNotification, object: nil, queue: .main) { _ in
          trips.returned()
        },
      ]
    }

    OnDestroy {
      self.observers.forEach { NotificationCenter.default.removeObserver($0) }
      self.observers = []
    }

    Function("lastReturn") { () -> [String: Double]? in
      self.trips.last()
    }
  }
}
