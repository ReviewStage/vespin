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
    AgentsWidget()
    MessageChiefControl()
  }
}

struct AgentsLiveActivity: Widget {
  var body: some WidgetConfiguration {
    ActivityConfiguration(for: AgentsActivityAttributes.self) { context in
      ActivityContentView(state: context.state)
    } dynamicIsland: { context in
      let state = context.state
      return DynamicIsland {
        DynamicIslandExpandedRegion(.leading) {
          LiveHeader(state: state).padding(.leading, LiveMetric.islandSide)
        }
        DynamicIslandExpandedRegion(.bottom) {
          if state.running > 0 || state.waiting > 0 {
            LiveRows(state: state)
              .padding(.horizontal, LiveMetric.islandSide)
              .padding(.top, LiveMetric.islandTop)
          }
        }
      } compactLeading: {
        Image("ProductMark")
          .resizable()
          .scaledToFit()
          .frame(width: LiveMetric.compactMark, height: LiveMetric.compactMark)
          .foregroundStyle(Color("Text"))
          .accessibilityHidden(true)
      } compactTrailing: {
        IslandCount(state: state)
      } minimal: {
        SquareLayout {
          IslandCount(state: state)
        }
      }
      .keylineTint(Color("TextMuted"))
    }
    .supplementalActivityFamilies([.small])
  }
}

struct ActivityContentView: View {
  @Environment(\.activityFamily) private var family
  let state: AgentsActivityAttributes.ContentState

  var body: some View {
    switch family {
    case .small:
      SmallActivity(state: state)
    default:
      VStack(alignment: .leading, spacing: LiveMetric.headerGap) {
        LiveHeader(state: state)
        if state.running > 0 || state.waiting > 0 {
          LiveRows(state: state)
        }
      }
      .padding(.horizontal, LiveMetric.lockHorizontal)
      .padding(.vertical, LiveMetric.lockVertical)
      .activityBackgroundTint(Color("Ground"))
      .activitySystemActionForegroundColor(Color("Text"))
    }
  }
}

struct SmallActivity: View {
  static let markSide: CGFloat = 14
  static let spacing: CGFloat = 3
  static let managedRoom = 2
  static let looseRoom = 3

  let state: AgentsActivityAttributes.ContentState

  var body: some View {
    VStack(alignment: .leading, spacing: Self.spacing) {
      CountLabel(state: state)
      if let manager = state.managers?.first {
        SmallManagerLine(manager: manager, total: state.running)
        let agents = Array((manager.agents ?? []).prefix(Self.managedRoom))
        SmallAgentLines(agents: agents, more: manager.unlisted ?? max(0, manager.working - agents.count))
      } else {
        let agents = Array(state.agents.prefix(Self.looseRoom))
        SmallAgentLines(agents: agents, more: max(0, state.running - agents.count))
      }
    }
    .frame(maxWidth: .infinity, alignment: .leading)
    .padding(8)
  }
}

struct SmallManagerLine: View {
  let manager: AgentsActivityAttributes.Manager
  let total: Int
  var side = SmallActivity.markSide

  var body: some View {
    HStack(spacing: 5) {
      ManagerFaceMark(face: manager.face, size: side).accessibilityHidden(true)
      Text(manager.name).font(.caption.weight(.medium)).lineLimit(1)
      if manager.working != total {
        Spacer(minLength: 2)
        Text("\(manager.working)")
          .contentTransition(.numericText(value: Double(manager.working)))
          .font(.caption2)
          .monospacedDigit()
          .foregroundStyle(.secondary)
      }
    }
  }
}

struct SmallAgentLines: View {
  let agents: [AgentsActivityAttributes.Agent]
  let more: Int
  var side = SmallActivity.markSide

  var body: some View {
    ForEach(agents) { agent in
      HStack(spacing: 5) {
        AgentTileMark(harness: agent.harness, size: side)
        Text(agent.title).font(.caption).lineLimit(1)
        if agent.id == agents.last?.id && more > 0 {
          Spacer(minLength: 2)
          Text("+\(more)").font(.caption2).monospacedDigit().foregroundStyle(.secondary)
        }
      }
    }
  }
}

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

struct ManagedList: View {
  static let most = 4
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

struct ManagerRow: View {
  static let faceSide: CGFloat = 20
  static let gap: CGFloat = 8

  let manager: AgentsActivityAttributes.Manager
  var counted = true

  var body: some View {
    HStack(spacing: Self.gap) {
      ManagerFaceMark(face: manager.face, size: Self.faceSide).accessibilityHidden(true)
      Text(manager.name).font(.subheadline.weight(.medium)).lineLimit(1)
      Spacer(minLength: 4)
      if counted {
        Text(manager.workingText)
          .contentTransition(.numericText(value: Double(manager.working)))
          .font(.caption)
          .monospacedDigit()
          .foregroundStyle(.secondary)
          .lineLimit(1)
      }
    }
  }
}

struct ManagerFaceMark: View {
  static let emojiScale: CGFloat = 0.62
  static let glyphScale: CGFloat = 0.8

  @Environment(\.colorScheme) private var scheme
  let face: AgentsActivityAttributes.Face
  let size: CGFloat

  var body: some View {
    if let glyph = face.glyph.flatMap(Self.held(glyph:)) {
      Image(glyph)
        .font(.system(size: size * Self.glyphScale))
        .foregroundStyle(Color(Self.held(color: "ManagerFaces/ink-\(face.color)") ?? Self.defaultInk))
        .frame(width: size, height: size)
    } else if let emoji = face.emoji {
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

  private static let defaultCharacter = "ManagerFaces/ghost-rest-yellow"
  private static let defaultFill = "ManagerFaces/fill-yellow"
  private static let defaultInk = "Text"

  private static func held(color name: String) -> String? { UIColor(named: name) == nil ? nil : name }
  private static func held(image name: String) -> String? { UIImage(named: name) == nil ? nil : name }

  private static func held(glyph name: String) -> String? {
    held(image: name.split(separator: "-").map { $0.prefix(1).uppercased() + $0.dropFirst() }.joined())
  }
}

struct AgentRow: View {
  let agent: AgentsActivityAttributes.Agent
  var more = 0

  var body: some View {
    HStack(spacing: ManagerRow.gap) {
      AgentTileMark(harness: agent.harness, size: ManagerRow.faceSide)
      HStack(spacing: 4) {
        Text(agent.title).font(.subheadline.weight(.medium)).lineLimit(1)
        Spacer(minLength: 4)
        Group {
          if more > 0 {
            Text("+\(more)").monospacedDigit()
          } else {
            ElapsedTime(start: agent.turnStart, fields: ElapsedTime.Fields.row, alignment: .trailing)
              .contentTransition(.numericText(countsDown: false))
          }
        }
        .font(.caption)
        .foregroundStyle(.secondary)
      }
    }
  }
}

struct AgentTileMark: View {
  static let rounding: CGFloat = 0.28
  static let markScale: CGFloat = 0.72
  static let glyphScale: CGFloat = 0.5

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
        Image("Orbit")
          .font(.system(size: size * Self.glyphScale))
          .foregroundStyle(Color("Text"))
      }
    }
    .frame(width: size, height: size)
    .accessibilityHidden(true)
  }
}

struct ElapsedTime: View {
  enum Fields {
    static let compact = 2
    static let row = 3
  }

  @Environment(\.isLuminanceReduced) private var dimmed
  let start: Date
  let fields: Int
  let alignment: HorizontalAlignment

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

enum LiveMetric {
  static let mark: CGFloat = 24
  static let headerMark: CGFloat = 17
  static let headerGap: CGFloat = 12
  static let countScale: CGFloat = 0.75
  static let gap: CGFloat = 10
  static let rowSpacing: CGFloat = 9
  static let trailingRoom: CGFloat = 8
  static let lockHorizontal: CGFloat = 18
  static let lockVertical: CGFloat = 16
  static let islandSide: CGFloat = 10
  static let islandTop: CGFloat = 6
  static let compactMark: CGFloat = 18
  static let rows = 3
}

struct LiveHeader: View {
  let state: AgentsActivityAttributes.ContentState

  var body: some View {
    HStack(spacing: LiveMetric.gap) {
      Image("ProductMark")
        .resizable()
        .scaledToFit()
        .frame(width: LiveMetric.headerMark, height: LiveMetric.headerMark)
        .frame(width: LiveMetric.mark)
        .accessibilityHidden(true)
      Text(state.countText)
        .contentTransition(.numericText(value: Double(state.running)))
        .minimumScaleFactor(LiveMetric.countScale)
    }
    .font(.headline)
    .monospacedDigit()
    .foregroundStyle(Color("Text"))
    .lineLimit(1)
  }
}

struct IslandCount: View {
  let state: AgentsActivityAttributes.ContentState

  var body: some View {
    Group {
      if state.running > 0 {
        Text("\(state.running)")
          .font(.body.weight(.semibold))
          .monospacedDigit()
          .contentTransition(.numericText(value: Double(state.running)))
      } else {
        Image("TaskStatusDone")
      }
    }
    .foregroundStyle(Color("Text"))
    .accessibilityLabel(state.countText)
  }
}

struct LiveRows: View {
  let state: AgentsActivityAttributes.ContentState

  private var room: Int { state.waiting > 0 ? LiveMetric.rows - 1 : LiveMetric.rows }

  var body: some View {
    VStack(spacing: LiveMetric.rowSpacing) {
      if let managers = state.managers {
        ForEach(managers.prefix(room)) { manager in
          LiveRow(trailing: .words(manager.workingText), title: manager.name) {
            ManagerFaceMark(face: manager.face, size: LiveMetric.mark)
          }
        }
        ForEach((state.unmanaged ?? []).prefix(max(0, room - managers.count))) { agent in
          LiveAgentRow(agent: agent)
        }
      } else {
        ForEach(state.agents.prefix(room)) { agent in
          LiveAgentRow(agent: agent)
        }
      }
      if state.waiting > 0 {
        LiveRow(trailing: .words("\(state.waiting)"), title: "Needs you") {
          NeedsYouTile()
        }
        .transition(.opacity)
      }
    }
    .transition(.opacity.combined(with: .move(edge: .bottom)))
  }
}

struct NeedsYouTile: View {
  var body: some View {
    ZStack {
      RoundedRectangle(cornerRadius: LiveMetric.mark * AgentTileMark.rounding).fill(Color("Well"))
      Image("Inbox")
        .font(.system(size: LiveMetric.mark * AgentTileMark.glyphScale))
        .foregroundStyle(Color("Text"))
    }
    .frame(width: LiveMetric.mark, height: LiveMetric.mark)
    .accessibilityHidden(true)
  }
}

struct LiveAgentRow: View {
  let agent: AgentsActivityAttributes.Agent

  var body: some View {
    LiveRow(trailing: .since(agent.turnStart), title: agent.title) {
      AgentTileMark(harness: agent.harness, size: LiveMetric.mark)
    }
  }
}

enum LiveTrailing {
  case words(String)
  case since(Date)
}

struct LiveRow<Mark: View>: View {
  let trailing: LiveTrailing
  let title: String
  @ViewBuilder let mark: () -> Mark

  var body: some View {
    HStack(spacing: LiveMetric.gap) {
      mark()
      Text(title)
        .font(.subheadline.weight(.medium))
        .foregroundStyle(Color("Text"))
        .lineLimit(1)
      Spacer(minLength: LiveMetric.trailingRoom)
      Group {
        switch trailing {
        case .words(let words):
          Text(words)
        case .since(let start):
          ElapsedTime(start: start, fields: ElapsedTime.Fields.row, alignment: .trailing)
        }
      }
      .font(.footnote)
      .monospacedDigit()
      .foregroundStyle(Color("TextMuted"))
      .lineLimit(1)
    }
    .frame(minHeight: LiveMetric.mark)
  }
}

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

extension AgentsActivityAttributes.Manager {
  var workingText: String { "\(working) working" }
}

extension AgentsActivityAttributes.ContentState {
  var countText: String { running > 0 ? "\(running) working" : "Done" }

  var waitingText: String { "\(waiting) \(waiting == 1 ? "needs" : "need") you" }

  var tone: Color { Color(running > 0 ? "Working" : "Complete") }

  static func route(agent id: String) -> URL {
    var components = URLComponents()
    components.scheme = "vespin"
    components.host = "tasks"
    components.path = "/agent/\(id)"
    return components.url!
  }
}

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
  fileprivate static let oneManaged = Self(
    running: 1, waiting: 0, agents: Array(working.agents.prefix(1)),
    managers: [
      .init(
        id: "m5", name: "iOS engineer", face: .init(character: "ghost", color: "teal", glyph: "smartphone"),
        working: 1, agents: Array(working.agents.prefix(1)), unlisted: 0),
    ],
    unmanaged: [])
  fileprivate static let oneManagerBusy = Self(
    running: 4, waiting: 0, agents: working.agents,
    managers: [
      .init(
        id: "m1", name: "Release manager", face: .init(character: "planet", color: "blue"), working: 4,
        agents: Array(working.agents.prefix(2)), unlisted: 2),
    ],
    unmanaged: [])
  fileprivate static let managed = Self(
    running: 5, waiting: 1, agents: working.agents,
    managers: [
      .init(
        id: "m1", name: "Release manager", face: .init(character: "planet", color: "blue"), working: 2,
        agents: Array(working.agents.prefix(2)), unlisted: 0),
      .init(id: "m3", name: "Triage manager", face: .init(character: "ghost", color: "purple", emoji: "🧭"), working: 1),
      .init(id: "m5", name: "iOS engineer", face: .init(character: "ghost", color: "teal", glyph: "smartphone"), working: 1),
    ],
    unmanaged: [working.agents[2]])
  fileprivate static let managersOnly = Self(
    running: 5, waiting: 0, agents: working.agents,
    managers: [
      .init(
        id: "m1", name: "Release manager", face: .init(character: "planet", color: "blue"), working: 2,
        agents: Array(working.agents.prefix(2)), unlisted: 0),
      .init(id: "m2", name: "Docs manager", face: .init(character: "mug", color: "green"), working: 1),
      .init(id: "m3", name: "Triage manager", face: .init(character: "ghost", color: "purple", emoji: "🧭"), working: 1),
      .init(id: "m4", name: "Alerts manager", face: .init(character: "planet", color: "orange", glyph: "siren"), working: 1),
    ],
    unmanaged: [])
  fileprivate static let waitingOnYou = Self(running: 2, waiting: 1, agents: Array(working.agents.prefix(2)))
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
  AgentsActivityAttributes.ContentState.oneManaged
  AgentsActivityAttributes.ContentState.oneManagerBusy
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
