import Foundation
import UserNotifications

private struct NotificationServiceCounts: Codable {
  var received = 0
  var expired = 0

  private static let fileName = "notification-service-counts.json"
  private static let lock = NSLock()

  private static var file: URL? {
    guard let group = Bundle.main.object(forInfoDictionaryKey: "VespinAppGroup") as? String,
      let container = FileManager.default.containerURL(
        forSecurityApplicationGroupIdentifier: group)
    else { return nil }
    return container.appendingPathComponent(fileName)
  }

  static func add(to count: WritableKeyPath<Self, Int>) {
    lock.withLock {
      guard let file else { return }
      let kept = (try? Data(contentsOf: file)).flatMap {
        try? JSONDecoder().decode(Self.self, from: $0)
      }
      var counts = kept ?? Self()
      counts[keyPath: count] += 1
      try? JSONEncoder().encode(counts).write(to: file, options: .atomic)
    }
  }
}

final class NotificationService: UNNotificationServiceExtension {
  private static let askKind = "ask"
  private static let threadPushKinds: Set<String> = [askKind, "post"]

  private var contentHandler: ((UNNotificationContent) -> Void)?
  private var content: UNMutableNotificationContent?

  override func didReceive(
    _ request: UNNotificationRequest,
    withContentHandler contentHandler: @escaping (UNNotificationContent) -> Void
  ) {
    NotificationServiceCounts.add(to: \.received)
    guard let content = request.content.mutableCopy() as? UNMutableNotificationContent else {
      contentHandler(request.content)
      return
    }
    self.contentHandler = contentHandler
    self.content = content
    Self.moveInboxWidget(by: content)
    deliver()
  }

  private static func moveInboxWidget(by content: UNNotificationContent) {
    let info = content.userInfo
    guard let kind = info["kind"] as? String, threadPushKinds.contains(kind),
      let itemId = info["itemId"] as? String,
      let snapshot = InboxWidgetSnapshot.read()
    else { return }
    snapshot.taking(
      news: itemId,
      workspaceId: info["workspaceId"] as? String,
      title: content.title.isEmpty ? nil : content.title,
      ask: info["ask"] as? String,
      asks: kind == askKind
    ).save()
  }

  override func serviceExtensionTimeWillExpire() {
    if contentHandler != nil { NotificationServiceCounts.add(to: \.expired) }
    deliver()
  }

  private func deliver() {
    guard let contentHandler, let content else { return }
    self.contentHandler = nil
    contentHandler(content)
  }
}
