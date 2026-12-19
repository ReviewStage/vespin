import ActivityKit
import Foundation

struct AgentsActivityAttributes: ActivityAttributes {
  struct ContentState: Codable, Hashable {
    var running: Int
    var waiting: Int
    var agents: [Agent]
    var managers: [Manager]?
    var unmanaged: [Agent]?
    var option: String?
    var ask: Ask?
    var done: Int?
    var failed: Int?
    var since: Double?
    var outcomes: [Outcome]?
    var headline: Headline?
  }

  struct Ask: Codable, Hashable {
    var id: String
    var title: String
    var agent: String
    var face: Face?
    var harness: String?
    var askedAt: Double

    var askedDate: Date { Date(timeIntervalSince1970: askedAt / 1000) }
  }

  struct Outcome: Codable, Hashable, Identifiable {
    var id: String
    var title: String
    var harness: String?
    var endedAt: Double
    var failed: Bool

    var endedDate: Date { Date(timeIntervalSince1970: endedAt / 1000) }
  }

  struct Headline: Codable, Hashable {
    var kind: String
    var id: String
    var title: String
    var detail: String?
    var face: Face?
    var harness: String?
    var at: Double

    var date: Date { Date(timeIntervalSince1970: at / 1000) }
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
