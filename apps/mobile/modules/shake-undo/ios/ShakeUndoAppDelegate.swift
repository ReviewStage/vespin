import ExpoModulesCore
import UIKit

public final class ShakeUndoAppDelegate: ExpoAppDelegateSubscriber {
  public func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
  ) -> Bool {
    MainActor.assumeIsolated {
      application.applicationSupportsShakeToEdit = true
    }
    return true
  }
}
