import UserNotifications

enum ShareNotice {
  private enum Words {
    static let title = "Task started"
    static let agent = "Tap to open its agent in Vespin."
    static let task = "Its agent didn't start. Tap to open the task in Vespin."
  }

  private static let kind = "share-started"

  static func post(_ task: StartedTask) async -> Bool {
    guard let taskId = task.taskId else { return false }
    let center = UNUserNotificationCenter.current()
    let allowed: Set<UNAuthorizationStatus> = [.authorized, .provisional, .ephemeral]
    let status = await center.notificationSettings().authorizationStatus
    guard allowed.contains(status) else { return false }
    let content = UNMutableNotificationContent()
    content.title = Words.title
    var payload: [String: Any] = ["kind": kind, "taskId": taskId]
    if let agentId = task.agentId {
      payload["agentId"] = agentId
      content.body = Words.agent
    } else {
      content.body = Words.task
    }
    content.userInfo = payload
    let request = UNNotificationRequest(identifier: taskId, content: content, trigger: nil)
    return (try? await center.add(request)) != nil
  }
}
