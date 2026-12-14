import ExpoModulesCore
import Foundation

public final class ShakeUndoModule: Module {
  private var observer: NSObjectProtocol?

  public func definition() -> ModuleDefinition {
    Name("ShakeUndo")

    Events("onUndo")

    OnStartObserving("onUndo") {
      self.observer = NotificationCenter.default.addObserver(
        forName: shakeUndoRequested, object: nil, queue: .main
      ) { [weak self] note in
        guard let id = note.userInfo?["id"] as? String else { return }
        self?.sendEvent("onUndo", ["id": id])
      }
    }

    OnStopObserving("onUndo") {
      if let observer = self.observer { NotificationCenter.default.removeObserver(observer) }
      self.observer = nil
    }

    Function("register") { (id: String, actionName: String) -> Void in
      DispatchQueue.main.async {
        MainActor.assumeIsolated {
          ShakeUndoStore.register(id: id, actionName: actionName)
        }
      }
    }

    Function("withdraw") { (id: String) -> Void in
      DispatchQueue.main.async {
        MainActor.assumeIsolated {
          ShakeUndoStore.withdraw(id: id)
        }
      }
    }

    Function("clear") { () -> Void in
      DispatchQueue.main.async {
        MainActor.assumeIsolated {
          ShakeUndoStore.clear()
        }
      }
    }
  }
}
