import AVFoundation
import ExpoModulesCore

final class PlaybackAudioObject: SharedObject {
  private(set) var audio: PlaybackAudio?

  init(_ player: AVPlayer) {
    audio = PlaybackAudio(player)
    super.init()
  }

  override func sharedObjectDidRelease() { audio = nil }
}

public final class PlaybackAudioModule: Module {
  public func definition() -> ModuleDefinition {
    Name("PlaybackAudio")

    Class("PlaybackAudio", PlaybackAudioObject.self) {
      Constructor { (player: SharedRef<AVPlayer>) -> PlaybackAudioObject in PlaybackAudioObject(player.ref) }

      Property("hasSound") { (object: PlaybackAudioObject) -> Bool in object.audio?.hasSound ?? false }
    }
  }
}
