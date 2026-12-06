import AppIntents

#if !APP_EXTENSION
  import UIKit
#endif

func messageChiefURL(words: String?) -> URL {
  var components = URLComponents()
  components.scheme = "vespin"
  components.host = "message-chief"
  let said = words?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
  if !said.isEmpty { components.queryItems = [URLQueryItem(name: "words", value: said)] }
  return components.url!
}

@MainActor
private func openChief(words: String?) {
  #if !APP_EXTENSION
    UIApplication.shared.open(messageChiefURL(words: words))
  #endif
}

struct MessageChiefIntent: AppIntent {
  static let title: LocalizedStringResource = "Message Chief of Staff"
  static let description = IntentDescription(
    "Opens your Chief of Staff's chat in Vespin, with the words you give typed in.")
  static let openAppWhenRun = true

  @Parameter(title: "Message") var words: String?

  init() {}

  func perform() async throws -> some IntentResult {
    await openChief(words: words)
    return .result()
  }
}

struct DictateToChiefIntent: AppIntent {
  static let title: LocalizedStringResource = "Dictate to Chief of Staff"
  static let description = IntentDescription(
    "Asks what your Chief of Staff should do, then opens its chat in Vespin with your words typed in.")
  static let openAppWhenRun = true

  @Parameter(title: "Message", requestValueDialog: "What should your Chief of Staff do?")
  var words: String

  init() {}

  func perform() async throws -> some IntentResult {
    await openChief(words: words)
    return .result()
  }
}

#if !APP_EXTENSION
struct VespinShortcuts: AppShortcutsProvider {
  static var appShortcuts: [AppShortcut] {
    AppShortcut(
      intent: MessageChiefIntent(),
      phrases: [
        "Message my Chief of Staff in \(.applicationName)",
        "Ask \(.applicationName)",
      ],
      shortTitle: "Message Chief of Staff",
      systemImageName: "square.and.pencil"
    )
    AppShortcut(
      intent: DictateToChiefIntent(),
      phrases: [
        "Dictate to my Chief of Staff in \(.applicationName)",
        "Tell \(.applicationName) what to do",
      ],
      shortTitle: "Dictate to Chief of Staff",
      systemImageName: "mic"
    )
  }
}
#endif
