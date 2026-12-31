import AVFoundation
import CallKit
import UIKit

enum SystemCallEvent {
  case muted(UUID, Bool, action: UUID)
  case ended(UUID)
}

enum SystemCallFailure: Error {
  case callUnknown
  case notPerformed
  case providerReset
  case timedOut
}

final class SystemCalls: NSObject, CXProviderDelegate {
  private static let iconSide: CGFloat = 40

  private let controller = CXCallController(queue: .main)
  private let provider: CXProvider
  private let onEvent: (SystemCallEvent) -> Void
  private var current: UUID?
  private var asked: [UUID: (Error?) -> Void] = [:]
  private var mutes: [UUID: CXSetMutedCallAction] = [:]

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
      if let error { self?.settle(action, error) }
    }
  }

  private func settle(_ action: CXAction, _ error: Error? = nil) {
    asked.removeValue(forKey: action.uuid)?(error)
  }

  private func stands(_ action: CXCallAction) -> Bool {
    if current == action.callUUID { return true }
    action.fail()
    settle(action, SystemCallFailure.callUnknown)
    return false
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

  func finishMute(_ actionId: UUID, performed: Bool) {
    guard let action = mutes.removeValue(forKey: actionId) else { return }
    if performed {
      action.fulfill()
      settle(action)
    } else {
      action.fail()
      settle(action, SystemCallFailure.notPerformed)
    }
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
    mutes = [:]
    unanswered.forEach { $0(SystemCallFailure.providerReset) }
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
    guard stands(action) else { return }
    mutes[action.uuid] = action
    onEvent(.muted(action.callUUID, action.isMuted, action: action.uuid))
  }

  func provider(_ provider: CXProvider, perform action: CXSetHeldCallAction) {
    guard stands(action) else { return }
    if action.isOnHold { VoiceAudio.stopped() } else { VoiceAudio.resumed() }
    action.fulfill()
  }

  func provider(_ provider: CXProvider, perform action: CXEndCallAction) {
    guard stands(action) else { return }
    current = nil
    VoiceAudio.stopped()
    onEvent(.ended(action.callUUID))
    action.fulfill()
    settle(action)
  }

  func provider(_ provider: CXProvider, timedOutPerforming action: CXAction) {
    mutes.removeValue(forKey: action.uuid)
    settle(action, SystemCallFailure.timedOut)
  }

  func provider(_ provider: CXProvider, didActivate audioSession: AVAudioSession) {
    VoiceAudio.activated(audioSession)
  }

  func provider(_ provider: CXProvider, didDeactivate audioSession: AVAudioSession) {
    VoiceAudio.deactivated(audioSession)
    if current == nil { VoiceAudio.ended(audioSession) }
  }
}
