import UserNotifications

final class NotificationService: UNNotificationServiceExtension {
  private static let threadPushKinds: Set<String> = ["ask", "post"]

  private var contentHandler: ((UNNotificationContent) -> Void)?
  private var content: UNMutableNotificationContent?

  override func didReceive(
    _ request: UNNotificationRequest,
    withContentHandler contentHandler: @escaping (UNNotificationContent) -> Void
  ) {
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
      title: content.title.isEmpty ? nil : content.title,
      ask: info["ask"] as? String,
      badge: content.badge?.intValue
    ).save()
  }

  override func serviceExtensionTimeWillExpire() {
    deliver()
  }

  private func deliver() {
    guard let contentHandler, let content else { return }
    self.contentHandler = nil
    contentHandler(content)
  }
}
