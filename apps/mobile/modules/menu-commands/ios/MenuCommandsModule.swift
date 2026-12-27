import ExpoModulesCore
import Foundation

public class MenuCommandsModule: Module {
  private var observer: NSObjectProtocol?

  public func definition() -> ModuleDefinition {
    Name("MenuCommands")

    Events("onCommand")

    OnStartObserving("onCommand") {
      self.observer = NotificationCenter.default.addObserver(
        forName: menuCommandPosted, object: nil, queue: .main
      ) { [weak self] note in
        guard let command = note.userInfo?["command"] as? String else { return }
        var event: [String: Any] = ["command": command]
        if let index = note.userInfo?["index"] as? Int { event["index"] = index }
        self?.sendEvent("onCommand", event)
      }
    }

    OnStopObserving("onCommand") {
      if let observer = self.observer { NotificationCenter.default.removeObserver(observer) }
      self.observer = nil
    }

    Function("setState") {
      (
        subject: String, enabled: [String], toggled: [String], workspaces: [String], chosenWorkspace: Int,
        laterTitle: String, titles: [String: String]
      ) -> Void in
      Task { @MainActor in
        MenuBar.update(
          subject: subject, enabled: enabled, toggled: toggled, workspaces: workspaces,
          chosenWorkspace: chosenWorkspace, laterTitle: laterTitle, titles: titles)
      }
    }
  }
}
