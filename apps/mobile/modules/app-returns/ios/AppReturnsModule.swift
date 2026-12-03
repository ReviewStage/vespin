import ExpoModulesCore
import Foundation
import UIKit

private final class Trips: @unchecked Sendable {
  private let lock = NSLock()
  private var leftAt: Date?
  private var returns = 0
  private var awayMs: Double = 0
  private var returnedAt: TimeInterval = 0

  func left() {
    lock.withLock { leftAt = Date() }
  }

  func returned() {
    lock.withLock {
      guard let leftAt else { return }
      returns += 1
      awayMs = max(0, Date().timeIntervalSince(leftAt) * 1000)
      returnedAt = ProcessInfo.processInfo.systemUptime
      self.leftAt = nil
    }
  }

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
