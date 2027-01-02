import ExpoModulesCore
import QuartzCore
import UIKit

enum LaunchTimes {
  private(set) static var preMainMs: Double?
  private(set) static var mainAt: Double?
  private(set) static var finishedLaunchingAt: Double?

  static func noteMain() {
    mainAt = CACurrentMediaTime() * 1000
    preMainMs = processStartedAt().map { Date().timeIntervalSince1970 * 1000 - $0 }
  }

  static func noteFinishedLaunching() {
    finishedLaunchingAt = CACurrentMediaTime() * 1000
  }
}

public final class CrashReportsAppDelegate: ExpoAppDelegateSubscriber {
  public func appDelegateWillBeginInitialization() {
    LaunchTimes.noteMain()
  }

  public func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
  ) -> Bool {
    LaunchTimes.noteFinishedLaunching()
    return true
  }
}
