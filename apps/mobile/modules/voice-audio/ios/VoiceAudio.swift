import AVFoundation
import WebRTC

enum VoiceAudio {
  static func speakerConfiguration() -> RTCAudioSessionConfiguration {
    let configuration = RTCAudioSessionConfiguration.webRTC()
    configuration.category = AVAudioSession.Category.playAndRecord.rawValue
    configuration.mode = AVAudioSession.Mode.voiceChat.rawValue
    configuration.categoryOptions = [.defaultToSpeaker, .allowBluetoothHFP]
    RTCAudioSessionConfiguration.setWebRTC(configuration)
    try? AVAudioSession.sharedInstance().setAllowHapticsAndSystemSoundsDuringRecording(true)
    return configuration
  }

  static func ownedByApp() {
    _ = speakerConfiguration()
    RTCAudioSession.sharedInstance().useManualAudio = false
  }

  static func ownedByCallKit() throws {
    let configuration = speakerConfiguration()
    let session = RTCAudioSession.sharedInstance()
    session.isAudioEnabled = false
    session.useManualAudio = true
    session.lockForConfiguration()
    defer { session.unlockForConfiguration() }
    try session.setConfiguration(configuration)
  }

  static func activated(_ audioSession: AVAudioSession) {
    let session = RTCAudioSession.sharedInstance()
    session.audioSessionDidActivate(audioSession)
    session.isAudioEnabled = true
  }

  static func deactivated(_ audioSession: AVAudioSession) {
    let session = RTCAudioSession.sharedInstance()
    session.audioSessionDidDeactivate(audioSession)
    session.isAudioEnabled = false
  }

  static func ended(_ audioSession: AVAudioSession) {
    let stillSetForCall = audioSession.category == .playAndRecord && audioSession.mode == .voiceChat
    guard stillSetForCall else { return }
    do {
      try audioSession.setCategory(.ambient)
    } catch {
      NSLog("The audio session did not return to ambient after a call: %@", error.localizedDescription)
    }
  }

  static func resumed() {
    let session = RTCAudioSession.sharedInstance()
    session.isAudioEnabled = session.isActive
  }

  static func stopped() {
    RTCAudioSession.sharedInstance().isAudioEnabled = false
  }
}
