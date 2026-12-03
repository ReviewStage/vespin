// AgentsLiveActivity.swift -- the widget extension: the member's running agents in the Dynamic Island, on the Lock Screen, and on an Apple Watch or in CarPlay, beside a voice call's own activity (`CallLiveActivity.swift`) and the Inbox widget (`InboxWidget.swift`).
//
// One activity stands for every running agent of the member's
// (`AgentsActivityAttributes`). The compact and minimal presentations say
// how many are working, and the compact one's trailing side ticks the
// newest turn's time while any works, which the system advances itself, so
// the island shows work moving. The expanded one and the Lock Screen list
// the Managers the running agents work under, each with its face, its
// name, and how many of its agents are working, then the agents under no
// Manager the member sees, each its own row, in four rows at most
// (`ManagedList`); where none works under a Manager, or a service from
// before Managers pushed it, they list up to three agents. An agent's row
// holds its harness's tile (`AgentTileMark`), its title, and the time its
// turn has run, and no control: stopping
// an agent is a press on its page in the app. Every such
// time is an `ElapsedTime`, which fits its
// widest reading and reads hours and minutes once the screen dims. While
// agents work the count stands as words alone, with no mark beside it,
// since a Live Activity runs no animation of its own and a still working
// mark read as stuck (`CountLabel`); once none does it stands by the
// panel's done mark, in the same row and place, in the
// working blue or the done green, and copper (`Attention`) marks only what
// wants the member: the asks waiting, the compact presentation's Inbox
// glyph, and the keyline while one waits.
// Nothing in it is a link, so no row or region opens a page of the app: a
// person swipes it away more often than they open it, and a swipe the
// system read as a tap opened an agent. A tap still opens the
// app, as iOS opens it on any activity. In StandBy the system stands the
// minimal presentation at the top of the screen and, once tapped, the Lock
// Screen's scaled up to fill it on the default background, red in Night
// Mode; the small family is Apple Watch's and CarPlay's alone. The colors are the brand's, written
// into this target's asset catalog by `app.config.ts`. Every presentation
// has a preview at the end of the file.

import ActivityKit
import SwiftUI
import UIKit
import WidgetKit

@main
struct AgentsWidgets: WidgetBundle {
  var body: some Widget {
    AgentsLiveActivity()
    CallLiveActivity()
    InboxWidget()
    NewTaskControl()
  }
}

struct AgentsLiveActivity: Widget {
  var body: some WidgetConfiguration {
    ActivityConfiguration(for: AgentsActivityAttributes.self) { context in
      ActivityContentView(state: context.state)
    } dynamicIsland: { context in
      let state = context.state
      return DynamicIsland {
        // Note that the header stands in from the island's sides as far as the rows do, so its ends line up with the rows' titles and times.
        DynamicIslandExpandedRegion(.leading) {
          if state.running > 0 {
            CountLabel(state: state).padding(.leading, ExpandedInset.side)
          }
        }
        DynamicIslandExpandedRegion(.trailing) {
          if state.running > 0 {
            WaitingLabel(state: state).padding(.trailing, ExpandedInset.side)
          }
        }
        // Note that the rows stand in from the island's sides, since its corners curve in under the rows' ends and clipped a title's first letter.
        // Note that once none works the header stands alone in the rows' place, below the camera where the island centers it top to bottom, and in from the sides as far as the rows, so the done mark and the asks stand at the edges the count and the asks stood at.
        DynamicIslandExpandedRegion(.bottom) {
          Group {
            if state.running > 0 {
              RunningRows(state: state)
            } else {
              HeaderRow(state: state)
            }
          }
          .padding(.horizontal, ExpandedInset.side)
        }
      } compactLeading: {
        CompactMark(state: state)
      } compactTrailing: {
        CompactTrailing(state: state)
      } minimal: {
        MinimalCount(state: state)
      }
      .keylineTint(state.keyline)
    }
    .supplementalActivityFamilies([.small])
  }
}

// MARK: - Presentations

/// The Lock Screen's presentation, and the small one an Apple Watch or CarPlay draws.
struct ActivityContentView: View {
  @Environment(\.activityFamily) private var family
  let state: AgentsActivityAttributes.ContentState

  var body: some View {
    switch family {
    case .small:
      VStack(alignment: .leading, spacing: 2) {
        CountLabel(state: state)
        if let manager = state.managers?.first {
          Text(manager.name).font(.caption).lineLimit(1)
          Text(manager.workingText).font(.caption2).monospacedDigit().foregroundStyle(.secondary)
        } else if let agent = state.agents.first {
          Text(agent.title).font(.caption).lineLimit(1)
          ElapsedTime(start: agent.turnStart, fields: ElapsedTime.Fields.row, alignment: .leading)
            .font(.caption2)
            .foregroundStyle(.secondary)
        }
      }
      .frame(maxWidth: .infinity, alignment: .leading)
      .padding(8)
    default:
      // Note that once none works the header stands alone, in the same row as while agents work, so the done mark and the asks stand where the count and the asks stood, centered top to bottom by the even padding.
      // Note that the rows stand closer under the header while a Manager's are drawn, so four of them and the header fit the Lock Screen's 160 points.
      VStack(alignment: .leading, spacing: state.managers == nil ? 10 : 8) {
        HeaderRow(state: state)
        if state.running > 0 {
          RunningRows(state: state)
        }
      }
      .padding(16)
    }
  }
}

/// How many agents are working, in words alone, or that they all finished, by the panel's done mark, in the working blue or the done green.
///
/// Note that no mark stands beside the working count, since a Live Activity
/// is drawn once and archived: only time-driven text and a timer's progress
/// advance on their own, and anything else moves only in the two seconds
/// after an update, and never with the screen dimmed (WidgetKit's
/// "Animating data updates in widgets and Live Activities"). So the panel's
/// working mark stood frozen mid-lap and read as stuck, and the elapsed
/// times are what show work moving.
struct CountLabel: View {
  let state: AgentsActivityAttributes.ContentState

  var body: some View {
    Group {
      if state.running > 0 {
        count
      } else {
        Label {
          count
        } icon: {
          Image("TaskStatusDone").accessibilityHidden(true)
        }
      }
    }
    .font(.subheadline.weight(.semibold))
    .monospacedDigit()
    .foregroundStyle(state.tone)
    .lineLimit(1)
  }

  private var count: some View {
    Text(state.countText).contentTransition(.numericText(value: Double(state.running)))
  }
}

/// The header: the count or the done mark at the leading edge and any asks waiting at the trailing edge, the same row while agents work and once none does.
struct HeaderRow: View {
  let state: AgentsActivityAttributes.ContentState

  var body: some View {
    HStack {
      CountLabel(state: state)
      Spacer()
      WaitingLabel(state: state)
    }
  }
}

/// How many asks need the member, in the panel's words and copper; nothing while none does.
struct WaitingLabel: View {
  let state: AgentsActivityAttributes.ContentState

  var body: some View {
    if state.waiting > 0 {
      Label {
        Text(state.waitingText).contentTransition(.numericText(value: Double(state.waiting)))
      } icon: {
        Image("Inbox")
      }
      .font(.caption.weight(.medium))
      .foregroundStyle(Color("Attention"))
      .lineLimit(1)
    }
  }
}

/// The rows the running agents stand in: their Managers' and then those under none, or, where none works under a Manager or from a service before Managers, the agents themselves.
struct RunningRows: View {
  let state: AgentsActivityAttributes.ContentState

  var body: some View {
    if let managers = state.managers {
      ManagedList(managers: managers, agents: state.unmanaged ?? [])
    } else {
      AgentList(state: state)
    }
  }
}

/// The Managers the running agents work under, the busiest first, then the agents under none, each its own row, as many as the Lock Screen's height fits (`LIVE_ACTIVITY_BOUNDS.MAX_ROWS`).
struct ManagedList: View {
  /// The most rows, Managers' and agents' together.
  static let most = 4
  /// The room between two rows, in points, closer than the agents' own list, so four rows and the header fit the Lock Screen's 160 points.
  static let spacing: CGFloat = 6

  let managers: [AgentsActivityAttributes.Manager]
  let agents: [AgentsActivityAttributes.Agent]

  var body: some View {
    VStack(spacing: Self.spacing) {
      ForEach(managers.prefix(Self.most)) { manager in
        ManagerRow(manager: manager)
      }
      ForEach(agents.prefix(max(0, Self.most - managers.count))) { agent in
        AgentRow(agent: agent)
      }
    }
  }
}

/// One Manager's row: its face, its name, and how many of its agents are working.
struct ManagerRow: View {
  /// A face's side, in points: a sidebar row's.
  static let faceSide: CGFloat = 20

  let manager: AgentsActivityAttributes.Manager

  var body: some View {
    HStack(spacing: 8) {
      ManagerFaceMark(face: manager.face, size: Self.faceSide).accessibilityHidden(true)
      Text(manager.name).font(.subheadline.weight(.medium)).lineLimit(1)
      Spacer(minLength: 4)
      Text(manager.workingText)
        .contentTransition(.numericText(value: Double(manager.working)))
        .font(.caption)
        .monospacedDigit()
        .foregroundStyle(.secondary)
        .lineLimit(1)
    }
  }
}

/// A Manager's face, as the app draws it (`@repo/ui-native`'s `ManagerFace`), at rest: its character, one vector picture of the catalog in its color, or its emoji on a disc of its color's fill, inside a hairline in the light. A character or a color this build does not know draws as the set's first, as the app reads one.
struct ManagerFaceMark: View {
  /// How much of the disc an emoji fills, as the app's faces do.
  static let emojiScale: CGFloat = 0.62

  @Environment(\.colorScheme) private var scheme
  let face: AgentsActivityAttributes.Face
  let size: CGFloat

  var body: some View {
    if let emoji = face.emoji {
      Text(emoji)
        .font(.system(size: size * Self.emojiScale))
        .lineLimit(1)
        .fixedSize()
        .frame(width: size, height: size)
        .background {
          Circle().fill(Color(Self.held(color: "ManagerFaces/fill-\(face.color)") ?? Self.defaultFill))
        }
        .overlay {
          if scheme == .light {
            Circle().strokeBorder(Color("ManagerFaceEdge"), lineWidth: 0.5)
          }
        }
    } else {
      Image(Self.held(image: "ManagerFaces/\(face.character)-rest-\(face.color)") ?? Self.defaultCharacter)
        .resizable()
        .frame(width: size, height: size)
    }
  }

  /// The set's first character and color, which a face of a character or a color this build does not know draws as (`managerFaceSchema`).
  private static let defaultCharacter = "ManagerFaces/ghost-rest-yellow"
  private static let defaultFill = "ManagerFaces/fill-yellow"

  /// The catalog's color or picture of the name given, where the catalog holds one.
  private static func held(color name: String) -> String? { UIColor(named: name) == nil ? nil : name }
  private static func held(image name: String) -> String? { UIImage(named: name) == nil ? nil : name }
}

/// The running agents, the newest turn first.
struct AgentList: View {
  let state: AgentsActivityAttributes.ContentState

  var body: some View {
    VStack(spacing: 8) {
      ForEach(state.agents.prefix(3)) { agent in
        AgentRow(agent: agent)
      }
    }
  }
}

/// One running agent: its title and the time its turn has run, the time at the trailing edge, in line with the header's asks.
struct AgentRow: View {
  let agent: AgentsActivityAttributes.Agent

  var body: some View {
    // Note that the tile stands where a Manager's row stands its face, at the same side and gap, so the titles of both kinds line up.
    HStack(spacing: 8) {
      AgentTileMark(harness: agent.harness, size: ManagerRow.faceSide)
      HStack(spacing: 4) {
        Text(agent.title).font(.subheadline.weight(.medium)).lineLimit(1)
        Spacer(minLength: 4)
        ElapsedTime(start: agent.turnStart, fields: ElapsedTime.Fields.row, alignment: .trailing)
          .contentTransition(.numericText(countsDown: false))
          .font(.caption)
          .foregroundStyle(.secondary)
      }
    }
  }
}

/// An agent's tile, as the app's rows lead an agent with it (`@repo/ui-native`'s `AgentTile`): a rounded square on the well, the mark of the harness it runs in on it, Claude's spark and Gemini's in their own colors and OpenAI's blossom and Cursor's cube in the ink, or the agents' HardHat where the harness is not known. It is never heard, as the app's is not, since it stands beside the title it leads.
struct AgentTileMark: View {
  /// How round the tile's corners stand, and how much of it a mark or the HardHat fills, of its side, as the app's tile (`TILE_ROUNDING`, `TILE_MARK_SCALE`, `TILE_GLYPH_SCALE`).
  static let rounding: CGFloat = 0.28
  static let markScale: CGFloat = 0.72
  static let glyphScale: CGFloat = 0.5

  /// Each harness's mark, by its provider, as the app's catalog names them (`HARNESS_MARK_ASSET`).
  static let marks = [
    "anthropic": "ClaudeMark",
    "openai": "OpenAIMark",
    "cursor": "CursorMark",
    "google": "GeminiMark",
  ]

  let harness: String?
  let size: CGFloat

  var body: some View {
    ZStack {
      RoundedRectangle(cornerRadius: size * Self.rounding).fill(Color("Well"))
      if let mark = harness.flatMap({ Self.marks[$0] }) {
        Image(mark)
          .resizable()
          .scaledToFit()
          .frame(width: size * Self.markScale, height: size * Self.markScale)
          .foregroundStyle(Color("Text"))
      } else {
        Image("HardHat")
          .font(.system(size: size * Self.glyphScale))
          .foregroundStyle(Color("Text"))
      }
    }
    .frame(width: size, height: size)
    .accessibilityHidden(true)
  }
}

/// How far the expanded island's header and rows stand in from its sides, in points, clear of the curve of its corners.
enum ExpandedInset {
  static let side: CGFloat = 8
}

/// The compact island's leading side: the Inbox glyph in copper while an ask needs the member, else how many work, beside the trailing side's ticking time, or the done mark once none does.
struct CompactMark: View {
  let state: AgentsActivityAttributes.ContentState

  var body: some View {
    if state.waiting > 0 {
      Image("Inbox").foregroundStyle(Color("Attention"))
    } else if state.running > 0 {
      RunningCount(state: state)
    } else {
      Image("TaskStatusDone").foregroundStyle(state.tone).accessibilityHidden(true)
    }
  }
}

/// The compact island's trailing side: while any agent works, the time the newest turn has run, which the system ticks every second, so the island always shows work moving; the count once none does. Note that the count still stands in the minimal presentation and in the expanded island and Lock Screen headers.
struct CompactTrailing: View {
  let state: AgentsActivityAttributes.ContentState

  var body: some View {
    if state.running > 0 {
      ElapsedTime(start: state.newestTurnStart, fields: ElapsedTime.Fields.compact, alignment: .trailing)
        .foregroundStyle(state.tone)
    } else {
      RunningCount(state: state)
    }
  }
}

/// How long a turn has run since `start`, which the system advances itself.
///
/// Lit, it reads as a timer of at most `fields` fields, so the compact
/// island's two read "4:05" under an hour and "22:38", hours and minutes,
/// past it, where its seconds would make it too wide for the island. Dimmed,
/// as Always On stands the screen, it reads hours and minutes, "0:04" and
/// "22:38", in place of the timer: the system drops a timer's seconds there,
/// since it redraws too seldom to tick them, and spells what is left out in
/// words ("22 hours, 38 minutes"), too wide for any of the places it stands.
///
/// Note that such text fills every width it is offered, since the system lays
/// a widget out once and cannot measure the readings to come (Apple's
/// `Text.init(_:format:)`), so it stands in a hidden template of its widest
/// reading, which sizes it to the font it is drawn in: a turn runs a day at
/// most (`TURN_DEADLINE.CAP_MS` in `@repo/features/turn-deadline`), so two
/// digits of hours always fit.
struct ElapsedTime: View {
  /// The most fields the lit timer shows where each stands.
  enum Fields {
    /// The compact island's narrow side: minutes and seconds, or hours and minutes.
    static let compact = 2
    /// A row's room: hours, minutes, and seconds.
    static let row = 3
  }

  @Environment(\.isLuminanceReduced) private var dimmed
  let start: Date
  let fields: Int
  /// The edge the reading stands against within its template's width.
  let alignment: HorizontalAlignment

  /// The widest reading at `fields`, with every digit a zero, which a monospaced digit draws as wide as any.
  private var template: String { fields > Fields.compact ? "00:00:00" : "00:00" }

  var body: some View {
    Text(template)
      .hidden()
      .overlay(alignment: Alignment(horizontal: alignment, vertical: .center)) {
        reading
          .multilineTextAlignment(alignment == .leading ? .leading : .trailing)
      }
      .monospacedDigit()
      .lineLimit(1)
  }

  @ViewBuilder private var reading: some View {
    if dimmed {
      Text(.durationOffset(to: start), format: .time(pattern: .hourMinute(padHourToLength: 1, roundSeconds: .down)))
    } else {
      Text(.currentDate, format: .timer(countingUpIn: start..<Date.distantFuture, maxFieldCount: fields))
    }
  }
}

/// The minimal presentation: the count alone, in a square as wide as it is tall (`SquareLayout`).
///
/// Note that the system sizes the minimal presentation's bubble to what it
/// holds, round or oval by its shape, beside the island and alone at the top
/// of StandBy's screen. A lone digit stands half as wide as its line is tall,
/// so its bubble stood as an upright oval, which StandBy drew as a dark leaf;
/// in its square the bubble is round, as the system's own are.
struct MinimalCount: View {
  let state: AgentsActivityAttributes.ContentState

  var body: some View {
    SquareLayout {
      RunningCount(state: state)
    }
  }
}

/// Stands its one view at the center of a square whose side is the longer of the view's own width and height.
struct SquareLayout: Layout {
  func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
    let size = subviews.first?.sizeThatFits(.unspecified) ?? .zero
    let side = max(size.width, size.height)
    return CGSize(width: side, height: side)
  }

  func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
    subviews.first?.place(at: CGPoint(x: bounds.midX, y: bounds.midY), anchor: .center, proposal: .unspecified)
  }
}

/// The count alone, as the minimal presentation and the compact island once none works stand it, rolling as it changes.
struct RunningCount: View {
  let state: AgentsActivityAttributes.ContentState

  var body: some View {
    Text("\(state.running)")
      .monospacedDigit()
      .contentTransition(.numericText(value: Double(state.running)))
      .foregroundStyle(state.tone)
  }
}

// MARK: - The state as drawn

extension AgentsActivityAttributes.Manager {
  /// How many of its agents are working, in the count's words.
  var workingText: String { "\(working) working" }
}

extension AgentsActivityAttributes.ContentState {
  /// The count's words: how many are working, or that they all finished.
  var countText: String { running > 0 ? "\(running) working" : "Done" }

  /// How many asks need the member, in the panel's words (`NEEDS_YOU` in `@repo/features/inbox-list-model`): "1 needs you", "3 need you".
  var waitingText: String { "\(waiting) \(waiting == 1 ? "needs" : "need") you" }

  /// When the newest running turn began, which the compact island's timer counts from; now where none is listed.
  var newestTurnStart: Date { agents.first?.turnStart ?? .now }

  /// The count's tone: the working blue, or the done green once none works. Copper is left for what needs the member.
  var tone: Color { Color(running > 0 ? "Working" : "Complete") }

  /// The island's keyline: copper while an ask needs the member, else the count's tone.
  var keyline: Color { waiting > 0 ? Color("Attention") : tone }

  /// An agent's page in the app, which a call's activity opens (`CallLiveActivity.swift`).
  static func route(agent id: String) -> URL {
    var components = URLComponents()
    components.scheme = "vespin"
    components.host = "tasks"
    components.path = "/agent/\(id)"
    return components.url!
  }
}

// MARK: - Previews

extension AgentsActivityAttributes.ContentState {
  fileprivate static let working = Self(
    running: 3, waiting: 0,
    agents: [
      .init(
        id: "a1", title: "Fix the token refresh",
        startedAt: Date.now.addingTimeInterval(-94).timeIntervalSince1970 * 1000, harness: "anthropic"),
      .init(
        id: "a2", title: "Add Live Activities",
        startedAt: Date.now.addingTimeInterval(-612).timeIntervalSince1970 * 1000, harness: "openai"),
      .init(
        id: "a3", title: "Resend expired invites",
        startedAt: Date.now.addingTimeInterval(-8).timeIntervalSince1970 * 1000),
    ])
  /// Managers in a character's face and an emoji's, then an agent under none, in its own row.
  fileprivate static let managed = Self(
    running: 4, waiting: 1, agents: working.agents,
    managers: [
      .init(id: "m1", name: "Release manager", face: .init(character: "planet", color: "blue"), working: 2),
      .init(id: "m3", name: "Triage manager", face: .init(character: "ghost", color: "purple", emoji: "🧭"), working: 1),
    ],
    unmanaged: [working.agents[2]])
  /// Four Managers, as many rows as stand, and no agent under none.
  fileprivate static let managersOnly = Self(
    running: 5, waiting: 0, agents: working.agents,
    managers: [
      .init(id: "m1", name: "Release manager", face: .init(character: "planet", color: "blue"), working: 2),
      .init(id: "m2", name: "Docs manager", face: .init(character: "mug", color: "green"), working: 1),
      .init(id: "m3", name: "Triage manager", face: .init(character: "ghost", color: "purple", emoji: "🧭"), working: 1),
      .init(id: "m4", name: "Alerts manager", face: .init(character: "planet", color: "orange"), working: 1),
    ],
    unmanaged: [])
  fileprivate static let waitingOnYou = Self(running: 2, waiting: 1, agents: Array(working.agents.prefix(2)))
  /// Turns past an hour, the newest 22 hours and 38 minutes in, where the timers read their widest.
  fileprivate static let longRunning = Self(
    running: 2, waiting: 1,
    agents: [
      .init(
        id: "a4", title: "Migrate the billing ledger",
        startedAt: Date.now.addingTimeInterval(-(22 * 3600 + 38 * 60 + 12)).timeIntervalSince1970 * 1000),
      .init(
        id: "a5", title: "Watch the release",
        startedAt: Date.now.addingTimeInterval(-(23 * 3600 + 59 * 60)).timeIntervalSince1970 * 1000),
    ])
  fileprivate static let done = Self(running: 0, waiting: 0, agents: [])
}

#Preview("Lock Screen", as: .content, using: AgentsActivityAttributes()) {
  AgentsLiveActivity()
} contentStates: {
  AgentsActivityAttributes.ContentState.managed
  AgentsActivityAttributes.ContentState.managersOnly
  AgentsActivityAttributes.ContentState.working
  AgentsActivityAttributes.ContentState.waitingOnYou
  AgentsActivityAttributes.ContentState.longRunning
  AgentsActivityAttributes.ContentState.done
}

#Preview("Compact", as: .dynamicIsland(.compact), using: AgentsActivityAttributes()) {
  AgentsLiveActivity()
} contentStates: {
  AgentsActivityAttributes.ContentState.working
  AgentsActivityAttributes.ContentState.waitingOnYou
  AgentsActivityAttributes.ContentState.longRunning
}

#Preview("Minimal", as: .dynamicIsland(.minimal), using: AgentsActivityAttributes()) {
  AgentsLiveActivity()
} contentStates: {
  AgentsActivityAttributes.ContentState.working
  AgentsActivityAttributes.ContentState.waitingOnYou
}

#Preview("Expanded", as: .dynamicIsland(.expanded), using: AgentsActivityAttributes()) {
  AgentsLiveActivity()
} contentStates: {
  AgentsActivityAttributes.ContentState.managed
  AgentsActivityAttributes.ContentState.managersOnly
  AgentsActivityAttributes.ContentState.working
  AgentsActivityAttributes.ContentState.waitingOnYou
  AgentsActivityAttributes.ContentState.longRunning
  AgentsActivityAttributes.ContentState.done
}
