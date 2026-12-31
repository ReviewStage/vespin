import ActivityKit
import ExpoModulesCore
import Foundation
import UIKit
import VespinShareToken
import WidgetKit

private struct KeptPhone: Codable {
  let origin: String
  let deviceToken: String
  let environment: String
  let headers: [String: String]
}

private let keptPhoneKey = "dev.vespin.live-activity.phone"

private struct AgentsWidgetNotKept: Error {}
private let keptPhoneTimeout: TimeInterval = 10

private func keptPhoneRequest(path: String, body: (KeptPhone) -> [String: String]) -> URLRequest? {
  guard let data = UserDefaults.standard.data(forKey: keptPhoneKey),
    let phone = try? JSONDecoder().decode(KeptPhone.self, from: data),
    let url = URL(string: phone.origin + path),
    let access = ShareToken.read(),
    let encoded = try? JSONEncoder().encode(body(phone))
  else { return nil }
  var request = URLRequest(url: url, timeoutInterval: keptPhoneTimeout)
  request.httpMethod = "POST"
  request.httpBody = encoded
  request.setValue("application/json", forHTTPHeaderField: "Content-Type")
  request.setValue("Bearer \(access)", forHTTPHeaderField: "Authorization")
  for (name, value) in phone.headers { request.setValue(value, forHTTPHeaderField: name) }
  return request
}

enum CallRelevance {
  static let score: Double = 100
}

private struct CallPress {
  let press: String
  let agentId: String
}

public final class LiveActivityModule: Module {
  private static let callPressed = Notification.Name("dev.vespin.live-activity.call-press")
  private static let tokensKey = "dev.vespin.live-activity.tokens"
  private static let sentTokensKey = "dev.vespin.live-activity.sent-tokens"
  private static let activityTokenPath = "/api/account/live-activities/activity-token"

  private var listening: Set<String> = []
  private var startToken: String?
  private var activityTokens: [String: String] = [:]
  private var sentTokens: Set<String> = []
  private var superseded: Set<String> = []
  private var watchers: [Task<Void, Never>] = []
  private var followed: Set<String> = []
  private var callPressObserver: NSObjectProtocol?
  private var activeObserver: NSObjectProtocol?
  private var backgroundObserver: NSObjectProtocol?
  private var callPressQueue: AsyncStream<CallPress>.Continuation?
  private var callPressTaker: Task<Void, Never>?

  public func definition() -> ModuleDefinition {
    Name("LiveActivity")

    Events("onStartToken", "onActivityToken", "onActivityEnded", "onCallPress")

    OnCreate {
      Task { @MainActor in
        self.restoreTokens()
        self.keepNewest(preferring: nil)
        self.watch()
        self.keepAgentsWidget()
      }
      self.activeObserver = NotificationCenter.default.addObserver(
        forName: UIApplication.didBecomeActiveNotification, object: nil, queue: .main
      ) { [weak self] _ in
        Task { @MainActor in self?.keepAgentsWidget() }
      }
      self.backgroundObserver = NotificationCenter.default.addObserver(
        forName: UIApplication.didEnterBackgroundNotification, object: nil, queue: .main
      ) { [weak self] _ in
        MainActor.assumeIsolated { self?.sendUnsentTokens() }
      }
      let (callPresses, nextCallPress) = AsyncStream.makeStream(of: CallPress.self)
      self.callPressQueue = nextCallPress
      self.callPressTaker = Task { @MainActor [weak self] in
        for await taken in callPresses {
          guard let self else { return }
          guard self.listening.contains("onCallPress") else { continue }
          await Self.showCallPress(taken.press, agentId: taken.agentId)
          self.sendEvent("onCallPress", ["press": taken.press, "agentId": taken.agentId])
        }
      }
      self.callPressObserver = NotificationCenter.default.addObserver(
        forName: Self.callPressed, object: nil, queue: .main
      ) { note in
        guard let press = note.userInfo?["press"] as? String,
          let agentId = note.userInfo?["agentId"] as? String
        else { return }
        nextCallPress.yield(CallPress(press: press, agentId: agentId))
      }
    }

    OnDestroy {
      self.callPressQueue?.finish()
      self.callPressTaker?.cancel()
      self.watchers.forEach { $0.cancel() }
      if let callPressObserver = self.callPressObserver {
        NotificationCenter.default.removeObserver(callPressObserver)
      }
      if let activeObserver = self.activeObserver {
        NotificationCenter.default.removeObserver(activeObserver)
      }
      if let backgroundObserver = self.backgroundObserver {
        NotificationCenter.default.removeObserver(backgroundObserver)
      }
    }

    OnStartObserving("onStartToken") {
      Task { @MainActor in
        self.listening.insert("onStartToken")
        if let token = self.startToken { self.sendEvent("onStartToken", ["token": token]) }
      }
    }

    OnStartObserving("onActivityToken") {
      Task { @MainActor in
        self.listening.insert("onActivityToken")
        for (_, token) in self.activityTokens { self.sendEvent("onActivityToken", ["token": token]) }
      }
    }

    OnStartObserving("onActivityEnded") {
      Task { @MainActor in self.listening.insert("onActivityEnded") }
    }

    OnStopObserving("onStartToken") { Task { @MainActor in self.listening.remove("onStartToken") } }
    OnStopObserving("onActivityToken") { Task { @MainActor in self.listening.remove("onActivityToken") } }
    OnStopObserving("onActivityEnded") { Task { @MainActor in self.listening.remove("onActivityEnded") } }
    OnStartObserving("onCallPress") { Task { @MainActor in self.listening.insert("onCallPress") } }
    OnStopObserving("onCallPress") { Task { @MainActor in self.listening.remove("onCallPress") } }

    AsyncFunction("startFixture") { (contentState: String) throws -> Void in
      let state = try JSONDecoder().decode(
        AgentsActivityAttributes.ContentState.self, from: Data(contentState.utf8))
      _ = try Activity.request(
        attributes: AgentsActivityAttributes(), content: .init(state: state, staleDate: nil))
    }

    Function("keepPhone") { (phone: String?) -> Void in
      let defaults = UserDefaults.standard
      guard let phone, let data = phone.data(using: .utf8),
        (try? JSONDecoder().decode(KeptPhone.self, from: data)) != nil
      else {
        defaults.removeObject(forKey: keptPhoneKey)
        return
      }
      defaults.set(data, forKey: keptPhoneKey)
    }

    Function("beginBackgroundTask") { (name: String) -> Int in
      let application = UIApplication.shared
      var identifier = UIBackgroundTaskIdentifier.invalid
      identifier = application.beginBackgroundTask(withName: name) {
        application.endBackgroundTask(identifier)
      }
      return identifier.rawValue
    }

    Function("endBackgroundTask") { (identifier: Int) -> Void in
      guard identifier != UIBackgroundTaskIdentifier.invalid.rawValue else { return }
      UIApplication.shared.endBackgroundTask(UIBackgroundTaskIdentifier(rawValue: identifier))
    }

    AsyncFunction("backgroundTimeRemaining") { () -> Double in
      UIApplication.shared.backgroundTimeRemaining
    }.runOnQueue(.main)

    Function("reloadInboxWidget") { () -> Void in
      WidgetCenter.shared.reloadTimelines(ofKind: "InboxWidget")
    }

    AsyncFunction("keepAgentsWidget") { (contentState: String) throws -> Void in
      guard UserDefaults.standard.data(forKey: keptPhoneKey) != nil else { return }
      let state = try JSONDecoder().decode(
        AgentsActivityAttributes.ContentState.self, from: Data(contentState.utf8))
      guard AgentsWidgetSnapshot.keep(state) else { throw AgentsWidgetNotKept() }
    }.runOnQueue(.main)

    AsyncFunction("endAll") { () async -> Void in
      for activity in Activity<AgentsActivityAttributes>.activities {
        await activity.end(nil, dismissalPolicy: .immediate)
      }
      await MainActor.run { AgentsWidgetSnapshot.keep(nil) }
    }

    AsyncFunction("startCall") { (attributes: String, contentState: String) async throws -> Void in
      let decoder = JSONDecoder()
      let called = try decoder.decode(CallActivityAttributes.self, from: Data(attributes.utf8))
      let state = try decoder.decode(
        CallActivityAttributes.ContentState.self, from: Data(contentState.utf8))
      for activity in Activity<CallActivityAttributes>.activities {
        await activity.end(nil, dismissalPolicy: .immediate)
      }
      _ = try Activity.request(
        attributes: called,
        content: .init(state: state, staleDate: nil, relevanceScore: CallRelevance.score))
    }

    AsyncFunction("updateCall") { (contentState: String) async throws -> Void in
      let state = try JSONDecoder().decode(
        CallActivityAttributes.ContentState.self, from: Data(contentState.utf8))
      for activity in Activity<CallActivityAttributes>.activities {
        await activity.update(
          .init(state: state, staleDate: nil, relevanceScore: CallRelevance.score))
      }
    }

    AsyncFunction("endCall") { () async -> Void in
      for activity in Activity<CallActivityAttributes>.activities {
        await activity.end(nil, dismissalPolicy: .immediate)
      }
    }
  }

  @MainActor private func watch() {
    watchers.append(
      Self.iterate({ Activity<AgentsActivityAttributes>.pushToStartTokenUpdates }) { [weak self] data in
        self?.took(startToken: Self.hex(data))
        return true
      })
    watchers.append(
      Self.iterate(
        { Activity<AgentsActivityAttributes>.activityUpdates.map { $0.id } },
        made: { [weak self] _ in self?.followStanding() }
      ) { [weak self] id in
        guard let self else { return false }
        self.keepNewest(preferring: id)
        if !self.superseded.contains(id) { self.follow(id) }
        self.keepAgentsWidget()
        return true
      })
  }

  @MainActor private func followStanding() {
    for activity in Activity<AgentsActivityAttributes>.activities where !superseded.contains(activity.id) {
      follow(activity.id)
    }
  }

  @MainActor private func follow(_ id: String) {
    guard followed.insert(id).inserted else { return }
    watchers.append(
      Self.iterate({ Self.standing(id)?.pushTokenUpdates }) { [weak self] data in
        self?.took(activity: id, token: Self.hex(data))
        return true
      })
    watchers.append(
      Self.iterate({ Self.standing(id)?.contentUpdates.map { _ in true } }) { [weak self] _ in
        self?.keepAgentsWidget()
        return true
      })
    watchers.append(
      Self.iterate(
        { Self.standing(id)?.activityStateUpdates.map { $0 == .ended || $0 == .dismissed } },
        made: { [weak self] made in
          guard !made else { return }
          self?.ended(activity: id)
          self?.keepAgentsWidget()
        }
      ) { [weak self] gone in
        self?.keepAgentsWidget()
        guard gone else { return true }
        self?.ended(activity: id)
        return false
      })
  }

  @MainActor private func keepAgentsWidget() {
    let shown = Activity<AgentsActivityAttributes>.activities.first { activity in
      !superseded.contains(activity.id) && activity.activityState != .ended
        && activity.activityState != .dismissed
    }
    guard let shown else { return }
    AgentsWidgetSnapshot.keep(shown.content.state)
  }

  private static func standing(_ id: String) -> Activity<AgentsActivityAttributes>? {
    Activity<AgentsActivityAttributes>.activities.first { $0.id == id }
  }

  private static func iterate<Updates: AsyncSequence>(
    _ updates: @escaping @Sendable () -> Updates?,
    made: @escaping @MainActor @Sendable (Bool) -> Void = { _ in },
    _ take: @escaping @MainActor @Sendable (Updates.Element) -> Bool
  ) -> Task<Void, Never> where Updates.Element: Sendable {
    Task.detached {
      let sequence = updates()
      await made(sequence != nil)
      guard let sequence else { return }
      do {
        for try await element in sequence {
          guard await take(element) else { return }
        }
      } catch {}
    }
  }

  @MainActor private func keepNewest(preferring preferred: String?) {
    let activities = Activity<AgentsActivityAttributes>.activities.filter { !superseded.contains($0.id) }
    let kept = activities.max { older, newer in
      let olderStale = older.content.staleDate ?? .distantPast
      let newerStale = newer.content.staleDate ?? .distantPast
      if olderStale != newerStale { return olderStale < newerStale }
      return newer.id == preferred
    }
    guard let kept else { return }
    for older in activities where older.id != kept.id {
      superseded.insert(older.id)
      activityTokens[older.id] = nil
      Task { await older.end(nil, dismissalPolicy: .immediate) }
    }
    keepTokens()
  }

  @MainActor private func took(startToken token: String) {
    startToken = token
    if listening.contains("onStartToken") { sendEvent("onStartToken", ["token": token]) }
  }

  @MainActor private func took(activity id: String, token: String) {
    guard !superseded.contains(id) else { return }
    activityTokens[id] = token
    keepTokens()
    sendUnsentTokens()
    if listening.contains("onActivityToken") { sendEvent("onActivityToken", ["token": token]) }
  }

  @MainActor private func ended(activity id: String) {
    let token = activityTokens.removeValue(forKey: id)
    keepTokens()
    if superseded.remove(id) != nil { return }
    if listening.contains("onActivityEnded") { sendEvent("onActivityEnded", ["token": token]) }
  }

  @MainActor
  private static func showCallPress(_ press: String, agentId: String) async {
    for activity in Activity<CallActivityAttributes>.activities
    where activity.attributes.agentId == agentId {
      var state = activity.content.state
      switch press {
      case "mute-microphone": state.microphoneMuted = true
      case "unmute-microphone": state.microphoneMuted = false
      case "mute-speaker": state.speakerMuted = true
      case "unmute-speaker": state.speakerMuted = false
      default: return
      }
      guard state != activity.content.state else { continue }
      await activity.update(
        .init(state: state, staleDate: nil, relevanceScore: CallRelevance.score))
    }
  }

  @MainActor private func restoreTokens() {
    let kept = UserDefaults.standard.dictionary(forKey: Self.tokensKey) as? [String: String] ?? [:]
    let standing = Set(Activity<AgentsActivityAttributes>.activities.map(\.id))
    activityTokens = kept.filter { standing.contains($0.key) }
    sentTokens = Set(UserDefaults.standard.stringArray(forKey: Self.sentTokensKey) ?? [])
    keepTokens()
  }

  @MainActor private func keepTokens() {
    sentTokens.formIntersection(activityTokens.values)
    UserDefaults.standard.set(activityTokens, forKey: Self.tokensKey)
    UserDefaults.standard.set(Array(sentTokens), forKey: Self.sentTokensKey)
  }

  @MainActor private func sendUnsentTokens() {
    for token in activityTokens.values where !sentTokens.contains(token) {
      send(activityToken: token)
    }
  }

  @MainActor private func send(activityToken token: String) {
    guard UIApplication.shared.applicationState != .active,
      let request = keptPhoneRequest(path: Self.activityTokenPath, body: { phone in
        ["deviceToken": phone.deviceToken, "environment": phone.environment, "token": token]
      })
    else { return }
    let application = UIApplication.shared
    var background = UIBackgroundTaskIdentifier.invalid
    background = application.beginBackgroundTask(withName: "live-activity-token") {
      application.endBackgroundTask(background)
    }
    URLSession.shared.dataTask(with: request) { [weak self] _, response, _ in
      let status = (response as? HTTPURLResponse)?.statusCode ?? 0
      DispatchQueue.main.async {
        if let self, (200..<300).contains(status) {
          self.sentTokens.insert(token)
          self.keepTokens()
        }
        application.endBackgroundTask(background)
      }
    }.resume()
  }

  private static func hex(_ data: Data) -> String {
    data.map { String(format: "%02x", $0) }.joined()
  }
}
