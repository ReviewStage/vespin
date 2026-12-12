import ExpoModulesCore
import Foundation

public struct ShareManagerSuggestionRecord: Record {
  public init() {}
  @Field var conversationId: String = ""
  @Field var agentId: String = ""
  @Field var name: String = ""
  @Field var character: String = "ghost"
  @Field var color: String = "yellow"
  @Field var emoji: String?
  @Field var glyph: String?
}

@MainActor
public protocol ShareExtensionHost: AnyObject {
  func sharedItems() async -> [String: Any]
  func suggestedConversation() -> String?
  func snapshot() -> String?
  func accessToken() -> String?
  func accountTokens() -> String?
  func keepRenewed(_ tokens: String, token: String, expiresAt: Double) -> Bool
  func picture(_ path: String) -> String?
  func keepDraft(_ json: String, pictures: [String]) -> Bool
  func donateManager(
    conversationId: String,
    agentId: String,
    name: String,
    character: String,
    color: String,
    emoji: String?,
    glyph: String?
  ) async
  func setBar(title: String, search: String, close: String)
  func drawn()
  func finish()
}

@MainActor
public enum ShareExtensionBridge {
  public static weak var host: ShareExtensionHost?
  public static let searched = Notification.Name("dev.vespin.ios.share.searched")
  nonisolated(unsafe) public static var colorScheme = "light"
}

public final class ShareExtensionModule: Module {
  private var observer: NSObjectProtocol?

  public func definition() -> ModuleDefinition {
    Name("ShareExtension")

    Constant("appVersion") {
      Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? ""
    }

    Function("colorScheme") { () -> String in
      ShareExtensionBridge.colorScheme
    }

    Events("onSearch")

    OnStartObserving("onSearch") {
      self.observer = NotificationCenter.default.addObserver(
        forName: ShareExtensionBridge.searched, object: nil, queue: .main
      ) { [weak self] note in
        self?.sendEvent("onSearch", ["text": note.userInfo?["text"] as? String ?? ""])
      }
    }

    OnStopObserving("onSearch") {
      if let observer = self.observer { NotificationCenter.default.removeObserver(observer) }
      self.observer = nil
    }

    AsyncFunction("sharedItems") { () async -> [String: Any] in
      await ShareExtensionBridge.host?.sharedItems() ?? [:]
    }

    AsyncFunction("suggestedConversation") { () async -> String? in
      await ShareExtensionBridge.host?.suggestedConversation()
    }

    AsyncFunction("snapshot") { () async -> String? in
      await ShareExtensionBridge.host?.snapshot()
    }

    AsyncFunction("accessToken") { () async -> String? in
      await ShareExtensionBridge.host?.accessToken()
    }

    AsyncFunction("accountTokens") { () async -> String? in
      await ShareExtensionBridge.host?.accountTokens()
    }

    AsyncFunction("keepRenewed") { (tokens: String, token: String, expiresAt: Double) async -> Bool in
      await ShareExtensionBridge.host?.keepRenewed(tokens, token: token, expiresAt: expiresAt) ?? false
    }

    AsyncFunction("picture") { (path: String) async -> String? in
      await ShareExtensionBridge.host?.picture(path)
    }

    AsyncFunction("keepDraft") { (json: String, pictures: [String]) async -> Bool in
      await ShareExtensionBridge.host?.keepDraft(json, pictures: pictures) ?? false
    }

    AsyncFunction("donateManager") { (record: ShareManagerSuggestionRecord) async in
      await ShareExtensionBridge.host?.donateManager(
        conversationId: record.conversationId,
        agentId: record.agentId,
        name: record.name,
        character: record.character,
        color: record.color,
        emoji: record.emoji,
        glyph: record.glyph
      )
    }

    AsyncFunction("setBar") { (title: String, search: String, close: String) async in
      await ShareExtensionBridge.host?.setBar(title: title, search: search, close: close)
    }

    AsyncFunction("drawn") { () async in
      await ShareExtensionBridge.host?.drawn()
    }

    AsyncFunction("finish") { () async in
      await ShareExtensionBridge.host?.finish()
    }
  }
}
