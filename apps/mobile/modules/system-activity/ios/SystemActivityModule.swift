import CoreSpotlight
import ExpoModulesCore
import Foundation
import OSLog
import UIKit
import UniformTypeIdentifiers

struct ActivityRecord: Record {
  @Field var title: String = ""
  @Field var webpageUrl: String = ""
  @Field var pullRequest: Int?
}

struct SpotlightRecord: Record {
  @Field var id: String = ""
  @Field var domain: String = ""
  @Field var title: String = ""
  @Field var summary: String = ""
}

struct ManagerSuggestionRecord: Record {
  @Field var conversationId: String = ""
  @Field var agentId: String = ""
  @Field var name: String = ""
  @Field var character: String = "ghost"
  @Field var color: String = "yellow"
  @Field var emoji: String?
  @Field var glyph: String?
  @Field var at: Double?
}

final class ContinuedLinks {
  static let shared = ContinuedLinks()

  private var waiting: [[String: Any]] = []
  private var sink: (([String: Any]) -> Void)?
  private weak var owner: AnyObject?

  func listen(_ owner: AnyObject, _ sink: @escaping ([String: Any]) -> Void) {
    self.owner = owner
    self.sink = sink
    let handed = waiting
    waiting = []
    handed.forEach(sink)
  }

  func release(_ owner: AnyObject) {
    guard self.owner === owner || self.owner == nil else { return }
    self.owner = nil
    sink = nil
  }

  func hand(_ continued: [String: Any]) {
    if let sink, owner != nil { sink(continued) } else { waiting.append(continued) }
  }
}

final class Replacement: @unchecked Sendable {
  private static let grace: DispatchTimeInterval = .seconds(5)

  private let queue = DispatchQueue(label: "dev.vespin.spotlight.replacement")
  private let settle: @Sendable (Error?) -> Void
  private var emptying: Result<Void, Error>?
  private var adding: Result<Void, Error>?
  private var settled = false

  init(_ settle: @escaping @Sendable (Error?) -> Void) {
    self.settle = settle
  }

  func emptied(_ error: Error?) {
    queue.async {
      self.emptying = Self.result(error)
      self.settleOnceAnswered()
    }
  }

  func added(_ error: Error?) {
    queue.async {
      self.adding = Self.result(error)
      self.settleOnceAnswered()
      self.queue.asyncAfter(deadline: .now() + Self.grace) { self.settleUnemptied() }
    }
  }

  private static func result(_ error: Error?) -> Result<Void, Error> {
    error.map { .failure($0) } ?? .success(())
  }

  private static func failure(_ result: Result<Void, Error>?) -> Error? {
    guard case .failure(let error) = result else { return nil }
    return error
  }

  private func settleOnceAnswered() {
    guard !settled, let adding else { return }
    let refusal = Self.failure(adding) ?? Self.failure(emptying)
    guard emptying != nil || refusal != nil else { return }
    settled = true
    settle(refusal)
  }

  private func settleUnemptied() {
    guard !settled, let adding else { return }
    settled = true
    settle(Self.failure(adding))
  }
}

public final class SystemActivityModule: Module {
  static let activityType = "dev.vespin.viewing"
  static let pullRequestKey = "pullRequest"
  private static let indexName = "dev.vespin.spotlight"
  private static let log = Logger(subsystem: "dev.vespin.ios", category: "spotlight")

  private static let calls = DispatchQueue(label: "dev.vespin.spotlight.calls")

  private lazy var index = CSSearchableIndex(name: Self.indexName, protectionClass: .complete)
  private var current: NSUserActivity?

  public func definition() -> ModuleDefinition {
    Name("SystemActivity")

    Events("onContinue")

    OnStartObserving("onContinue") {
      DispatchQueue.main.async {
        ContinuedLinks.shared.listen(self) { [weak self] continued in
          self?.sendEvent("onContinue", continued)
        }
      }
    }

    OnStopObserving("onContinue") {
      DispatchQueue.main.async { ContinuedLinks.shared.release(self) }
    }

    OnDestroy {
      DispatchQueue.main.async { ContinuedLinks.shared.release(self) }
    }

    AsyncFunction("setCurrent") { (record: ActivityRecord) in
      self.advertise(record)
    }.runOnQueue(.main)

    AsyncFunction("clearCurrent") { (webpageUrl: String) in
      self.withdraw(webpageUrl)
    }.runOnQueue(.main)

    AsyncFunction("replaceAll") { (items: [SpotlightRecord], promise: Promise) in
      let replacement = Replacement(Self.answer(promise))
      self.index.deleteAllSearchableItems { error in
        if let error {
          Self.log.error("Spotlight's delete-all was refused: \(error.localizedDescription, privacy: .public)")
        } else {
          Self.log.notice("Spotlight's delete-all was answered")
        }
        replacement.emptied(error)
      }
      self.index.indexSearchableItems(items.map(Self.searchableItem), completionHandler: replacement.added)
    }.runOnQueue(Self.calls)

    AsyncFunction("index") { (items: [SpotlightRecord], promise: Promise) in
      self.index.indexSearchableItems(items.map(Self.searchableItem), completionHandler: Self.answer(promise))
    }.runOnQueue(Self.calls)

    AsyncFunction("remove") { (ids: [String], promise: Promise) in
      self.index.deleteSearchableItems(withIdentifiers: ids, completionHandler: Self.answer(promise))
    }.runOnQueue(Self.calls)

    AsyncFunction("removeAll") { (promise: Promise) in
      self.index.deleteAllSearchableItems(completionHandler: Self.answer(promise))
    }.runOnQueue(Self.calls)

    AsyncFunction("donateManager") { (record: ManagerSuggestionRecord) async -> Bool in
      await ManagerSuggestion.donate(
        conversationId: record.conversationId,
        agentId: record.agentId,
        name: record.name,
        character: record.character,
        color: record.color,
        emoji: record.emoji,
        glyph: record.glyph,
        at: record.at
      )
    }

    AsyncFunction("clearManagerSuggestions") { () async in
      await ManagerSuggestion.deleteAll()
    }
  }

  static func continued(_ activity: NSUserActivity) -> [String: Any]? {
    switch activity.activityType {
    case activityType:
      guard let link = activity.webpageURL?.absoluteString else { return nil }
      guard let number = activity.userInfo?[pullRequestKey] as? Int else { return ["link": link] }
      return ["link": link, "pullRequest": number]
    case CSSearchableItemActionType:
      guard let link = activity.userInfo?[CSSearchableItemActivityIdentifier] as? String else { return nil }
      return ["link": link]
    default:
      return nil
    }
  }

  private static func answer(_ promise: Promise) -> @Sendable (Error?) -> Void {
    return { error in
      guard let error else { return promise.resolve() }
      log.error("A Spotlight call was refused: \(error.localizedDescription, privacy: .public)")
      promise.reject(error)
    }
  }

  private static func searchableItem(_ record: SpotlightRecord) -> CSSearchableItem {
    let attributes = CSSearchableItemAttributeSet(contentType: .text)
    attributes.title = record.title
    attributes.displayName = record.title
    attributes.contentDescription = record.summary
    return CSSearchableItem(
      uniqueIdentifier: record.id, domainIdentifier: record.domain, attributeSet: attributes)
  }

  private static func rootViewController() -> UIViewController? {
    UIApplication.shared.connectedScenes
      .compactMap { $0 as? UIWindowScene }
      .flatMap(\.windows)
      .first(where: \.isKeyWindow)?
      .rootViewController
  }

  private func advertise(_ record: ActivityRecord) {
    guard let page = URL(string: record.webpageUrl), page.scheme == "https" else { return }
    let standing = current?.persistentIdentifier == record.webpageUrl ? current : nil
    let activity = standing ?? NSUserActivity(activityType: Self.activityType)
    activity.title = record.title
    activity.webpageURL = page
    activity.persistentIdentifier = record.webpageUrl
    activity.targetContentIdentifier = record.webpageUrl
    activity.userInfo = record.pullRequest.map { [Self.pullRequestKey: $0] } ?? [:]
    activity.isEligibleForHandoff = true
    activity.isEligibleForSearch = false
    activity.isEligibleForPrediction = false
    activity.isEligibleForPublicIndexing = false
    if current !== activity {
      current?.invalidate()
      current = activity
    }
    Self.rootViewController()?.userActivity = activity
    activity.becomeCurrent()
  }

  private func withdraw(_ webpageUrl: String) {
    guard current?.persistentIdentifier == webpageUrl else { return }
    if let root = Self.rootViewController(), root.userActivity === current { root.userActivity = nil }
    current?.invalidate()
    current = nil
  }
}

public final class SystemActivityAppDelegateSubscriber: ExpoAppDelegateSubscriber {
  public func application(
    _ application: UIApplication,
    continue userActivity: NSUserActivity,
    restorationHandler: @escaping ([UIUserActivityRestoring]?) -> Void
  ) -> Bool {
    guard let continued = SystemActivityModule.continued(userActivity) else { return false }
    ContinuedLinks.shared.hand(continued)
    return true
  }
}
