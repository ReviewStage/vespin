import ExpoModulesCore
import ExpoUI
import SDWebImage
import SwiftUI

private let geistText = "Geist-Regular"

private let stylePoints: [Font.TextStyle: CGFloat] = [.body: 17, .footnote: 13]

private let gaugeSide: CGFloat = 58

private func rowFace(_ style: Font.TextStyle, _ weight: Font.Weight, boldText: Bool) -> Font {
  Font.custom(geistText, size: stylePoints[style] ?? 17, relativeTo: style)
    .weight(boldText ? bolder(weight) : weight)
    .leading(.tight)
}

private func bolder(_ weight: Font.Weight) -> Font.Weight {
  switch weight {
  case .ultraLight, .thin, .light: return .regular
  case .regular: return .medium
  case .medium: return .semibold
  case .semibold: return .bold
  case .bold: return .heavy
  default: return .black
  }
}

struct RowGlyphData: Decodable {
  let asset: String?
  let system: String?

  var image: Image {
    if let asset { return Image(asset) }
    return Image(systemName: system ?? "questionmark")
  }
}

private struct RowSpaceData: Decodable {
  let wide: CGFloat
  let narrow: CGFloat
  let stackGap: CGFloat
  let spareRoom: CGFloat
  let end: CGFloat
}

private struct RowRingData: Decodable {
  let glyph: RowGlyphData
  let ink: String
  let size: CGFloat
  let heard: String
  let menu: [MenuNodeData]?
  let width: CGFloat
  let target: CGFloat
  let reachLeading: CGFloat
  let reachTrailing: CGFloat
}

private struct ToneGlyphData: Decodable {
  let glyph: RowGlyphData
  let ink: String
}

private struct NeedsYouData: Decodable {
  let words: String
  let ink: String
  let fill: String
  let side: CGFloat
  let inset: CGFloat
  let label: String
}

private struct SubTasksData: Decodable {
  let value: Double
  let words: String
  let ring: String
  let side: CGFloat
  let gap: CGFloat
}

private enum AgentsMarkKind: String, Decodable {
  case failed, working, glyph
}

private struct AgentsMarkData: Decodable {
  let kind: AgentsMarkKind
  let glyph: RowGlyphData?
  let ink: String
  let side: CGFloat?
  let label: String?
}

private struct AssigneeData: Decodable {
  let name: String
  let letter: String
  let fill: String
  let ink: String
  let side: CGFloat
  let letterScale: CGFloat
  let photo: String?
}

private struct UnassignedData: Decodable {
  let under: RowGlyphData
  let underOpacity: Double
  let glyph: RowGlyphData
  let side: CGFloat
}

private enum TitleWeight: String, Decodable {
  case regular, semibold, bold

  var font: Font.Weight {
    switch self {
    case .regular: return .regular
    case .semibold: return .semibold
    case .bold: return .bold
    }
  }
}

private struct TaskRowData: Decodable {
  let name: String
  let marked: String?
  let weight: TitleWeight
  let ink: String
  let muted: String
  let titleLines: Int
  let stacked: Bool
  let depthPad: CGFloat
  let gap: CGFloat
  let space: RowSpaceData
  let ring: RowRingData
  let blocked: ToneGlyphData?
  let needsYou: NeedsYouData?
  let subTasks: SubTasksData?
  let agents: AgentsMarkData?
  let assignee: AssigneeData?
  let unassigned: UnassignedData?
  let at: Double?
  let taskKey: String?

  var marks: Bool { blocked != nil || needsYou != nil || subTasks != nil || agents != nil }

  var kept: Bool { assignee != nil || unassigned != nil || at != nil || taskKey != nil }
}

public final class TaskRowViewProps: UIBaseViewProps {
  @Field var row: String = ""
  var onStatusPick = EventDispatcher()

  private var decodedJSON: String?
  private var decoded: TaskRowData?

  fileprivate var value: TaskRowData? {
    if decodedJSON != row {
      decodedJSON = row
      decoded = readTree(row, as: TaskRowData.self)
    }
    return decoded
  }
}

public struct TaskRowView: ExpoSwiftUI.View {
  @ObservedObject public var props: TaskRowViewProps

  public init(props: TaskRowViewProps) {
    self.props = props
  }

  public var body: some View {
    if let row = props.value {
      TaskRowLine(row: row) { place in props.onStatusPick(["path": place]) }
        .padding(.leading, row.depthPad)
    }
  }
}

private struct TaskRowLine: View {
  let row: TaskRowData
  let pick: PressPlace
  @Environment(\.legibilityWeight) private var legibility

  private var boldText: Bool { legibility == .bold }

  var body: some View {
    let space = row.space
    HStack(alignment: row.stacked ? .top : .center, spacing: space.wide) {
      HStack(alignment: row.stacked ? .top : .center, spacing: row.gap) {
        RowRing(ring: row.ring, pick: pick)
          .frame(width: row.ring.width)
        named
      }
      if row.stacked {
        Spacer()
      } else {
        end
      }
    }
  }

  @ViewBuilder
  private var named: some View {
    if row.stacked {
      VStack(alignment: .leading, spacing: row.space.stackGap) {
        title
        HStack(spacing: row.space.wide) {
          marks(agents: true)
          end
        }
      }
    } else {
      HStack(spacing: 0) {
        title.layoutPriority(1)
        if row.agents == nil {
          spare(agents: false)
        } else {
          ViewThatFits(in: .horizontal) {
            spare(agents: true)
            spare(agents: false)
          }
        }
      }
    }
  }

  private var title: some View {
    let text = row.marked.map { Text(LocalizedStringKey($0)) } ?? Text(row.name)
    return text
      .font(rowFace(.body, row.weight.font, boldText: boldText))
      .foregroundStyle(Color(vespinHex: row.ink))
      .lineLimit(row.titleLines)
  }

  private func spare(agents: Bool) -> some View {
    let shown = row.marks && (agents || row.blocked != nil || row.needsYou != nil || row.subTasks != nil)
    return HStack(spacing: 0) {
      Spacer(minLength: shown ? row.space.spareRoom : row.space.wide)
      if shown {
        marks(agents: agents)
      }
    }
  }

  @ViewBuilder
  private func marks(agents: Bool) -> some View {
    if row.marks {
      HStack(spacing: row.space.end) {
        if let blocked = row.blocked {
          blocked.glyph.image
            .font(rowFace(.footnote, .regular, boldText: boldText))
            .foregroundStyle(Color(vespinHex: blocked.ink))
            .accessibilityHidden(true)
        }
        if let needsYou = row.needsYou {
          NeedsYouCount(data: needsYou, boldText: boldText)
        }
        if let subTasks = row.subTasks {
          SubTasksMark(data: subTasks, muted: row.muted, boldText: boldText)
        }
        if agents, let mark = row.agents {
          AgentsMark(data: mark, boldText: boldText)
        }
      }
      .padding(.trailing, row.kept ? -row.space.narrow : 0)
      .fixedSize()
    }
  }

  @ViewBuilder
  private var end: some View {
    if row.kept {
      HStack(spacing: row.space.end) {
        if let assignee = row.assignee {
          AssigneeFace(data: assignee)
        }
        if let unassigned = row.unassigned {
          ZStack {
            unassigned.under.image
              .font(.system(size: unassigned.side))
              .opacity(unassigned.underOpacity)
            unassigned.glyph.image
              .font(.system(size: unassigned.side))
          }
          .foregroundStyle(Color(vespinHex: row.muted))
          .accessibilityHidden(true)
        }
        if let at = row.at {
          RowTimeWords(at: Int64(at))
            .font(rowFace(.footnote, .regular, boldText: boldText))
            .monospacedDigit()
            .foregroundStyle(Color(vespinHex: row.muted))
            .fixedSize()
        }
        if let taskKey = row.taskKey {
          Text(taskKey)
            .font(rowFace(.footnote, .regular, boldText: boldText))
            .monospacedDigit()
            .foregroundStyle(Color(vespinHex: row.muted))
            .fixedSize()
        }
      }
    }
  }
}

private struct RowRing: View {
  let ring: RowRingData
  let pick: PressPlace

  private var mark: some View {
    ring.glyph.image
      .font(.system(size: ring.size))
      .foregroundStyle(Color(vespinHex: ring.ink))
      .accessibilityLabel(ring.heard)
  }

  var body: some View {
    if let nodes = ring.menu {
      let vertical = (ring.target - ring.width) / 2
      Menu {
        ForEach(Array(nodes.enumerated()), id: \.offset) { index, node in
          menuNode(node, at: [index], press: pick)
        }
      } label: {
        HStack { mark }
          .frame(width: ring.width, height: ring.target)
          .padding(.leading, ring.reachLeading)
          .padding(.trailing, ring.reachTrailing)
          .contentShape(Rectangle())
      }
      .menuStyle(.button)
      .buttonStyle(.borderless)
      .menuIndicator(.hidden)
      .accessibilityLabel("Status")
      .padding(.leading, -ring.reachLeading)
      .padding(.trailing, -ring.reachTrailing)
      .padding(.vertical, -vertical)
      .zIndex(1)
    } else {
      mark
    }
  }
}

private struct NeedsYouCount: View {
  let data: NeedsYouData
  let boldText: Bool

  var body: some View {
    Text(data.words)
      .font(rowFace(.footnote, .semibold, boldText: boldText))
      .monospacedDigit()
      .foregroundStyle(Color(vespinHex: data.ink))
      .lineLimit(1)
      .fixedSize()
      .padding(.horizontal, data.inset)
      .frame(minWidth: data.side, minHeight: data.side)
      .background(Color(vespinHex: data.fill), in: Capsule())
      .accessibilityLabel(data.label)
  }
}

private struct SubTasksMark: View {
  let data: SubTasksData
  let muted: String
  let boldText: Bool

  var body: some View {
    HStack(spacing: data.gap) {
      Gauge(value: data.value) { EmptyView() }
        .gaugeStyle(.accessoryCircularCapacity)
        .tint(Color(vespinHex: data.ring))
        .scaleEffect(data.side / gaugeSide)
        .frame(width: data.side, height: data.side)
      Text(data.words)
        .font(rowFace(.footnote, .regular, boldText: boldText))
        .monospacedDigit()
        .foregroundStyle(Color(vespinHex: muted))
        .lineLimit(1)
        .fixedSize()
    }
    .accessibilityHidden(true)
  }
}

private struct AgentsMark: View {
  let data: AgentsMarkData
  let boldText: Bool

  var body: some View {
    switch data.kind {
    case .working:
      let side = data.side ?? 16
      WorkingBreathMark()
        .frame(width: side, height: side)
        .foregroundStyle(Color(vespinHex: data.ink))
        .accessibilityLabel(data.label ?? "")
    case .failed, .glyph:
      let glyph = (data.glyph?.image ?? Image(systemName: "questionmark"))
        .font(rowFace(.footnote, .regular, boldText: boldText))
        .foregroundStyle(Color(vespinHex: data.ink))
      if let label = data.label {
        glyph.accessibilityLabel(label)
      } else {
        glyph.accessibilityHidden(true)
      }
    }
  }
}

private struct AssigneeFace: View {
  let data: AssigneeData
  @State private var photo: UIImage?
  @State private var failed: String?

  var body: some View {
    let shape = RoundedRectangle(cornerRadius: data.side / 2)
    ZStack {
      if let photo {
        Image(uiImage: photo)
          .resizable()
          .scaledToFill()
          .frame(width: data.side, height: data.side)
          .clipShape(shape)
      } else {
        shape.foregroundStyle(Color(vespinHex: data.fill))
        Text(data.letter)
          .font(.system(size: data.side * data.letterScale, weight: .semibold, design: .rounded))
          .foregroundStyle(Color(vespinHex: data.ink))
          .accessibilityHidden(true)
      }
    }
    .frame(width: data.side, height: data.side)
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(data.name)
    .task(id: data.photo) { await load() }
  }

  @MainActor
  private func load() async {
    guard let address = data.photo, address != failed, let url = URL(string: address) else {
      photo = nil
      return
    }
    let loaded: UIImage? = await withCheckedContinuation { done in
      _ = SDWebImageManager.shared.loadImage(with: url, options: [], progress: nil) { image, _, _, _, _, _ in
        done.resume(returning: image)
      }
    }
    if loaded == nil { failed = address }
    photo = loaded
  }
}
