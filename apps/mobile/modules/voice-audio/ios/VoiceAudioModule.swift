import AVFoundation
import ExpoModulesCore
import WebRTC

public final class VoiceAudioModule: Module {
  public func definition() -> ModuleDefinition {
    Name("VoiceAudio")

    Function("preferSpeaker") {
      let configuration = RTCAudioSessionConfiguration.webRTC()
      configuration.category = AVAudioSession.Category.playAndRecord.rawValue
      configuration.mode = AVAudioSession.Mode.voiceChat.rawValue
      configuration.categoryOptions = [.defaultToSpeaker, .allowBluetoothHFP]
      RTCAudioSessionConfiguration.setWebRTC(configuration)
      try? AVAudioSession.sharedInstance().setAllowHapticsAndSystemSoundsDuringRecording(true)
    }
  }
}
