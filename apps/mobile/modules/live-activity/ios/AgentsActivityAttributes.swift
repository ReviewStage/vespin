// AgentsActivityAttributes.swift -- the one Live Activity of a member's running agents, as the service's pushes start, update, and end it.
//
// ActivityKit matches a push to this type by its bare name, the payload's
// `attributes-type` (`LIVE_ACTIVITY_ATTRIBUTES_TYPE`), so the app's module
// and the widget extension each build this same file: `app.config.ts`
// copies it beside the widget's Swift. The content state is the payload
// `@repo/features/live-activity-wire` declares, key for key. Note that an
// instant is epoch milliseconds, because ActivityKit decodes a `Date` as
// seconds since 2001. The Managers and the agents under none are optional,
// since an activity a service from before them started carries neither, and
// a member none of whose agents works under a Manager is sent neither.

import ActivityKit
import Foundation

struct AgentsActivityAttributes: ActivityAttributes {
  struct ContentState: Codable, Hashable {
    /// How many of the member's agents are running.
    var running: Int
    /// How many asks wait on the member.
    var waiting: Int
    /// Up to three running agents, the newest turn first.
    var agents: [Agent]
    /// The Managers the running agents work under, the busiest first; none from a service before them, or where none of them works under one.
    var managers: [Manager]?
    /// The running agents under no Manager the member sees, each its own row after the Managers', the newest turn first.
    var unmanaged: [Agent]?
  }

  struct Agent: Codable, Hashable, Identifiable {
    var id: String
    var title: String
    /// When its turn began, in epoch milliseconds.
    var startedAt: Double
    /// The provider whose harness it runs in (`MODEL_PROVIDER`), whose mark leads its row; none where it is not known, or from a service before it.
    var harness: String?

    var turnStart: Date { Date(timeIntervalSince1970: startedAt / 1000) }
  }

  /// A Manager some of the running agents work under: its face, its name, and how many of them work.
  struct Manager: Codable, Hashable, Identifiable {
    var id: String
    var name: String
    var face: Face
    var working: Int
  }

  /// A Manager's face, as `@repo/features/manager-face` stores it: its character and color, and the emoji it wears in the character's place, if any. Note that its Lucide glyph, if any, is not read, since the widget holds none of the glyphs a face may wear, so such a face draws its character.
  struct Face: Codable, Hashable {
    var character: String
    var color: String
    var emoji: String?
  }
}
