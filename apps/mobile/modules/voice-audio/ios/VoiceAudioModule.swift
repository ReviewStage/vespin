import ExpoModulesCore
import StoreKit

private struct CallIdUnread: Error {}

public final class VoiceAudioModule: Module {
  private static let chinaRegion = "CN"
  private static let chinaStorefront = "CHN"

  private lazy var calls = SystemCalls { [weak self] event in self?.send(event) }
  private var callsMade = false

  public func definition() -> ModuleDefinition {
    Name("VoiceAudio")

    Events("onCallMuted", "onCallEnded")

    OnDestroy {
      DispatchQueue.main.async { if self.callsMade { self.calls.invalidate() } }
    }

    Function("preferSpeaker") { VoiceAudio.ownedByApp() }

    AsyncFunction("startCall") { (callId: String, name: String) async throws -> Bool in
      let id = try Self.uuid(callId)
      guard await Self.callKitAllowed() else { return false }
      try await self.asked { calls, done in calls.start(id, name: name, done: done) }
      return true
    }

    AsyncFunction("setCallMuted") { (callId: String, muted: Bool) async throws -> Void in
      let id = try Self.uuid(callId)
      try await self.asked { calls, done in calls.setMuted(id, muted, done: done) }
    }

    Function("finishCallMute") { (actionId: String, performed: Bool) throws -> Void in
      let id = try Self.uuid(actionId)
      self.report { $0.finishMute(id, performed: performed) }
    }

    AsyncFunction("endCall") { (callId: String) async throws -> Void in
      let id = try Self.uuid(callId)
      try await self.asked { calls, done in calls.end(id, done: done) }
    }

    Function("nameCall") { (callId: String, name: String) throws -> Void in
      let id = try Self.uuid(callId)
      self.report { $0.setName(id, name) }
    }

    Function("reportCallConnecting") { (callId: String) throws -> Void in
      let id = try Self.uuid(callId)
      self.report { $0.reportConnecting(id) }
    }

    Function("reportCallConnected") { (callId: String) throws -> Void in
      let id = try Self.uuid(callId)
      self.report { $0.reportConnected(id) }
    }

    Function("reportCallEnded") { (callId: String, failed: Bool) throws -> Void in
      let id = try Self.uuid(callId)
      self.report { $0.reportEnded(id, failed: failed) }
    }
  }

  private static func callKitAllowed() async -> Bool {
    if Locale.current.region?.identifier == chinaRegion { return false }
    return await Storefront.current?.countryCode != chinaStorefront
  }

  private static func uuid(_ callId: String) throws -> UUID {
    guard let id = UUID(uuidString: callId) else { throw CallIdUnread() }
    return id
  }

  private func report(_ act: @escaping (SystemCalls) -> Void) {
    DispatchQueue.main.async {
      self.callsMade = true
      act(self.calls)
    }
  }

  private func asked(
    _ act: @escaping (SystemCalls, @escaping (Error?) -> Void) -> Void
  ) async throws {
    try await withCheckedThrowingContinuation { (answer: CheckedContinuation<Void, Error>) in
      report { calls in
        act(calls) { error in
          if let error { answer.resume(throwing: error) } else { answer.resume() }
        }
      }
    }
  }

  private func send(_ event: SystemCallEvent) {
    switch event {
    case .muted(let id, let muted, let action):
      sendEvent(
        "onCallMuted",
        ["callId": id.uuidString.lowercased(), "muted": muted, "actionId": action.uuidString]
      )
    case .ended(let id):
      sendEvent("onCallEnded", ["callId": id.uuidString.lowercased()])
    }
  }
}
