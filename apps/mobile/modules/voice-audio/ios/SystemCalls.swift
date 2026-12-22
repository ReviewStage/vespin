import AVFoundation
import CallKit
import UIKit

enum SystemCallEvent {
  case muted(UUID, Bool)
  case held(UUID, Bool)
  case ended(UUID)
}

struct SystemCallReset: Error {}

final class SystemCalls: NSObject, CXProviderDelegate {
  private static let iconSide: CGFloat = 40

  private let controller = CXCallController()
  private let provider: CXProvider
  private let onEvent: (SystemCallEvent) -> Void
  private var current: UUID?
  private var asked: [UUID: (Error?) -> Void] = [:]

  init(onEvent: @escaping (SystemCallEvent) -> Void) {
    self.onEvent = onEvent
    provider = CXProvider(configuration: Self.configuration())
    super.init()
    provider.setDelegate(self, queue: .main)
  }

  private static func configuration() -> CXProviderConfiguration {
    let configuration = CXProviderConfiguration()
    configuration.maximumCallGroups = 1
    configuration.maximumCallsPerCallGroup = 1
    configuration.supportsVideo = false
    configuration.supportedHandleTypes = [.generic]
    configuration.includesCallsInRecents = false
    configuration.iconTemplateImageData = icon()
    return configuration
  }

  private static func icon() -> Data? {
    guard let mark = UIImage(named: "ProductMark") else { return nil }
    let scale = iconSide / max(mark.size.width, mark.size.height)
    let size = CGSize(width: mark.size.width * scale, height: mark.size.height * scale)
    let origin = CGPoint(x: (iconSide - size.width) / 2, y: (iconSide - size.height) / 2)
    return UIGraphicsImageRenderer(size: CGSize(width: iconSide, height: iconSide)).pngData { _ in
      mark.draw(in: CGRect(origin: origin, size: size))
    }
  }

  private static func update(named name: String) -> CXCallUpdate {
    let update = CXCallUpdate()
    update.localizedCallerName = name
    update.hasVideo = false
    update.supportsHolding = true
    update.supportsGrouping = false
    update.supportsUngrouping = false
    update.supportsDTMF = false
    return update
  }

  private func request(_ action: CXAction, done: @escaping (Error?) -> Void) {
    asked[action.uuid] = done
    controller.request(CXTransaction(action: action)) { [weak self] error in
      guard let error else { return }
      DispatchQueue.main.async { self?.settle(action, error) }
    }
  }

  private func settle(_ action: CXAction, _ error: Error? = nil) {
    asked.removeValue(forKey: action.uuid)?(error)
  }

  func start(_ id: UUID, name: String, done: @escaping (Error?) -> Void) {
    let action = CXStartCallAction(call: id, handle: CXHandle(type: .generic, value: name))
    action.isVideo = false
    action.contactIdentifier = name
    request(action, done: done)
  }

  func setMuted(_ id: UUID, _ muted: Bool, done: @escaping (Error?) -> Void) {
    request(CXSetMutedCallAction(call: id, muted: muted), done: done)
  }

  func end(_ id: UUID, done: @escaping (Error?) -> Void) {
    request(CXEndCallAction(call: id), done: done)
  }

  func setName(_ id: UUID, _ name: String) {
    provider.reportCall(with: id, updated: Self.update(named: name))
  }

  func reportConnecting(_ id: UUID) {
    provider.reportOutgoingCall(with: id, startedConnectingAt: Date())
  }

  func reportConnected(_ id: UUID) {
    provider.reportOutgoingCall(with: id, connectedAt: Date())
  }

  func reportEnded(_ id: UUID, failed: Bool) {
    if current == id {
      current = nil
      VoiceAudio.stopped()
    }
    provider.reportCall(with: id, endedAt: Date(), reason: failed ? .failed : .remoteEnded)
  }

  func invalidate() {
    provider.invalidate()
  }

  func providerDidReset(_ provider: CXProvider) {
    VoiceAudio.stopped()
    let unanswered = asked.values
    asked = [:]
    unanswered.forEach { $0(SystemCallReset()) }
    guard let id = current else { return }
    current = nil
    onEvent(.ended(id))
  }

  func provider(_ provider: CXProvider, perform action: CXStartCallAction) {
    do {
      try VoiceAudio.ownedByCallKit()
    } catch {
      action.fail()
      settle(action, error)
      return
    }
    current = action.callUUID
    action.fulfill()
    setName(action.callUUID, action.handle.value)
    settle(action)
  }

  func provider(_ provider: CXProvider, perform action: CXSetMutedCallAction) {
    onEvent(.muted(action.callUUID, action.isMuted))
    action.fulfill()
    settle(action)
  }

  func provider(_ provider: CXProvider, perform action: CXSetHeldCallAction) {
    onEvent(.held(action.callUUID, action.isOnHold))
    action.fulfill()
  }

  func provider(_ provider: CXProvider, perform action: CXEndCallAction) {
    if current == action.callUUID {
      current = nil
      VoiceAudio.stopped()
    }
    onEvent(.ended(action.callUUID))
    action.fulfill()
    settle(action)
  }

  func provider(_ provider: CXProvider, timedOutPerforming action: CXAction) {
    settle(action, CXErrorCodeRequestTransactionError(.unknown))
  }

  func provider(_ provider: CXProvider, didActivate audioSession: AVAudioSession) {
    VoiceAudio.activated(audioSession)
  }

  func provider(_ provider: CXProvider, didDeactivate audioSession: AVAudioSession) {
    VoiceAudio.deactivated(audioSession)
  }
}
