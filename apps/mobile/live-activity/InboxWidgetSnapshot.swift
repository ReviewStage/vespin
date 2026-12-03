import Foundation
import WidgetKit

struct InboxWidgetSnapshot: Codable, Equatable {
  struct Row: Codable, Equatable, Identifiable {
    var id: String
    var title: String
    var task: String
    var ask: String?
  }

  var workspace: String
  var waiting: Int
  var wholeAccount: Bool
  var ids: [String]
  var rows: [Row]

  static let kind = "InboxWidget"
  static let maxRows = 3
  static let maxIds = 100
  static let maxTitleUnits = 80
  private static let fileName = "inbox-widget.json"

  private static var file: URL? {
    guard let group = Bundle.main.object(forInfoDictionaryKey: "VespinAppGroup") as? String,
      let container = FileManager.default.containerURL(
        forSecurityApplicationGroupIdentifier: group)
    else { return nil }
    return container.appendingPathComponent(fileName)
  }

  static func read() -> InboxWidgetSnapshot? {
    guard let file, let data = try? Data(contentsOf: file) else { return nil }
    return try? JSONDecoder().decode(Self.self, from: data)
  }

  func save() {
    guard let file = Self.file, Self.read() != self, let data = try? JSONEncoder().encode(self)
    else { return }
    try? data.write(to: file, options: .atomic)
    WidgetCenter.shared.reloadTimelines(ofKind: Self.kind)
  }

  func taking(news id: String, title: String?, ask: String?, badge: Int?) -> InboxWidgetSnapshot {
    var next = self
    if wholeAccount, let badge { next.waiting = max(0, badge) }
    let known = rows.first { $0.id == id }
    guard wholeAccount || ids.contains(id) else { return next }
    let row = Row(
      id: id, title: Self.clipped(title ?? known?.title ?? ""), task: known?.task ?? "", ask: ask)
    next.ids = Array(([id] + ids.filter { $0 != id }).prefix(Self.maxIds))
    next.rows = Array(
      ([row] + rows.filter { $0.id != id }).prefix(min(Self.maxRows, next.waiting)))
    return next
  }

  private static func clipped(_ words: String) -> String {
    var units = 0
    return String(
      words.prefix { character in
        units += character.utf16.count
        return units <= maxTitleUnits
      })
  }
}
