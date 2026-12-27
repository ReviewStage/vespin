import ExpoModulesCore
import Foundation
import UIKit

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
  func renewalBegan()
  func renewalEnded()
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
  func setBar(title: String, close: String, back: String?, hidden: Bool)
  func drawn()
  func finish()
  func cancel()
}

@MainActor
public enum ShareExtensionBridge {
  public static weak var host: ShareExtensionHost?
  nonisolated(unsafe) public static var colorScheme = "light"
  nonisolated(unsafe) public private(set) static var barRoom: Double?
  nonisolated(unsafe) static weak var module: ShareExtensionModule?

  public static func tellBarRoom(_ room: Double) {
    guard room > 0, room != barRoom else { return }
    barRoom = room
    module?.sendEvent("onBarRoom")
  }

  public static func tellBack() {
    module?.sendEvent("onBack")
  }
}

public final class ShareExtensionModule: Module {
  private var renewing: ShareExtensionHost?

  public func definition() -> ModuleDefinition {
    Name("ShareExtension")

    Events("onBarRoom", "onBack")

    OnCreate {
      ShareExtensionBridge.module = self
    }

    Function("barRoom") { () -> Double? in
      ShareExtensionBridge.barRoom
    }

    Constant("appVersion") {
      Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? ""
    }

    Function("colorScheme") { () -> String in
      ShareExtensionBridge.colorScheme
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
      await self.renewing?.keepRenewed(tokens, token: token, expiresAt: expiresAt) ?? false
    }

    AsyncFunction("renewalBegan") { () async in
      self.renewing = await ShareExtensionBridge.host
      await self.renewing?.renewalBegan()
    }

    AsyncFunction("renewalEnded") { () async in
      await self.renewing?.renewalEnded()
      self.renewing = nil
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

    AsyncFunction("setBar") { (title: String, close: String, back: String?, hidden: Bool) async in
      await ShareExtensionBridge.host?.setBar(title: title, close: close, back: back, hidden: hidden)
    }

    AsyncFunction("copyWords") { (words: String) in
      UIPasteboard.general.string = words
    }

    AsyncFunction("drawn") { () async in
      await ShareExtensionBridge.host?.drawn()
    }

    AsyncFunction("finish") { () async in
      await ShareExtensionBridge.host?.finish()
    }

    AsyncFunction("cancel") { () async in
      await ShareExtensionBridge.host?.cancel()
    }
  }
}
