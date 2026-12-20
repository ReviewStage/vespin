import ActivityKit
import Foundation

struct AgentsActivityAttributes: ActivityAttributes {
  struct ContentState: Codable, Hashable {
    var running: Int
    var waiting: Int
    var agents: [Agent]
    var managers: [Manager]?
    var unmanaged: [Agent]?
    var look: String?
  }

  struct Agent: Codable, Hashable, Identifiable {
    var id: String
    var title: String
    var startedAt: Double
    var harness: String?

    var turnStart: Date { Date(timeIntervalSince1970: startedAt / 1000) }
  }

  struct Manager: Codable, Hashable, Identifiable {
    var id: String
    var name: String
    var face: Face
    var working: Int
    var agents: [Agent]?
    var unlisted: Int?
  }

  struct Face: Codable, Hashable {
    var character: String
    var color: String
    var emoji: String?
    var glyph: String?
  }
}
