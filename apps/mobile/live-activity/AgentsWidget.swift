import SwiftUI
import WidgetKit

struct AgentsWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: AgentsWidgetSnapshot.kind, provider: AgentsTimeline()) { entry in
      AgentsWidgetView(state: entry.state)
    }
    .configurationDisplayName("Agents")
    .description("Your agents at work in Vespin.")
    .supportedFamilies([.systemSmall, .systemMedium])
  }
}

struct AgentsEntry: TimelineEntry {
  let date: Date
  let state: AgentsActivityAttributes.ContentState?

  var relevance: TimelineEntryRelevance? {
    guard let running = state?.running, running > 0 else { return nil }
    return TimelineEntryRelevance(score: Float(running))
  }
}

struct AgentsTimeline: TimelineProvider {
  func placeholder(in context: Context) -> AgentsEntry {
    AgentsEntry(date: .now, state: .widgetSample)
  }

  func getSnapshot(in context: Context, completion: @escaping (AgentsEntry) -> Void) {
    let kept = AgentsWidgetSnapshot.read()
    completion(AgentsEntry(date: .now, state: context.isPreview ? kept ?? .widgetSample : kept))
  }

  func getTimeline(in context: Context, completion: @escaping (Timeline<AgentsEntry>) -> Void) {
    let entry = AgentsEntry(date: .now, state: AgentsWidgetSnapshot.read())
    completion(Timeline(entries: [entry], policy: .never))
  }
}

struct AgentsWidgetView: View {
  @Environment(\.widgetFamily) private var family
  let state: AgentsActivityAttributes.ContentState?

  private var shown: AgentsActivityAttributes.ContentState { state ?? .nothingRunning }

  var body: some View {
    content
      .ink()
      .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
      .widgetURL(AgentsWidgetRoute.agents)
      .containerBackground(for: .widget) { Color("Ground") }
  }

  @ViewBuilder private var content: some View {
    switch family {
    case .systemMedium: MediumAgents(state: shown)
    default: SmallAgents(state: shown)
    }
  }
}

struct SmallAgents: View {
  static let markSide: CGFloat = 16
  static let spacing: CGFloat = 5
  static let managedRoom = 3
  static let waitingRoom = 2

  let state: AgentsActivityAttributes.ContentState

  private var room: Int { state.waiting > 0 ? Self.waitingRoom : Self.managedRoom }

  var body: some View {
    VStack(alignment: .leading, spacing: Self.spacing) {
      if state.running > 0 {
        CountLabel(state: state)
        if let manager = state.managers?.first {
          SmallManagerLine(manager: manager, total: state.running, side: Self.markSide)
          let agents = Array((manager.agents ?? []).prefix(room))
          SmallAgentLines(
            agents: agents, more: manager.unlisted ?? max(0, manager.working - agents.count),
            side: Self.markSide)
        } else {
          let agents = Array(state.agents.prefix(room))
          SmallAgentLines(
            agents: agents, more: max(0, state.running - agents.count), side: Self.markSide)
        }
      } else {
        NothingRunningLine()
      }
      Spacer(minLength: 0)
      WaitingLabel(state: state)
    }
  }
}

struct MediumAgents: View {
  static let headerGap: CGFloat = 6

  let state: AgentsActivityAttributes.ContentState

  var body: some View {
    VStack(alignment: .leading, spacing: Self.headerGap) {
      HStack {
        if state.running > 0 {
          CountLabel(state: state)
        }
        Spacer()
        Link(destination: InboxRoute.inbox) { WaitingLabel(state: state) }
      }
      if state.running > 0 {
        NestedRows(state: state)
      } else {
        Spacer(minLength: 0)
        NothingRunningLine().frame(maxWidth: .infinity)
        Spacer(minLength: 0)
      }
    }
  }
}

struct NestedRows: View {
  static let spacing: CGFloat = 5

  struct Shown: Identifiable {
    let manager: AgentsActivityAttributes.Manager
    let agents: [AgentsActivityAttributes.Agent]
    let hidden: Int

    var id: String { manager.id }
  }

  let state: AgentsActivityAttributes.ContentState

  private var plan: (managers: [Shown], loose: [AgentsActivityAttributes.Agent]) {
    let managers = Array((state.managers ?? []).prefix(ManagedList.most))
    let loose = state.managers == nil ? state.agents : state.unmanaged ?? []
    var left = ManagedList.most - managers.count
    let looseShown = Array(loose.prefix(max(0, left)))
    left -= looseShown.count
    let shown = managers.map { manager -> Shown in
      let agents = Array((manager.agents ?? []).prefix(max(0, left)))
      left -= agents.count
      let hidden = (manager.agents?.count ?? 0) + (manager.unlisted ?? 0) - agents.count
      return Shown(manager: manager, agents: agents, hidden: hidden)
    }
    return (shown, looseShown)
  }

  var body: some View {
    let laid = plan
    VStack(spacing: Self.spacing) {
      ForEach(laid.managers) { shown in
        Link(destination: AgentsActivityAttributes.ContentState.route(agent: shown.manager.id)) {
          ManagerRow(
            manager: shown.manager,
            counted: shown.agents.isEmpty || shown.hidden > 0 || shown.manager.working != state.running)
        }
        ForEach(shown.agents) { agent in
          Link(destination: AgentsActivityAttributes.ContentState.route(agent: agent.id)) {
            AgentRow(agent: agent, more: agent.id == shown.agents.last?.id ? shown.hidden : 0)
              .padding(.leading, ManagerRow.faceSide + ManagerRow.gap)
          }
        }
      }
      ForEach(laid.loose) { agent in
        Link(destination: AgentsActivityAttributes.ContentState.route(agent: agent.id)) {
          AgentRow(agent: agent)
        }
      }
    }
  }
}

struct NothingRunningLine: View {
  var body: some View {
    Text("No agents working")
      .font(.subheadline)
      .ink(muted: true)
      .lineLimit(1)
  }
}

enum AgentsWidgetRoute {
  static let agents = URL(string: "vespin://agents")!
}

extension AgentsActivityAttributes.ContentState {
  static let nothingRunning = Self(running: 0, waiting: 0, agents: [])

  fileprivate static let widgetSample: Self = {
    let agents: [AgentsActivityAttributes.Agent] = [
      .init(
        id: "w1", title: "Fix the token refresh",
        startedAt: Date.now.addingTimeInterval(-94).timeIntervalSince1970 * 1000, harness: "anthropic"),
      .init(
        id: "w2", title: "Draw the agents widget",
        startedAt: Date.now.addingTimeInterval(-612).timeIntervalSince1970 * 1000, harness: "openai"),
    ]
    return Self(
      running: 2, waiting: 0, agents: agents,
      managers: [
        .init(
          id: "wm", name: "iOS engineer", face: .init(character: "ghost", color: "teal", glyph: "smartphone"),
          working: 2, agents: agents, unlisted: 0),
      ],
      unmanaged: [])
  }()

  fileprivate static let widgetBusy: Self = {
    let agents: [AgentsActivityAttributes.Agent] = [
      .init(
        id: "b1", title: "Cut the 4.2 release",
        startedAt: Date.now.addingTimeInterval(-1260).timeIntervalSince1970 * 1000, harness: "anthropic"),
      .init(
        id: "b2", title: "Watch the release",
        startedAt: Date.now.addingTimeInterval(-410).timeIntervalSince1970 * 1000, harness: "cursor"),
      .init(
        id: "b3", title: "Resend expired invites",
        startedAt: Date.now.addingTimeInterval(-8).timeIntervalSince1970 * 1000, harness: "anthropic"),
    ]
    return Self(
      running: 7, waiting: 2, agents: agents,
      managers: [
        .init(
          id: "bm1", name: "Release manager", face: .init(character: "planet", color: "blue"), working: 3,
          agents: Array(agents.prefix(2)), unlisted: 1),
        .init(id: "bm2", name: "Triage manager", face: .init(character: "ghost", color: "purple", emoji: "🧭"), working: 1),
        .init(id: "bm3", name: "iOS engineer", face: .init(character: "ghost", color: "teal", glyph: "smartphone"), working: 2),
      ],
      unmanaged: [agents[2]])
  }()
}

#Preview("Small", as: .systemSmall) {
  AgentsWidget()
} timeline: {
  AgentsEntry(date: .now, state: .widgetSample)
  AgentsEntry(date: .now, state: .widgetBusy)
  AgentsEntry(date: .now, state: .nothingRunning)
}

#Preview("Medium", as: .systemMedium) {
  AgentsWidget()
} timeline: {
  AgentsEntry(date: .now, state: .widgetSample)
  AgentsEntry(date: .now, state: .widgetBusy)
  AgentsEntry(date: .now, state: .nothingRunning)
}
