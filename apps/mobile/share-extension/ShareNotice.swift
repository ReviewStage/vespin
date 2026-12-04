import UserNotifications

enum ShareNotice {
  static func post(id: String, title: String, body: String, payload: [String: Any]) async -> Bool {
    let center = UNUserNotificationCenter.current()
    let allowed: Set<UNAuthorizationStatus> = [.authorized, .provisional, .ephemeral]
    let status = await center.notificationSettings().authorizationStatus
    guard allowed.contains(status) else { return false }
    let content = UNMutableNotificationContent()
    content.title = title
    content.body = body
    content.userInfo = payload
    let request = UNNotificationRequest(identifier: id, content: content, trigger: nil)
    return (try? await center.add(request)) != nil
  }
}
