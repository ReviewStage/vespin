import AVFoundation
import os

private enum PlaybackSession {
  private static let log = Logger(subsystem: "dev.vespin.ios", category: "playback-audio")
  private static let queue = DispatchQueue(label: "dev.vespin.ios.playback-audio", qos: .userInitiated)
  private static var heard = Set<ObjectIdentifier>()
  private static var active = false

  static func set(_ id: ObjectIdentifier, heard isHeard: Bool) {
    queue.async {
      if isHeard { heard.insert(id) } else { heard.remove(id) }
      let session = AVAudioSession.sharedInstance()
      let heldByCallOrDictation = session.category == .playAndRecord
      guard !heldByCallOrDictation else {
        active = false
        return
      }

      do {
        if heard.isEmpty {
          defer { rest(session) }
          let wasActive = active
          active = false
          if wasActive { try session.setActive(false, options: .notifyOthersOnDeactivation) }
        } else if !active {
          try session.setCategory(.playback, mode: .moviePlayback)
          try session.setActive(true)
          active = true
        }
      } catch {
        log.error("The audio session did not change: \(error.localizedDescription, privacy: .public)")
      }
    }
  }

  private static func rest(_ session: AVAudioSession) {
    guard session.category != .ambient else { return }
    do {
      try session.setCategory(.ambient)
    } catch {
      log.error("The audio session did not return to ambient: \(error.localizedDescription, privacy: .public)")
    }
  }
}

public final class PlaybackAudio {
  private let player: AVPlayer
  private var changes: [NSKeyValueObservation] = []

  @MainActor public var held = false {
    didSet { update() }
  }

  public init(_ player: AVPlayer) {
    self.player = player
    changes = [
      player.observe(\.timeControlStatus) { [weak self] _, _ in self?.changed() },
      player.observe(\.isMuted) { [weak self] _, _ in self?.changed() },
      player.observe(\.currentItem?.tracks) { [weak self] _, _ in self?.changed() },
    ]
    changed()
  }

  deinit {
    changes.forEach { $0.invalidate() }
    PlaybackSession.set(ObjectIdentifier(self), heard: false)
  }

  @MainActor private var hasSound: Bool {
    player.currentItem?.tracks.contains { $0.assetTrack?.mediaType == .audio } ?? false
  }

  private func changed() {
    Task { @MainActor [weak self] in self?.update() }
  }

  @MainActor private func update() {
    let plays = held || player.timeControlStatus != .paused
    PlaybackSession.set(ObjectIdentifier(self), heard: plays && !player.isMuted && hasSound)
  }
}
