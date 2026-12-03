import AppIntents

#if !APP_EXTENSION
  import UIKit
#endif

func newTaskURL(prompt: String?) -> URL {
  var components = URLComponents()
  components.scheme = "vespin"
  components.host = "start-task"
  let words = prompt?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
  if !words.isEmpty { components.queryItems = [URLQueryItem(name: "prompt", value: words)] }
  return components.url!
}

@MainActor
private func openNewTask(prompt: String?) {
  #if !APP_EXTENSION
    UIApplication.shared.open(newTaskURL(prompt: prompt))
  #endif
}

struct StartTaskIntent: AppIntent {
  static let title: LocalizedStringResource = "Start a Task"
  static let description = IntentDescription(
    "Opens New task in Vespin, with the words you give as the agent's prompt.")
  static let openAppWhenRun = true

  @Parameter(title: "Prompt") var prompt: String?

  init() {}

  func perform() async throws -> some IntentResult {
    await openNewTask(prompt: prompt)
    return .result()
  }
}

struct DictateTaskIntent: AppIntent {
  static let title: LocalizedStringResource = "Dictate a Task"
  static let description = IntentDescription(
    "Asks what the agent should do, then opens New task in Vespin with your words.")
  static let openAppWhenRun = true

  @Parameter(title: "Prompt", requestValueDialog: "What should the agent do?") var prompt: String

  init() {}

  func perform() async throws -> some IntentResult {
    await openNewTask(prompt: prompt)
    return .result()
  }
}

#if !APP_EXTENSION
struct VespinShortcuts: AppShortcutsProvider {
  static var appShortcuts: [AppShortcut] {
    AppShortcut(
      intent: StartTaskIntent(),
      phrases: [
        "Start a task in \(.applicationName)",
        "New \(.applicationName) task",
      ],
      shortTitle: "New Task",
      systemImageName: "square.and.pencil"
    )
    AppShortcut(
      intent: DictateTaskIntent(),
      phrases: [
        "Dictate a task in \(.applicationName)",
        "Tell \(.applicationName) what to do",
      ],
      shortTitle: "Dictate a Task",
      systemImageName: "mic"
    )
  }
}
#endif
