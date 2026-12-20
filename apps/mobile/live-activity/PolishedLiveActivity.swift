import ActivityKit
import SwiftUI
import WidgetKit

typealias PolishedState = AgentsActivityAttributes.ContentState

extension AgentsActivityAttributes.ContentState {
  var polished: Bool { look == "polished" }

  var polishedKeyline: Color { Color("TextMuted") }

  var polishedRoom: Int { waiting > 0 ? PolishedRows.most - 1 : PolishedRows.most }

  var polishedAgentRoom: Int { waiting > 0 ? PolishedRows.mostAgents - 1 : PolishedRows.mostAgents }

  var polishedMore: Int {
    if let managers {
      let shownManagers = Array(managers.prefix(polishedRoom))
      let room = max(0, polishedRoom - shownManagers.count)
      let shownLoose = min(room, (unmanaged ?? []).count)
      let covered = shownManagers.reduce(0) { $0 + $1.working } + shownLoose
      return max(0, running - covered)
    }
    return max(0, running - min(polishedAgentRoom, agents.count))
  }
}

enum PolishedMetric {
  static let mark: CGFloat = 24
  static let gap: CGFloat = 10
  static let rowSpacing: CGFloat = 9
  static let headerGap: CGFloat = 12
  static let lockHorizontal: CGFloat = 18
  static let lockVertical: CGFloat = 16
  static let islandSide: CGFloat = 10
  static let compactMark: CGFloat = 18
}

enum PolishedIsland {
  static func island(_ state: PolishedState) -> DynamicIsland {
    DynamicIsland {
      DynamicIslandExpandedRegion(.leading) {
        PolishedCount(state: state)
          .padding(.leading, PolishedMetric.islandSide)
      }
      DynamicIslandExpandedRegion(.bottom) {
        if state.running > 0 || state.waiting > 0 {
          PolishedRows(state: state)
            .padding(.horizontal, PolishedMetric.islandSide)
            .padding(.top, 6)
        }
      }
    } compactLeading: {
      Image("ProductMark")
        .resizable()
        .scaledToFit()
        .frame(width: PolishedMetric.compactMark, height: PolishedMetric.compactMark)
        .foregroundStyle(Color("Text"))
        .accessibilityHidden(true)
    } compactTrailing: {
      PolishedCompactCount(state: state)
    } minimal: {
      PolishedCompactCount(state: state)
    }
    .keylineTint(state.polishedKeyline)
  }
}

struct PolishedCompactCount: View {
  let state: PolishedState

  var body: some View {
    Group {
      if state.running > 0 {
        Text("\(state.running)")
          .font(.body.weight(.semibold))
          .monospacedDigit()
          .contentTransition(.numericText(value: Double(state.running)))
          .foregroundStyle(Color("Text"))
      } else {
        Image("TaskStatusDone").foregroundStyle(Color("Text"))
      }
    }
    .accessibilityLabel(state.countText)
  }
}

struct PolishedCount: View {
  let state: PolishedState

  var body: some View {
    HStack(spacing: 7) {
      Image("ProductMark")
        .resizable()
        .scaledToFit()
        .frame(width: 17, height: 17)
        .foregroundStyle(Color("Text"))
        .accessibilityHidden(true)
      if state.running > 0 {
        Text(state.countText)
          .contentTransition(.numericText(value: Double(state.running)))
      } else {
        Text("Done")
      }
    }
    .font(.headline)
    .monospacedDigit()
    .foregroundStyle(Color("Text"))
    .lineLimit(1)
  }
}

struct PolishedInboxMark: View {
  var body: some View {
    ZStack {
      RoundedRectangle(cornerRadius: PolishedMetric.mark * AgentTileMark.rounding).fill(Color("Well"))
      Image("Inbox")
        .font(.system(size: PolishedMetric.mark * AgentTileMark.glyphScale))
        .foregroundStyle(Color("Text"))
    }
    .frame(width: PolishedMetric.mark, height: PolishedMetric.mark)
    .accessibilityHidden(true)
  }
}

struct PolishedRows: View {
  static let most = 4
  static let mostAgents = 3

  let state: PolishedState

  var body: some View {
    VStack(spacing: PolishedMetric.rowSpacing) {
      if let managers = state.managers {
        ForEach(managers.prefix(state.polishedRoom)) { manager in
          PolishedRow(trailing: .words(manager.workingText)) {
            ManagerFaceMark(face: manager.face, size: PolishedMetric.mark)
          } title: {
            manager.name
          }
        }
        ForEach((state.unmanaged ?? []).prefix(max(0, state.polishedRoom - managers.count))) { agent in
          PolishedAgentRow(agent: agent)
        }
      } else {
        ForEach(state.agents.prefix(state.polishedAgentRoom)) { agent in
          PolishedAgentRow(agent: agent)
        }
      }
      if state.polishedMore > 0 {
        Text("\(state.polishedMore) more working")
          .font(.footnote)
          .monospacedDigit()
          .foregroundStyle(Color("TextMuted"))
          .frame(maxWidth: .infinity, alignment: .leading)
          .padding(.leading, PolishedMetric.mark + PolishedMetric.gap)
      }
      if state.waiting > 0 {
        PolishedRow(trailing: .words("\(state.waiting)")) {
          PolishedInboxMark()
        } title: {
          "Needs you"
        }
        .transition(.opacity)
      }
    }
    .transition(.opacity.combined(with: .move(edge: .bottom)))
  }
}

struct PolishedAgentRow: View {
  let agent: AgentsActivityAttributes.Agent

  var body: some View {
    PolishedRow(trailing: .since(agent.turnStart)) {
      AgentTileMark(harness: agent.harness, size: PolishedMetric.mark)
    } title: {
      agent.title
    }
  }
}

enum PolishedTrailing {
  case words(String)
  case since(Date)
}

struct PolishedRow<Mark: View>: View {
  let trailing: PolishedTrailing
  @ViewBuilder let mark: () -> Mark
  let title: () -> String

  var body: some View {
    HStack(spacing: PolishedMetric.gap) {
      mark()
      Text(title())
        .font(.subheadline.weight(.medium))
        .foregroundStyle(Color("Text"))
        .lineLimit(1)
      Spacer(minLength: 8)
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
    .frame(minHeight: PolishedMetric.mark)
  }
}

struct PolishedLockScreen: View {
  let state: PolishedState

  var body: some View {
    VStack(alignment: .leading, spacing: PolishedMetric.headerGap) {
      PolishedCount(state: state)
      if state.running > 0 || state.waiting > 0 {
        PolishedRows(state: state)
      }
    }
    .padding(.horizontal, PolishedMetric.lockHorizontal)
    .padding(.vertical, PolishedMetric.lockVertical)
    .activityBackgroundTint(Color("Ground"))
    .activitySystemActionForegroundColor(Color("Text"))
  }
}

struct LookedLockScreen: View {
  let state: PolishedState

  var body: some View {
    if state.polished {
      PolishedLockScreen(state: state)
    } else {
      ActivityContentView(state: state)
    }
  }
}
