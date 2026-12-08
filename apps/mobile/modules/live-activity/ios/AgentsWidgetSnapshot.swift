import Foundation
import WidgetKit

enum AgentsWidgetSnapshot {
  static let kind = "AgentsWidget"
  private static let fileName = "agents-widget.json"

  private static var file: URL? {
    guard let group = Bundle.main.object(forInfoDictionaryKey: "VespinAppGroup") as? String,
      let container = FileManager.default.containerURL(
        forSecurityApplicationGroupIdentifier: group)
    else { return nil }
    return container.appendingPathComponent(fileName)
  }

  static func read() -> AgentsActivityAttributes.ContentState? {
    guard let file, let data = try? Data(contentsOf: file) else { return nil }
    return try? JSONDecoder().decode(AgentsActivityAttributes.ContentState.self, from: data)
  }

  @discardableResult
  static func keep(_ state: AgentsActivityAttributes.ContentState?) -> Bool {
    guard let file else { return false }
    guard read() != state else { return true }
    do {
      if let state {
        try JSONEncoder().encode(state).write(to: file, options: .atomic)
      } else {
        try FileManager.default.removeItem(at: file)
      }
    } catch {
      return false
    }
    WidgetCenter.shared.reloadTimelines(ofKind: kind)
    return true
  }
}
