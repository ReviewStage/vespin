// TaskRowView.swift -- a task's row content as one native SwiftUI view, drawn whole from one flat value (`task-row-native.ts`), in place of the ~22–34 `@expo/ui` views `TaskRow` composes: the native rows probe's row (STAG-6494), a proof never merged as is.
//
// JavaScript works out everything a row draws: its words, inks, sizes at the
// reader's text size, marks, and the Status menu's tree. It hands them over as
// one JSON string, so the row is one Fabric view whose props are one string,
// decoded once per change. The frame around it (insets, selection, menu,
// preview, swipes, VoiceOver, drag) stays `RowFrame`'s, on the `@expo/ui`
// stacks it wraps this view in, so the probe changes only what the row
// draws inside them. A pick in the Status menu sends its place, as a row's
// menu does, and its handler stays in JavaScript.

import ExpoModulesCore
import ExpoUI
import SwiftUI

// MARK: - The face

/// Each text style's size at the Large Dynamic Type size, which Geist scales from as the system's own face would (`font.ts`'s `STYLE_POINTS`).
private let stylePoints: [Font.TextStyle: CGFloat] = [.body: 17, .footnote: 13]

/// A word in the app's face, as `font.ts` sets it through `@expo/ui`'s patched `FontModifier`: Geist at its style's size, scaling with Dynamic Type, a weight a step heavier under Bold Text, and tight lines.
private func rowFace(_ style: Font.TextStyle, _ weight: Font.Weight, boldText: Bool) -> Font {
  Font.custom("Geist-Regular", size: stylePoints[style] ?? 17, relativeTo: style)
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

// MARK: - The value

/// A glyph: one of the asset catalog's symbols, or an SF Symbol.
struct RowGlyphData: Decodable {
  let asset: String?
  let system: String?

  var image: Image {
    if let asset { return Image(asset) }
    return Image(systemName: system ?? "questionmark")
  }
}

/// The ring that leads the row: its status's glyph in its tone, and the Status menu it opens where the row offers one.
struct RowRingData: Decodable {
  let glyph: RowGlyphData
  let ink: String
  let size: CGFloat
  let heard: String
  /// The Status menu's choices, each a node of the row's menu tree; none where the ring is its mark alone.
  let menu: [MenuNodeData]?
  /// The lead column's width, which the ring's target stands centered in.
  let width: CGFloat
  let target: CGFloat
  let reachLeading: CGFloat
  let reachTrailing: CGFloat
}

/// One of the working mark's cells: where it stands in the mark, and how strongly it is drawn.
struct WorkingCellData: Decodable {
  let x: CGFloat
  let y: CGFloat
  let shade: Double
}

/// What a mark at the line's end is (`END_MARK` in `task-row-native.ts`).
enum EndMarkKind: String, Decodable {
  case glyph, count, progress, working, face, unassigned, words
}

/// One mark at the line's end, in the order the line stands them.
struct EndMarkData: Decodable {
  let kind: EndMarkKind
  /// Where it stands among the marks that step aside before the name is cut: 1 goes first, then 2; none for a mark that always stands.
  let spare: Int?
  let glyph: RowGlyphData?
  let under: RowGlyphData?
  let underOpacity: Double?
  let ink: String?
  let size: CGFloat?
  let words: String?
  let wordsInk: String?
  let value: Double?
  let label: String?
  let hidden: Bool?
  let cell: CGFloat?
  let cells: [WorkingCellData]?
  let letter: String?
  let photo: String?
  let corner: CGFloat?
  let inset: CGFloat?
}

/// A task row's whole content.
struct TaskRowData: Decodable {
  let name: String
  /// The name with the words a search typed set in bold, as Markdown; none outside a search.
  let marked: String?
  let unread: Bool
  /** The weight its name stands in: `bold`, `semibold`, or `regular`. */
  let weight: String
  let ink: String
  /// Whether the name stands in the system's primary style, as a row of the system's sidebar list does.
  let systemInk: Bool
  let titleLines: Int
  /// Whether the end stands under the name, as it does at an accessibility size.
  let stacked: Bool
  let depthPad: CGFloat
  let leadWidth: CGFloat
  let rowGap: CGFloat
  let endGap: CGFloat
  let ring: RowRingData
  let end: [EndMarkData]
}

/// Where a row stands in its list (`rowPlacement`): its insets, the selection's fill, and its hairline.
struct RowPlacementData: Decodable {
  let leading: CGFloat
  let trailing: CGFloat
  let vertical: CGFloat
  let fill: CGFloat
  let selected: Bool
  let selectedInk: String
  let radius: CGFloat
  let reach: CGFloat
  let separatorTint: String
  let separatorLeading: CGFloat
  let system: Bool
}

/// What VoiceOver hears of a row as one element.
struct RowHeardData: Decodable {
  let label: String
  let value: String
  let button: Bool
}

/// The menu a long press opens on the row, and whether it lifts a preview.
struct RowMenuFrameData: Decodable {
  let tree: String
  let previewed: Bool
}

/// A row's whole frame, as `RowFrame` stands it, drawn natively on the row's one view.
struct RowFrameData: Decodable {
  let id: String
  let testId: String?
  let placement: RowPlacementData
  let menu: RowMenuFrameData?
  /// The tree VoiceOver's Actions are read from, where the row is heard as one element.
  let heardMenu: String?
  let heard: RowHeardData?
  let swipes: String?
  let link: String?
  let focusRingOff: Bool
}

// MARK: - The props

/// The row's one value, as JSON, and what a pick in its Status menu sends.
public final class TaskRowViewProps: UIBaseViewProps {
  @Field var row: String = ""
  /// The row's frame in its list, as `RowFrame` would stand it in `@expo/ui` stacks (`RowFrameData`); none where those stacks still stand it.
  @Field var frame: String = ""
  var onStatusPick = EventDispatcher()
  var onMenuPress = EventDispatcher()
  var onSwipePress = EventDispatcher()

  private var decodedJSON: String?
  private var decoded: TaskRowData?
  private var decodedFrameJSON: String?
  private var decodedFrame: RowFrameData?

  /// The row's frame, decoded only as its JSON changes, or nothing where none is handed.
  var frameValue: RowFrameData? {
    if decodedFrameJSON != frame {
      decodedFrameJSON = frame
      decodedFrame = frame.isEmpty ? nil : readTree(frame, as: RowFrameData.self)
    }
    return decodedFrame
  }

  /// The row's value, decoded only as its JSON changes, or nothing where it reads as none.
  var value: TaskRowData? {
    if decodedJSON != row {
      decodedJSON = row
      decoded = readTree(row, as: TaskRowData.self)
    }
    return decoded
  }
}

// MARK: - The view

public struct TaskRowView: ExpoSwiftUI.View {
  @ObservedObject public var props: TaskRowViewProps

  public init(props: TaskRowViewProps) {
    self.props = props
  }

  public var body: some View {
    if let row = props.value {
      let content = TaskRowContent(row: row) { place in props.onStatusPick(["path": place]) }
        .padding(.leading, row.depthPad)
      if let frame = props.frameValue {
        content.modifier(
          RowFrameParts(
            frame: frame,
            menuPress: { place in props.onMenuPress(["path": place]) },
            swipePress: { place in props.onSwipePress(["path": place]) }
          )
        )
      } else {
        content
      }
    }
  }
}

/// The row's line: its ring, its name, and its end, which stands under the name at an accessibility size; marks that may step aside do so, agents first, before the name is cut.
private struct TaskRowContent: View {
  let row: TaskRowData
  let pick: PressPlace
  @Environment(\.legibilityWeight) private var legibility
  private var boldText: Bool { legibility == .bold }

  var body: some View {
    let spared = row.end.compactMap(\.spare).max() ?? 0
    if row.stacked {
      HStack(alignment: .top, spacing: row.rowGap) {
        lead
        VStack(alignment: .leading, spacing: 2) {
          title(fixed: false)
          endMarks(dropped: 0)
        }
        Spacer()
      }
    } else if spared == 0 {
      HStack(alignment: .center, spacing: row.rowGap) {
        lead
        title(fixed: false)
        Spacer()
        endMarks(dropped: 0)
      }
    } else {
      // Note that each layout but the last keeps the whole name, so the first that fits is the one with the fewest marks set aside.
      ViewThatFits(in: .horizontal) {
        ForEach(0...spared, id: \.self) { dropped in
          HStack(alignment: .center, spacing: row.rowGap) {
            lead
            HStack(spacing: 0) {
              title(fixed: dropped < spared)
              Spacer(minLength: row.rowGap)
            }
            endMarks(dropped: dropped)
          }
        }
      }
    }
  }

  private var lead: some View {
    RowRing(ring: row.ring, pick: pick)
      .frame(width: row.leadWidth)
  }

  @ViewBuilder
  private func title(fixed: Bool) -> some View {
    let text = row.marked.map { Text(LocalizedStringKey($0)) } ?? Text(row.name)
    let styled = text
      .font(rowFace(.body, titleWeight, boldText: boldText))
      .lineLimit(row.titleLines)
    Group {
      if row.systemInk {
        styled.foregroundStyle(.primary)
      } else {
        styled.foregroundStyle(Color(vespinHex: row.ink))
      }
    }
    .fixedSize(horizontal: fixed, vertical: false)
  }

  private var titleWeight: Font.Weight {
    switch row.weight {
    case "bold": return .bold
    case "semibold": return .semibold
    default: return .regular
    }
  }

  private func endMarks(dropped: Int) -> some View {
    HStack(spacing: row.endGap) {
      ForEach(Array(row.end.enumerated()), id: \.offset) { _, mark in
        if (mark.spare ?? Int.max) > dropped {
          EndMark(mark: mark)
        }
      }
    }
  }
}

/// The status ring, opening its Status menu where it has one, its target reaching toward the row's leading edge and into the gap before the name, as `StatusRing` stands it.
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

/// One mark at the line's end, as `TaskRow`'s end draws it.
private struct EndMark: View {
  let mark: EndMarkData
  @Environment(\.legibilityWeight) private var legibility
  private var boldText: Bool { legibility == .bold }

  private var ink: Color { Color(vespinHex: mark.ink ?? "#000000") }

  var body: some View {
    switch mark.kind {
    case .glyph:
      let glyph = (mark.glyph?.image ?? Image(systemName: "questionmark"))
        .font(.footnote)
        .foregroundStyle(ink)
      if mark.hidden == true {
        glyph.accessibilityHidden(true)
      } else {
        glyph.accessibilityLabel(mark.label ?? "")
      }
    case .count:
      // Note that the count stands as `NeedsYouDot`'s does: its figures in the footnote style, semibold, on a capsule of the attention fill at least a mark's side.
      Text(mark.words ?? "")
        .font(rowFace(.footnote, .semibold, boldText: boldText))
        .monospacedDigit()
        .foregroundStyle(Color(vespinHex: mark.wordsInk ?? "#ffffff"))
        .lineLimit(1)
        .fixedSize()
        .padding(.horizontal, mark.inset ?? 6)
        .frame(minWidth: mark.size ?? 22, minHeight: mark.size ?? 22)
        .background(ink, in: Capsule())
        .accessibilityLabel(mark.label ?? "")
    case .progress:
      let size = mark.size ?? 14
      HStack(spacing: 4) {
        Gauge(value: mark.value ?? 0) { EmptyView() }
          .gaugeStyle(.accessoryCircularCapacity)
          .tint(ink)
          .scaleEffect(size / 58)
          .frame(width: size, height: size)
        Text(mark.words ?? "")
          .font(rowFace(.footnote, .regular, boldText: boldText))
          .monospacedDigit()
          .foregroundStyle(Color(vespinHex: mark.wordsInk ?? "#000000"))
          .lineLimit(1)
          .fixedSize()
      }
      .accessibilityHidden(true)
    case .working:
      WorkingCells(side: mark.size ?? 16, cell: mark.cell ?? 3, cells: mark.cells ?? [], ink: ink)
        .accessibilityLabel(mark.label ?? "")
    case .face:
      RowFace(mark: mark)
    case .unassigned:
      let size = mark.size ?? 16
      ZStack {
        (mark.under?.image ?? Image(systemName: "circle"))
          .font(.system(size: size))
          .foregroundStyle(ink)
          .opacity(mark.underOpacity ?? 1)
        (mark.glyph?.image ?? Image(systemName: "circle.dashed"))
          .font(.system(size: size))
          .foregroundStyle(ink)
      }
      .accessibilityHidden(true)
    case .words:
      Text(mark.words ?? "")
        .font(rowFace(.footnote, .regular, boldText: boldText))
        .monospacedDigit()
        .foregroundStyle(ink)
        .fixedSize()
    }
  }
}

/// The panel's working mark: two pixels standing mid-chase round a 3×3 grid, each cell placed as JavaScript reads them (`WorkingMark`).
private struct WorkingCells: View {
  let side: CGFloat
  let cell: CGFloat
  let cells: [WorkingCellData]
  let ink: Color

  var body: some View {
    ZStack(alignment: .topLeading) {
      ForEach(Array(cells.enumerated()), id: \.offset) { _, placed in
        RoundedRectangle(cornerRadius: cell / 4)
          .frame(width: cell, height: cell)
          .foregroundStyle(ink)
          .opacity(placed.shade)
          .offset(x: placed.x, y: placed.y)
      }
    }
    .frame(width: side, height: side, alignment: .topLeading)
  }
}

/// Who is on the task: their photo where one is given, their letter on its hue otherwise and where the photo fails, never while it loads (`Avatar`).
private struct RowFace: View {
  let mark: EndMarkData

  var body: some View {
    let size = mark.size ?? 16
    let shape = RoundedRectangle(cornerRadius: mark.corner ?? size / 2)
    ZStack {
      if let photo = mark.photo, let url = URL(string: photo) {
        AsyncImage(url: url) { phase in
          switch phase {
          case .success(let image):
            image.resizable().scaledToFill()
          case .failure:
            letter(size: size, shape: shape)
          default:
            Color.clear
          }
        }
        .clipShape(shape)
      } else {
        letter(size: size, shape: shape)
      }
    }
    .frame(width: size, height: size)
    .accessibilityLabel(mark.label ?? "")
  }

  private func letter(size: CGFloat, shape: RoundedRectangle) -> some View {
    ZStack {
      shape.foregroundStyle(Color(vespinHex: mark.ink ?? "#888888"))
      Text(mark.letter ?? "")
        .font(.system(size: size * 0.5, weight: .semibold, design: .rounded))
        .foregroundStyle(Color(vespinHex: mark.wordsInk ?? "#ffffff"))
        .accessibilityHidden(true)
    }
  }
}

// MARK: - The frame

/// A row's frame in the order `RowFrame`'s stacks stood it: its menu innermost, then its swipes, its tag and test id, its place in the list, what VoiceOver hears, its drag, and the focus ring left off.
private struct RowFrameParts: ViewModifier {
  let frame: RowFrameData
  let menuPress: PressPlace
  let swipePress: PressPlace

  func body(content: Content) -> some View {
    content
      .modifier(RowMenuPart(menu: frame.menu, press: menuPress))
      .modifier(RowSwipesPart(json: frame.swipes, press: swipePress))
      .tag(AnyHashable(frame.id))
      .modifier(RowIdentifierPart(id: frame.testId))
      .modifier(RowPlacementPart(placement: frame.placement))
      .modifier(RowHeardPart(heard: frame.heard, menu: frame.heardMenu ?? "", press: menuPress))
      .modifier(RowLinkPart(link: frame.link))
      .modifier(RowFocusPart(off: frame.focusRingOff))
  }
}

/// The long press menu, built from its tree only as it opens (`RowMenuModifier`).
private struct RowMenuPart: ViewModifier {
  let menu: RowMenuFrameData?
  let press: PressPlace

  @ViewBuilder
  func body(content: Content) -> some View {
    if let menu, menu.previewed {
      content.contextMenu {
        RowMenuItems(json: menu.tree, press: press)
      } preview: {
        RowMenuPreview(json: menu.tree)
      }
    } else if let menu {
      content.contextMenu {
        RowMenuItems(json: menu.tree, press: press)
      }
    } else {
      content
    }
  }
}

/// The swipes from either edge, trailing first, as a press's place counts them (`RowSwipesModifier`).
private struct RowSwipesPart: ViewModifier {
  let json: String?
  let press: PressPlace

  @ViewBuilder
  func body(content: Content) -> some View {
    if let json, let edges = readTree(json, as: [SwipeEdgeData].self) {
      content
        .modifier(SwipeEdge(edge: .trailing, place: 0, data: edges.first, press: press))
        .modifier(SwipeEdge(edge: .leading, place: 1, data: edges.count > 1 ? edges[1] : nil, press: press))
    } else {
      content
    }
  }
}

/// The id a flow finds the row by.
private struct RowIdentifierPart: ViewModifier {
  let id: String?

  @ViewBuilder
  func body(content: Content) -> some View {
    if let id {
      content.accessibilityIdentifier(id)
    } else {
      content
    }
  }
}

/// Where the row stands in its list, as `rowPlacement` stands it: the list's ground cleared, its own insets, the selection's rounded fill reaching under what follows it, and its hairline under the words.
private struct RowPlacementPart: ViewModifier {
  let placement: RowPlacementData

  @ViewBuilder
  func body(content: Content) -> some View {
    let p = placement
    let padded = content
      .modifier(RowGroundPart(system: p.system))
      .listRowInsets(EdgeInsets())
      .padding(EdgeInsets(top: p.vertical, leading: p.leading, bottom: p.vertical, trailing: p.trailing))
    if p.selected {
      padded
        .padding(.trailing, p.reach)
        .background(Color(vespinHex: p.selectedInk), in: RoundedRectangle(cornerRadius: p.radius))
        .padding(.trailing, -p.reach)
        .listRowSeparator(.hidden)
        .padding(.horizontal, p.fill)
        .listRowSeparatorTint(Color(vespinHex: p.separatorTint))
        .alignmentGuide(.listRowSeparatorLeading) { _ in p.separatorLeading }
    } else {
      padded
        .padding(.horizontal, p.fill)
        .listRowSeparatorTint(Color(vespinHex: p.separatorTint))
        .alignmentGuide(.listRowSeparatorLeading) { _ in p.separatorLeading }
    }
  }
}

/// The list's own ground under the row cleared, but for a row of the system's sidebar list, which keeps its selection highlight.
private struct RowGroundPart: ViewModifier {
  let system: Bool

  @ViewBuilder
  func body(content: Content) -> some View {
    if system {
      content
    } else {
      content.listRowBackground(Color.clear)
    }
  }
}

/// The row as one VoiceOver element: its label, its value, a button where its list opens it, and its menu's acts as its Actions (`RowHeardModifier`).
private struct RowHeardPart: ViewModifier {
  let heard: RowHeardData?
  let menu: String
  let press: PressPlace

  @ViewBuilder
  func body(content: Content) -> some View {
    if let heard {
      content
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(heard.label)
        .accessibilityValue(heard.value)
        .accessibilityAddTraits(heard.button ? .isButton : [])
        .modifier(HeardActions(json: menu, press: press))
    } else {
      content
    }
  }
}

/// The row dragged out as its link (`DragLinkModifier`).
private struct RowLinkPart: ViewModifier {
  let link: String?

  @ViewBuilder
  func body(content: Content) -> some View {
    if let link, let url = URL(string: link) {
      content.onDrag { NSItemProvider(object: url as NSURL) }
    } else {
      content
    }
  }
}

/// The keyboard focus ring left off a row whose list opens it (`CellFocusRingOffModifier`).
private struct RowFocusPart: ViewModifier {
  let off: Bool

  @ViewBuilder
  func body(content: Content) -> some View {
    if off {
      content.modifier(CellFocusRingOffModifier())
    } else {
      content
    }
  }
}
