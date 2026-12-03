import ActivityKit
import AppIntents
import SwiftUI
import WidgetKit

struct CallLiveActivity: Widget {
  var body: some WidgetConfiguration {
    ActivityConfiguration(for: CallActivityAttributes.self) { context in
      CallContentView(agentId: context.attributes.agentId, state: context.state)
        .padding(14)
        .widgetURL(context.attributes.opens)
    } dynamicIsland: { context in
      let state = context.state
      return DynamicIsland {
        DynamicIslandExpandedRegion(.leading) {
          CallTitle(state: state).padding(.leading, 4)
        }
        DynamicIslandExpandedRegion(.trailing) {
          CallElapsed(state: state).padding(.trailing, 4)
        }
        DynamicIslandExpandedRegion(.bottom) {
          CallPresses(agentId: context.attributes.agentId, state: state)
        }
      } compactLeading: {
        Image("AudioLines").foregroundStyle(Color("Working"))
      } compactTrailing: {
        CallElapsed(state: state)
      } minimal: {
        Image("AudioLines").foregroundStyle(Color("Working"))
      }
      .widgetURL(context.attributes.opens)
      .keylineTint(Color("Working"))
    }
  }
}

struct CallContentView: View {
  let agentId: String
  let state: CallActivityAttributes.ContentState

  var body: some View {
    HStack(spacing: 12) {
      CallTitle(state: state)
      Spacer(minLength: 8)
      CallPresses(agentId: agentId, state: state)
    }
  }
}

struct CallTitle: View {
  let state: CallActivityAttributes.ContentState

  var body: some View {
    VStack(alignment: .leading, spacing: 2) {
      Label {
        Text(state.agentName).font(.subheadline.weight(.semibold)).lineLimit(1)
      } icon: {
        Image("AudioLines").foregroundStyle(Color("Working"))
      }
      Text(state.line)
        .font(.caption)
        .foregroundStyle(.secondary)
        .lineLimit(1)
    }
  }
}

struct CallElapsed: View {
  let state: CallActivityAttributes.ContentState

  var body: some View {
    if let start = state.start {
      Text(start, style: .timer)
        .monospacedDigit()
        .multilineTextAlignment(.trailing)
        .frame(maxWidth: 56, alignment: .trailing)
        .foregroundStyle(Color("Working"))
    } else {
      Text("…").foregroundStyle(Color("Working"))
    }
  }
}

struct CallPresses: View {
  let agentId: String
  let state: CallActivityAttributes.ContentState

  var body: some View {
    HStack(spacing: 10) {
      CallPressButton(
        intent: CallPressIntent(
          state.speakerMuted ? .unmuteSpeaker : .muteSpeaker, agentId: agentId),
        symbol: state.speakerMuted ? "VolumeOff" : "Volume2",
        label: state.speakerMuted ? "Unmute speaker" : "Mute speaker",
        lit: state.speakerMuted)
      CallPressButton(
        intent: CallPressIntent(
          state.microphoneMuted ? .unmuteMicrophone : .muteMicrophone, agentId: agentId),
        symbol: state.microphoneMuted ? "MicOff" : "Mic",
        label: state.microphoneMuted ? "Unmute microphone" : "Mute microphone",
        lit: state.microphoneMuted)
      Button(intent: CallPressIntent(.end, agentId: agentId)) {
        Image("PhoneOff")
          .foregroundStyle(.white)
          .frame(width: 36, height: 36)
          .background(Color("Danger"), in: Circle())
      }
      .buttonStyle(.plain)
      .accessibilityLabel("End call")
    }
  }
}

struct CallPressButton: View {
  let intent: CallPressIntent
  let symbol: String
  let label: String
  let lit: Bool

  var body: some View {
    Button(intent: intent) {
      Image(symbol)
        .frame(width: 36, height: 36)
        .background(
          lit ? HierarchicalShapeStyle.tertiary : HierarchicalShapeStyle.quaternary, in: Circle())
    }
    .buttonStyle(.plain)
    .accessibilityLabel(label)
  }
}

extension CallActivityAttributes {
  var opens: URL { AgentsActivityAttributes.ContentState.route(agent: agentId) }
}

extension CallActivityAttributes {
  fileprivate static let preview = Self(agentId: "a1")
}

extension CallActivityAttributes.ContentState {
  fileprivate static let connecting = Self(
    agentName: "Fix the token refresh", stage: "connecting", startedAt: nil, line: "Connecting…",
    microphoneMuted: false, speakerMuted: false)
  fileprivate static let working = Self(
    agentName: "Fix the token refresh", stage: "live", startedAt: Date.now.addingTimeInterval(-94).timeIntervalSince1970 * 1000,
    line: "Working · pnpm test", microphoneMuted: false, speakerMuted: false)
  fileprivate static let muted = Self(
    agentName: "Fix the token refresh", stage: "live", startedAt: Date.now.addingTimeInterval(-312).timeIntervalSince1970 * 1000,
    line: "On call", microphoneMuted: true, speakerMuted: false)
}

#Preview("Call · Lock Screen", as: .content, using: CallActivityAttributes.preview) {
  CallLiveActivity()
} contentStates: {
  CallActivityAttributes.ContentState.working
  CallActivityAttributes.ContentState.muted
  CallActivityAttributes.ContentState.connecting
}

#Preview("Call · Compact", as: .dynamicIsland(.compact), using: CallActivityAttributes.preview) {
  CallLiveActivity()
} contentStates: {
  CallActivityAttributes.ContentState.working
}

#Preview("Call · Minimal", as: .dynamicIsland(.minimal), using: CallActivityAttributes.preview) {
  CallLiveActivity()
} contentStates: {
  CallActivityAttributes.ContentState.working
}

#Preview("Call · Expanded", as: .dynamicIsland(.expanded), using: CallActivityAttributes.preview) {
  CallLiveActivity()
} contentStates: {
  CallActivityAttributes.ContentState.working
  CallActivityAttributes.ContentState.muted
}
