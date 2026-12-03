import ActivityKit
import Foundation

struct CallActivityAttributes: ActivityAttributes {
  struct ContentState: Codable, Hashable {
    var agentName: String
    var stage: String
    var startedAt: Double?
    var line: String
    var microphoneMuted: Bool
    var speakerMuted: Bool

    var start: Date? { startedAt.map { Date(timeIntervalSince1970: $0 / 1000) } }
  }

  var agentId: String
}
