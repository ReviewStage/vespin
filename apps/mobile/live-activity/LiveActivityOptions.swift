import ActivityKit
import SwiftUI
import WidgetKit

typealias OptionState = AgentsActivityAttributes.ContentState

enum LiveActivityOption {
  static let a = "a"
  static let b = "b"
  static let c = "c"

  static func island(_ state: OptionState) -> DynamicIsland? {
    switch state.option ?? "" {
    case Self.a: return OptionA.island(state)
    case Self.b: return OptionB.island(state)
    case Self.c: return OptionC.island(state)
    default: return nil
    }
  }
}

struct OptionLockScreen: View {
  let state: OptionState

  var body: some View {
    switch state.option ?? "" {
    case LiveActivityOption.a: OptionALock(state: state)
    case LiveActivityOption.b: OptionBLock(state: state)
    case LiveActivityOption.c: OptionCLock(state: state)
    default: ActivityContentView(state: state)
    }
  }
}

enum OptionTone {
  static var attention: Color { Color("Attention") }
  static var danger: Color { Color("Danger") }
  static var complete: Color { Color("Complete") }
  static var working: Color { Color("Working") }
}

struct AskerMark: View {
  let face: AgentsActivityAttributes.Face?
  let harness: String?
  let size: CGFloat

  var body: some View {
    if let face {
      ManagerFaceMark(face: face, size: size).accessibilityHidden(true)
    } else {
      AgentTileMark(harness: harness, size: size)
    }
  }
}

enum OptionA {
  static func island(_ state: OptionState) -> DynamicIsland {
    DynamicIsland {
      DynamicIslandExpandedRegion(.leading) {
        NeedsYouHeadline(state: state).padding(.leading, ExpandedInset.side)
      }
      DynamicIslandExpandedRegion(.trailing) {
        WorkingCountLine(state: state).padding(.trailing, ExpandedInset.side)
      }
      DynamicIslandExpandedRegion(.bottom) {
        Group {
          if let ask = state.ask {
            VStack(alignment: .leading, spacing: 6) {
              AskBlock(ask: ask)
              MoreAsksLine(state: state)
            }
          } else if state.running > 0 {
            RunningRows(state: state)
          } else {
            HeaderRow(state: state)
          }
        }
        .padding(.horizontal, ExpandedInset.side)
      }
    } compactLeading: {
      if state.ask != nil {
        Image("Inbox").foregroundStyle(OptionTone.attention)
      } else {
        RunningCount(state: state)
      }
    } compactTrailing: {
      if let ask = state.ask {
        AskerMark(face: ask.face, harness: ask.harness, size: 20)
      } else {
        CompactTrailing(state: state)
      }
    } minimal: {
      if state.ask != nil {
        Image("Inbox").foregroundStyle(OptionTone.attention)
      } else {
        MinimalCount(state: state)
      }
    }
    .keylineTint(state.keyline)
  }
}

struct NeedsYouHeadline: View {
  let state: OptionState

  var body: some View {
    if state.ask != nil {
      Label {
        Text("Needs you")
      } icon: {
        Image("Inbox")
      }
      .font(.subheadline.weight(.semibold))
      .foregroundStyle(OptionTone.attention)
      .lineLimit(1)
    } else {
      CountLabel(state: state)
    }
  }
}

struct WorkingCountLine: View {
  let state: OptionState

  var body: some View {
    if state.ask != nil {
      if state.running > 0 {
        Text("\(state.running) working")
          .contentTransition(.numericText(value: Double(state.running)))
          .font(.caption.weight(.medium))
          .monospacedDigit()
          .foregroundStyle(.secondary)
          .lineLimit(1)
      }
    } else {
      WaitingLabel(state: state)
    }
  }
}

struct AskBlock: View {
  let ask: AgentsActivityAttributes.Ask
  var showsTitle = true

  var body: some View {
    HStack(alignment: showsTitle ? .top : .center, spacing: ManagerRow.gap) {
      AskerMark(face: ask.face, harness: ask.harness, size: ManagerRow.faceSide)
      if showsTitle {
        VStack(alignment: .leading, spacing: 2) {
          Text(ask.title)
            .font(.subheadline.weight(.semibold))
            .lineLimit(2)
            .privacySensitive()
          HStack(spacing: 4) {
            Text(ask.agent).lineLimit(1)
            Spacer(minLength: 4)
            Text(ask.askedDate, style: .time)
          }
          .font(.caption)
          .foregroundStyle(.secondary)
        }
      } else {
        Text(ask.agent).font(.subheadline.weight(.semibold)).lineLimit(1)
        Spacer(minLength: 4)
        Text(ask.askedDate, style: .time).font(.caption).foregroundStyle(.secondary)
      }
    }
    .frame(maxWidth: .infinity, alignment: .leading)
  }
}

struct MoreAsksLine: View {
  let state: OptionState

  var body: some View {
    let more = state.waiting - 1
    if more > 0 {
      Text("\(more) more \(more == 1 ? "needs" : "need") you")
        .font(.caption)
        .foregroundStyle(.secondary)
        .padding(.leading, ManagerRow.faceSide + ManagerRow.gap)
    }
  }
}

struct OptionALock: View {
  let state: OptionState

  var body: some View {
    if let ask = state.ask {
      VStack(alignment: .leading, spacing: 10) {
        HStack {
          NeedsYouHeadline(state: state)
          Spacer()
          WorkingCountLine(state: state)
        }
        AskBlock(ask: ask, showsTitle: false)
        MoreAsksLine(state: state)
      }
      .padding(16)
    } else {
      ActivityContentView(state: state)
    }
  }
}

enum OptionB {
  static func island(_ state: OptionState) -> DynamicIsland {
    DynamicIsland {
      DynamicIslandExpandedRegion(.center) {
        SinceLine(state: state)
      }
      DynamicIslandExpandedRegion(.bottom) {
        VStack(spacing: 10) {
          TallyRow(state: state)
          OutcomeRows(outcomes: Array((state.outcomes ?? []).prefix(2)))
        }
        .padding(.horizontal, ExpandedInset.side)
      }
    } compactLeading: {
      TallyLead(state: state)
    } compactTrailing: {
      TallyTrail(state: state)
    } minimal: {
      TallyLead(state: state)
    }
    .keylineTint(state.keyline)
  }
}

struct SinceLine: View {
  let state: OptionState

  var body: some View {
    if let since = state.since {
      HStack(spacing: 3) {
        Text("Since")
        Text(Date(timeIntervalSince1970: since / 1000), style: .time)
      }
      .font(.caption)
      .foregroundStyle(.secondary)
      .lineLimit(1)
    }
  }
}

struct TallyRow: View {
  let state: OptionState

  var body: some View {
    HStack(spacing: 0) {
      if state.waiting > 0 {
        TallyCell(count: state.waiting, label: "Needs you", tone: OptionTone.attention)
      }
      TallyCell(count: state.running, label: "Working", tone: .primary)
      TallyCell(count: state.done ?? 0, label: "Done", tone: .primary)
      if (state.failed ?? 0) > 0 {
        TallyCell(count: state.failed ?? 0, label: "Failed", tone: OptionTone.danger)
      }
    }
  }
}

struct TallyCell: View {
  let count: Int
  let label: String
  let tone: Color

  var body: some View {
    VStack(spacing: 1) {
      Text("\(count)")
        .font(.title3.weight(.semibold))
        .monospacedDigit()
        .contentTransition(.numericText(value: Double(count)))
        .foregroundStyle(tone)
      Text(label)
        .font(.caption2)
        .foregroundStyle(.secondary)
        .lineLimit(1)
    }
    .frame(maxWidth: .infinity)
  }
}

struct OutcomeRows: View {
  let outcomes: [AgentsActivityAttributes.Outcome]

  var body: some View {
    VStack(spacing: 6) {
      ForEach(outcomes) { outcome in
        OutcomeRow(outcome: outcome)
      }
    }
  }
}

struct OutcomeRow: View {
  let outcome: AgentsActivityAttributes.Outcome

  var body: some View {
    HStack(spacing: ManagerRow.gap) {
      AgentTileMark(harness: outcome.harness, size: ManagerRow.faceSide)
      Text(outcome.title).font(.subheadline.weight(.medium)).lineLimit(1)
      Spacer(minLength: 4)
      HStack(spacing: 3) {
        if outcome.failed {
          Image("CircleAlert").foregroundStyle(OptionTone.danger)
        } else {
          Image("TaskStatusDone").foregroundStyle(OptionTone.complete)
        }
        Text(outcome.endedDate, style: .time).foregroundStyle(.secondary)
      }
      .font(.caption)
      .lineLimit(1)
    }
  }
}

struct TallyLead: View {
  let state: OptionState

  var body: some View {
    if state.waiting > 0 {
      Image("Inbox").foregroundStyle(OptionTone.attention)
    } else {
      RunningCount(state: state)
    }
  }
}

struct TallyTrail: View {
  let state: OptionState

  var body: some View {
    if let failed = state.failed, failed > 0 {
      HStack(spacing: 2) {
        Image("CircleAlert")
        Text("\(failed)").monospacedDigit()
      }
      .foregroundStyle(OptionTone.danger)
    } else if let done = state.done, done > 0 {
      HStack(spacing: 2) {
        Image("TaskStatusDone")
        Text("\(done)").monospacedDigit()
      }
      .foregroundStyle(OptionTone.complete)
    } else {
      CompactTrailing(state: state)
    }
  }
}

struct OptionBLock: View {
  let state: OptionState

  var body: some View {
    VStack(alignment: .leading, spacing: 8) {
      SinceLine(state: state)
      TallyRow(state: state)
      OutcomeRows(outcomes: Array((state.outcomes ?? []).prefix(2)))
    }
    .padding(16)
  }
}

enum HeadlineKind {
  static let ask = "ask"
  static let failed = "failed"
  static let done = "done"
}

enum OptionC {
  static func island(_ state: OptionState) -> DynamicIsland {
    DynamicIsland {
      DynamicIslandExpandedRegion(.leading) {
        if let headline = state.headline {
          AskerMark(face: headline.face, harness: headline.harness, size: 36)
            .padding(.leading, ExpandedInset.side)
        }
      }
      DynamicIslandExpandedRegion(.trailing) {
        if let headline = state.headline {
          HeadlineWord(headline: headline).padding(.trailing, ExpandedInset.side)
        }
      }
      DynamicIslandExpandedRegion(.bottom) {
        Group {
          if let headline = state.headline {
            HeadlineBody(headline: headline, state: state)
          } else {
            RunningRows(state: state)
          }
        }
        .padding(.horizontal, ExpandedInset.side)
      }
    } compactLeading: {
      if let headline = state.headline {
        AskerMark(face: headline.face, harness: headline.harness, size: 20)
      } else {
        CompactMark(state: state)
      }
    } compactTrailing: {
      if let headline = state.headline {
        HeadlineGlyph(headline: headline, state: state)
      } else {
        CompactTrailing(state: state)
      }
    } minimal: {
      if let headline = state.headline {
        HeadlineGlyph(headline: headline, state: state)
      } else {
        MinimalCount(state: state)
      }
    }
    .keylineTint(state.headline.map(HeadlineWord.tone(of:)) ?? state.keyline)
  }
}

struct HeadlineGlyph: View {
  let headline: AgentsActivityAttributes.Headline
  let state: OptionState

  var body: some View {
    switch headline.kind {
    case HeadlineKind.ask:
      Image("Inbox").foregroundStyle(OptionTone.attention)
    case HeadlineKind.failed:
      Image("CircleAlert").foregroundStyle(OptionTone.danger)
    case HeadlineKind.done:
      Image("TaskStatusDone").foregroundStyle(OptionTone.complete)
    default:
      ElapsedTime(start: headline.date, fields: ElapsedTime.Fields.compact, alignment: .trailing)
        .foregroundStyle(OptionTone.working)
    }
  }
}

struct HeadlineWord: View {
  let headline: AgentsActivityAttributes.Headline

  static func tone(of headline: AgentsActivityAttributes.Headline) -> Color {
    switch headline.kind {
    case HeadlineKind.ask: return OptionTone.attention
    case HeadlineKind.failed: return OptionTone.danger
    case HeadlineKind.done: return OptionTone.complete
    default: return OptionTone.working
    }
  }

  static func word(of headline: AgentsActivityAttributes.Headline) -> String {
    switch headline.kind {
    case HeadlineKind.ask: return "Needs you"
    case HeadlineKind.failed: return "Failed"
    case HeadlineKind.done: return "Done"
    default: return "Working"
    }
  }

  var body: some View {
    VStack(alignment: .trailing, spacing: 1) {
      Text(Self.word(of: headline))
        .font(.subheadline.weight(.semibold))
        .foregroundStyle(Self.tone(of: headline))
      Text(headline.date, style: .time)
        .font(.caption)
        .foregroundStyle(.secondary)
    }
    .lineLimit(1)
  }
}

struct HeadlineBody: View {
  let headline: AgentsActivityAttributes.Headline
  let state: OptionState
  var showsAskText = true

  private var hidesTitle: Bool { !showsAskText && headline.kind == HeadlineKind.ask }

  private var footer: String {
    var parts: [String] = []
    if state.running > 0 { parts.append("\(state.running) working") }
    let more = headline.kind == HeadlineKind.ask ? state.waiting - 1 : state.waiting
    if more > 0 { parts.append("\(more) more \(more == 1 ? "needs" : "need") you") }
    return parts.joined(separator: " · ")
  }

  var body: some View {
    VStack(alignment: .leading, spacing: 2) {
      Text(hidesTitle ? (headline.detail ?? "") : headline.title)
        .font(.subheadline.weight(.semibold))
        .lineLimit(2)
        .privacySensitive()
      if !hidesTitle, let detail = headline.detail {
        Text(detail).font(.caption).foregroundStyle(.secondary).lineLimit(2)
      }
      if !footer.isEmpty {
        Text(footer).font(.caption2).foregroundStyle(.secondary).lineLimit(1).padding(.top, 4)
      }
    }
    .frame(maxWidth: .infinity, alignment: .leading)
  }
}

struct OptionCLock: View {
  let state: OptionState

  var body: some View {
    if let headline = state.headline {
      HStack(alignment: .top, spacing: 12) {
        AskerMark(face: headline.face, harness: headline.harness, size: 36)
        HeadlineBody(headline: headline, state: state, showsAskText: false)
        HeadlineWord(headline: headline)
      }
      .padding(16)
    } else {
      ActivityContentView(state: state)
    }
  }
}
