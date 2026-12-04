import AppIntents
import Foundation

struct CallPressIntent: LiveActivityIntent {
  static let title: LocalizedStringResource = "Voice call control"
  static let isDiscoverable = false

  static let pressed = Notification.Name("dev.vespin.live-activity.call-press")

  enum Press: String {
    case muteMicrophone = "mute-microphone"
    case unmuteMicrophone = "unmute-microphone"
    case muteSpeaker = "mute-speaker"
    case unmuteSpeaker = "unmute-speaker"
    case end = "end"
  }

  @Parameter(title: "Press") var press: String
  @Parameter(title: "Agent") var agentId: String

  init() {}

  init(_ press: Press, agentId: String) {
    self.press = press.rawValue
    self.agentId = agentId
  }

  func perform() async throws -> some IntentResult {
    let userInfo = ["press": press, "agentId": agentId]
    await MainActor.run {
      NotificationCenter.default.post(name: Self.pressed, object: nil, userInfo: userInfo)
    }
    return .result()
  }
}
