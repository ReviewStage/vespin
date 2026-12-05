import SwiftUI
import WidgetKit

struct InboxWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: InboxWidgetSnapshot.kind, provider: InboxTimeline()) { entry in
      InboxWidgetView(snapshot: entry.snapshot)
    }
    .configurationDisplayName("Inbox")
    .description("What needs you in Vespin.")
    .supportedFamilies([
      .systemSmall, .systemMedium, .accessoryCircular, .accessoryRectangular, .accessoryInline,
    ])
  }
}

struct InboxEntry: TimelineEntry {
  let date: Date
  let snapshot: InboxWidgetSnapshot?

  var relevance: TimelineEntryRelevance? {
    guard let waiting = snapshot?.waiting, waiting > 0 else { return nil }
    return TimelineEntryRelevance(score: Float(waiting))
  }
}

struct InboxTimeline: TimelineProvider {
  func placeholder(in context: Context) -> InboxEntry {
    InboxEntry(date: .now, snapshot: .sample)
  }

  func getSnapshot(in context: Context, completion: @escaping (InboxEntry) -> Void) {
    let kept = InboxWidgetSnapshot.read()
    completion(InboxEntry(date: .now, snapshot: context.isPreview ? kept ?? .sample : kept))
  }

  func getTimeline(in context: Context, completion: @escaping (Timeline<InboxEntry>) -> Void) {
    let entry = InboxEntry(date: .now, snapshot: InboxWidgetSnapshot.read())
    completion(Timeline(entries: [entry], policy: .never))
  }
}

struct InboxWidgetView: View {
  @Environment(\.widgetFamily) private var family
  let snapshot: InboxWidgetSnapshot?

  var body: some View {
    content
      .widgetURL(InboxRoute.inbox)
      .containerBackground(for: .widget) { background }
  }

  @ViewBuilder private var content: some View {
    switch family {
    case .systemMedium: MediumInbox(snapshot: snapshot)
    case .accessoryCircular: CircularInbox(snapshot: snapshot)
    case .accessoryRectangular: RectangularInbox(snapshot: snapshot)
    case .accessoryInline:
      Label { Text(snapshot?.countText ?? "Vespin") } icon: { Image("Inbox") }
    default: SmallInbox(snapshot: snapshot)
    }
  }

  @ViewBuilder private var background: some View {
    switch family {
    case .systemSmall, .systemMedium: Color("Ground")
    case .accessoryCircular: AccessoryWidgetBackground()
    default: Color.clear
    }
  }
}

struct SmallInbox: View {
  let snapshot: InboxWidgetSnapshot?

  var body: some View {
    VStack(alignment: .leading, spacing: 2) {
      InboxHeading(snapshot: snapshot, inline: false)
      Spacer(minLength: 4)
      if let snapshot {
        ViewThatFits(in: .vertical) {
          SmallCount(snapshot: snapshot, newest: snapshot.rows.first)
          SmallCount(snapshot: snapshot, newest: nil)
        }
      } else {
        SignedOutLine()
      }
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
  }
}

struct SmallCount: View {
  let snapshot: InboxWidgetSnapshot
  let newest: InboxWidgetSnapshot.Row?

  var body: some View {
    VStack(alignment: .leading, spacing: 2) {
      CountFigure(waiting: snapshot.waiting)
      Text(snapshot.waiting == 1 ? "needs you" : "need you")
        .font(.caption)
        .ink(muted: true)
        .lineLimit(1)
      if let newest {
        InboxRowLine(row: newest, compact: true).padding(.top, 4)
      }
    }
  }
}

struct MediumInbox: View {
  let snapshot: InboxWidgetSnapshot?

  var body: some View {
    VStack(alignment: .leading, spacing: 8) {
      HStack(alignment: .firstTextBaseline) {
        InboxHeading(snapshot: snapshot, inline: true)
        Spacer(minLength: 8)
        if let snapshot, snapshot.waiting > 0 {
          Text(snapshot.countText)
            .font(.caption.weight(.semibold))
            .monospacedDigit()
            .foregroundStyle(Color("Attention"))
            .widgetAccentable()
            .lineLimit(1)
        }
        Link(destination: InboxRoute.messageChief) {
          Image("SquarePen").ink(muted: true)
        }
        .accessibilityLabel("Message Chief of Staff")
      }
      if let snapshot {
        if snapshot.waiting == 0 {
          Spacer(minLength: 0)
          Text(InboxWidgetSnapshot.nothingWaiting)
            .font(.subheadline)
            .ink(muted: true)
            .frame(maxWidth: .infinity)
        }
        ForEach(snapshot.rows) { row in
          Link(destination: InboxRoute.thread(row.id)) {
            InboxRowLine(row: row, compact: false)
          }
        }
      } else {
        Spacer(minLength: 0)
        SignedOutLine().frame(maxWidth: .infinity)
      }
      Spacer(minLength: 0)
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
  }
}

struct CircularInbox: View {
  let snapshot: InboxWidgetSnapshot?

  var body: some View {
    VStack(spacing: 0) {
      Image("Inbox").font(.caption)
      Text(snapshot.map { "\($0.waiting)" } ?? "–")
        .font(.title2.weight(.semibold))
        .monospacedDigit()
        .widgetAccentable()
        .minimumScaleFactor(0.6)
    }
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(snapshot?.countText ?? "Vespin")
  }
}

struct RectangularInbox: View {
  let snapshot: InboxWidgetSnapshot?

  var body: some View {
    VStack(alignment: .leading, spacing: 1) {
      Label { Text(snapshot?.countText ?? "Vespin") } icon: { Image("Inbox") }
        .font(.headline)
        .widgetAccentable()
        .lineLimit(1)
      if let row = snapshot?.rows.first {
        Text(row.title).font(.caption).lineLimit(2).privacySensitive()
      } else if let snapshot {
        Text(snapshot.workspace).font(.caption).foregroundStyle(.secondary).lineLimit(1)
      }
    }
    .frame(maxWidth: .infinity, alignment: .leading)
  }
}

struct InboxHeading: View {
  let snapshot: InboxWidgetSnapshot?
  let inline: Bool

  var body: some View {
    let layout = inline
      ? AnyLayout(HStackLayout(alignment: .firstTextBaseline, spacing: 6))
      : AnyLayout(VStackLayout(alignment: .leading, spacing: 0))
    layout {
      Label { Text("Inbox") } icon: { Image("Inbox") }
        .font(.subheadline.weight(.semibold))
        .ink()
        .lineLimit(1)
      if let workspace = snapshot?.workspace, !workspace.isEmpty {
        Text(workspace)
          .font(.caption2)
          .ink(muted: true)
          .lineLimit(1)
      }
    }
  }
}

struct CountFigure: View {
  let waiting: Int

  var body: some View {
    Text("\(waiting)")
      .font(.largeTitle.weight(.semibold))
      .monospacedDigit()
      .minimumScaleFactor(0.6)
      .lineLimit(1)
      .foregroundStyle(Color(waiting > 0 ? "Attention" : "TextMuted"))
      .widgetAccentable()
      .contentTransition(.numericText())
  }
}

struct InboxRowLine: View {
  let row: InboxWidgetSnapshot.Row
  let compact: Bool

  var body: some View {
    HStack(alignment: .firstTextBaseline, spacing: 6) {
      AskGlyph(ask: row.ask).frame(width: 14)
      Text(row.title)
        .font(compact ? .caption.weight(.medium) : .subheadline.weight(.medium))
        .ink()
        .lineLimit(compact ? 2 : 1)
      Spacer(minLength: 0)
    }
    .privacySensitive()
  }
}

struct AskGlyph: View {
  let ask: String?

  var body: some View {
    Group {
      switch ask {
      case "decide": Image("Split").widgetAccentedRenderingMode(.accented)
      case "do": Image("SquareCheck").widgetAccentedRenderingMode(.accented)
      case "answer": Image("PenLine").widgetAccentedRenderingMode(.accented)
      default: Color.clear.frame(width: 1, height: 1)
      }
    }
    .font(.caption)
    .foregroundStyle(Color("Attention"))
    .widgetAccentable()
  }
}

struct SignedOutLine: View {
  var body: some View {
    Text("Open Vespin to sign in")
      .font(.caption)
      .ink(muted: true)
      .lineLimit(2)
  }
}

extension InboxWidgetSnapshot {
  var countText: String {
    guard waiting > 0 else { return Self.nothingWaiting }
    return "\(waiting) \(waiting == 1 ? "needs" : "need") you"
  }

  static let nothingWaiting = "Nothing needs you"
}

struct Ink: ViewModifier {
  @Environment(\.widgetRenderingMode) private var mode
  let muted: Bool

  func body(content: Content) -> some View {
    if mode == .fullColor {
      content.foregroundStyle(Color(muted ? "TextMuted" : "Text"))
    } else {
      content.foregroundStyle(muted ? AnyShapeStyle(.secondary) : AnyShapeStyle(.primary))
    }
  }
}

extension View {
  func ink(muted: Bool = false) -> some View { modifier(Ink(muted: muted)) }
}

enum InboxRoute {
  static let inbox = URL(string: "vespin://inbox")!
  static let messageChief = URL(string: "vespin://message-chief")!

  static func thread(_ id: String) -> URL {
    var components = URLComponents()
    components.scheme = "vespin"
    components.host = "inbox"
    components.path = "/\(id)"
    return components.url ?? inbox
  }
}

extension InboxWidgetSnapshot {
  static let sample = InboxWidgetSnapshot(
    workspace: "Acme",
    waiting: 3,
    wholeAccount: true,
    ids: ["s1", "s2", "s3"],
    rows: [
      .init(id: "s1", title: "Ship the flag today?", task: "Fix the token refresh", ask: "decide"),
      .init(id: "s2", title: "Add the Sentry secret", task: "Resend expired invites", ask: "do"),
      .init(id: "s3", title: "Opened the pull request", task: "Add Live Activities", ask: nil),
    ])
  fileprivate static let clear = InboxWidgetSnapshot(
    workspace: "Acme", waiting: 0, wholeAccount: true, ids: [], rows: [])
}

#Preview("Small", as: .systemSmall) {
  InboxWidget()
} timeline: {
  InboxEntry(date: .now, snapshot: .sample)
  InboxEntry(date: .now, snapshot: .clear)
  InboxEntry(date: .now, snapshot: nil)
}

#Preview("Medium", as: .systemMedium) {
  InboxWidget()
} timeline: {
  InboxEntry(date: .now, snapshot: .sample)
  InboxEntry(date: .now, snapshot: .clear)
}

#Preview("Circular", as: .accessoryCircular) {
  InboxWidget()
} timeline: {
  InboxEntry(date: .now, snapshot: .sample)
}

#Preview("Rectangular", as: .accessoryRectangular) {
  InboxWidget()
} timeline: {
  InboxEntry(date: .now, snapshot: .sample)
}

#Preview("Inline", as: .accessoryInline) {
  InboxWidget()
} timeline: {
  InboxEntry(date: .now, snapshot: .sample)
}
