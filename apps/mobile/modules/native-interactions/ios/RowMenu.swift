import ExpoModulesCore
import GameController
import SwiftUI
import UIKit

private enum MenuIconKind: String, Decodable {
  case glyph, photo, mark, emoji
}

private struct MenuIconData: Decodable {
  let kind: MenuIconKind
  let asset: String?
  let system: String?
  let color: String?
  let under: UnderGlyph?
  let photo: String?
  let size: Double?
  let emoji: String?
  let corner: Double?
  let disc: Disc?

  struct UnderGlyph: Decodable {
    let asset: String
    let opacity: Double
  }

  struct Disc: Decodable {
    let light: String
    let dark: String
    let edge: String?
  }
}

private enum MenuNodeKind: String, Decodable {
  case act, choice, menu
}

private enum MenuLook: String, Decodable {
  case quickRow
}

private struct MenuNodeData: Decodable {
  let kind: MenuNodeKind
  let label: String
  let detail: String?
  let icon: MenuIconData?
  let destructive: Bool?
  let disabled: Bool?
  let tint: String?
  let on: Bool?
  let nodes: [MenuNodeData]?
  let heard: String?
  let look: MenuLook?
}

private struct RowMenuData: Decodable {
  let title: String?
  let groups: [[MenuNodeData]]
  let preview: PreviewTreeData?
}

private struct SwipeEdgeData: Decodable {
  let full: Bool
  let nodes: [MenuNodeData]
}

private func readTree<Tree: Decodable>(_ json: String, as type: Tree.Type) -> Tree? {
  guard let data = json.data(using: .utf8) else { return nil }
  return try? JSONDecoder().decode(type, from: data)
}

private typealias PressPlace = ([Int]) -> Void

extension Color {
  init(vespinHex hex: String) {
    self.init(uiColor: UIColor(vespinHex: hex))
  }
}

extension UIColor {
  convenience init(vespinHex hex: String) {
    let digits = hex.hasPrefix("#") ? String(hex.dropFirst()) : hex
    guard digits.count == 6 || digits.count == 8, let value = UInt64(digits, radix: 16) else {
      self.init(white: 0, alpha: 0)
      return
    }
    let rgba = digits.count == 8 ? value : (value << 8) | 0xff
    self.init(
      red: CGFloat((rgba >> 24) & 0xff) / 255,
      green: CGFloat((rgba >> 16) & 0xff) / 255,
      blue: CGFloat((rgba >> 8) & 0xff) / 255,
      alpha: CGFloat(rgba & 0xff) / 255
    )
  }
}

private func glyphUIImage(asset: String?, system: String?) -> UIImage? {
  if let asset { return UIImage(named: asset) }
  if let system { return UIImage(systemName: system) }
  return nil
}

private func glyphIcon(_ icon: MenuIconData) -> UIImage? {
  let glyph = glyphUIImage(asset: icon.asset, system: icon.system)
  guard let color = icon.color else { return glyph }
  let ink = UIColor(vespinHex: color)
  guard let tinted = glyph?.withTintColor(ink, renderingMode: .alwaysOriginal) else { return nil }
  guard let under = icon.under, let faintGlyph = UIImage(named: under.asset) else { return tinted }
  let faint = faintGlyph.withTintColor(ink.withAlphaComponent(under.opacity), renderingMode: .alwaysOriginal)
  let size = CGSize(width: max(tinted.size.width, faint.size.width), height: max(tinted.size.height, faint.size.height))
  let layered = UIGraphicsImageRenderer(size: size).image { _ in
    for image in [faint, tinted] {
      image.draw(at: CGPoint(x: (size.width - image.size.width) / 2, y: (size.height - image.size.height) / 2))
    }
  }
  return layered.withRenderingMode(.alwaysOriginal)
}

private func photoIcon(_ icon: MenuIconData) -> UIImage? {
  guard let side = icon.size, side > 0,
        let path = icon.photo, let url = URL(string: path), url.isFileURL,
        let photo = UIImage(contentsOfFile: url.path),
        photo.size.width > 0, photo.size.height > 0 else {
    return nil
  }
  let size = CGSize(width: side, height: side)
  let round = UIGraphicsImageRenderer(size: size).image { _ in
    let frame = CGRect(origin: .zero, size: size)
    (icon.corner.map { UIBezierPath(roundedRect: frame, cornerRadius: side * $0) } ?? UIBezierPath(ovalIn: frame)).addClip()
    let scale = max(side / photo.size.width, side / photo.size.height)
    let drawn = CGSize(width: photo.size.width * scale, height: photo.size.height * scale)
    photo.draw(in: CGRect(origin: CGPoint(x: (side - drawn.width) / 2, y: (side - drawn.height) / 2), size: drawn))
  }
  return round.withRenderingMode(.alwaysOriginal)
}

private let discEmojiScale = 0.62
private let bareEmojiScale = 0.8

private let discEdgeWidth = 0.5

private func emojiSquare(_ emoji: String, side: Double, fill: UIColor?, edge: UIColor? = nil) -> UIImage {
  let size = CGSize(width: side, height: side)
  let scale = fill == nil ? bareEmojiScale : discEmojiScale
  let words = NSAttributedString(string: emoji, attributes: [.font: UIFont.systemFont(ofSize: side * scale)])
  let face = words.size()
  let drawn = UIGraphicsImageRenderer(size: size).image { _ in
    if let fill {
      fill.setFill()
      UIBezierPath(ovalIn: CGRect(origin: .zero, size: size)).fill()
    }
    if let edge {
      let ring = UIBezierPath(ovalIn: CGRect(origin: .zero, size: size).insetBy(dx: discEdgeWidth / 2, dy: discEdgeWidth / 2))
      ring.lineWidth = discEdgeWidth
      edge.setStroke()
      ring.stroke()
    }
    words.draw(at: CGPoint(x: (side - face.width) / 2, y: (side - face.height) / 2))
  }
  return drawn.withRenderingMode(.alwaysOriginal)
}

private func emojiIcon(_ icon: MenuIconData) -> UIImage? {
  guard let side = icon.size, side > 0, let emoji = icon.emoji, !emoji.isEmpty else { return nil }
  guard let disc = icon.disc else {
    return emojiSquare(emoji, side: side, fill: nil)
  }
  let light = UITraitCollection(userInterfaceStyle: .light)
  let dark = UITraitCollection(userInterfaceStyle: .dark)
  let appearances = UIImageAsset()
  appearances.register(emojiSquare(emoji, side: side, fill: UIColor(vespinHex: disc.light), edge: disc.edge.map { UIColor(vespinHex: $0) }), with: light)
  appearances.register(emojiSquare(emoji, side: side, fill: UIColor(vespinHex: disc.dark)), with: dark)
  return appearances.image(with: UITraitCollection.current)
}

private func markIcon(_ icon: MenuIconData) -> UIImage? {
  guard let name = icon.asset else { return nil }
  guard let side = icon.size, side > 0, let asset = UIImage(named: name),
        asset.size.width > 0, asset.size.height > 0 else {
    return UIImage(named: name)
  }
  let scale = min(side / asset.size.width, side / asset.size.height)
  let drawn = CGSize(width: asset.size.width * scale, height: asset.size.height * scale)
  let fitted = UIGraphicsImageRenderer(size: CGSize(width: side, height: side)).image { _ in
    asset.draw(in: CGRect(origin: CGPoint(x: (side - drawn.width) / 2, y: (side - drawn.height) / 2), size: drawn))
  }
  return fitted.withRenderingMode(asset.renderingMode == .alwaysTemplate ? .alwaysTemplate : .alwaysOriginal)
}

private func iconUIImage(_ icon: MenuIconData?) -> UIImage? {
  guard let icon else { return nil }
  switch icon.kind {
  case .glyph: return glyphIcon(icon)
  case .photo: return photoIcon(icon)
  case .mark: return markIcon(icon)
  case .emoji: return emojiIcon(icon)
  }
}

private func iconImage(_ icon: MenuIconData?) -> Image? {
  guard let icon else { return nil }
  switch icon.kind {
  case .glyph where icon.color == nil:
    return icon.asset.map { Image($0) } ?? icon.system.map { Image(systemName: $0) }
  case .mark where icon.size == nil:
    return icon.asset.map { Image($0) }
  default:
    return iconUIImage(icon).map { Image(uiImage: $0) }
  }
}

@ViewBuilder
private func nodeLabel(_ node: MenuNodeData) -> some View {
  let icon = iconImage(node.icon)
  if let detail = node.detail {
    Text(node.label)
    Text(detail)
    if let icon { icon }
  } else if let icon {
    Label { Text(node.label) } icon: { icon }
  } else {
    Text(node.label)
  }
}

private func menuNode(_ node: MenuNodeData, at place: [Int], press: @escaping PressPlace) -> AnyView {
  switch node.kind {
  case .act:
    let destructive = node.destructive == true
    return AnyView(
      Button(role: destructive ? .destructive : nil) {
        press(place)
      } label: {
        nodeLabel(node)
      }
      .tint(destructive ? nil : node.tint.map { Color(vespinHex: $0) })
      .disabled(node.disabled == true)
    )
  case .choice:
    let on = node.on == true
    return AnyView(
      Toggle(isOn: Binding(get: { on }, set: { _ in press(place) })) {
        nodeLabel(node)
      }
    )
  case .menu where node.look == .quickRow:
    let nodes = node.nodes ?? []
    return AnyView(
      ControlGroup {
        ForEach(Array(nodes.enumerated()), id: \.offset) { index, inner in
          menuNode(inner, at: place + [index], press: press)
        }
      }
      .controlGroupStyle(.palette)
      .menuActionDismissBehavior(.enabled)
    )
  case .menu:
    let nodes = node.nodes ?? []
    return AnyView(
      Menu {
        ForEach(Array(nodes.enumerated()), id: \.offset) { index, inner in
          menuNode(inner, at: place + [index], press: press)
        }
      } label: {
        nodeLabel(node)
      }
      .tint(node.tint.map { Color(vespinHex: $0) })
    )
  }
}

private struct RowMenuItems: View {
  let json: String
  let press: PressPlace
  var timesMenu = false

  var body: some View {
    let _ = timesMenu ? InputWatch.menuBuilt() : ()
    let tree = readTree(json, as: RowMenuData.self)
    if let title = tree?.title {
      Section(title) { groupItems(tree?.groups ?? []) }
    } else {
      groupItems(tree?.groups ?? [])
    }
  }

  private func groupItems(_ groups: [[MenuNodeData]]) -> some View {
    ForEach(Array(groups.enumerated()), id: \.offset) { group, nodes in
      if group > 0 { Divider() }
      ForEach(Array(nodes.enumerated()), id: \.offset) { index, node in
        menuNode(node, at: [group, index], press: press)
      }
    }
  }
}

private struct RowMenuPreview: View {
  let json: String

  var body: some View {
    let _ = InputWatch.menuBuilt()
    if let tree = readTree(json, as: RowMenuData.self)?.preview {
      PreviewCard(tree: tree, bordered: true).modifier(ReplayPrivateModifier())
    }
  }
}

private func menuElement(_ node: MenuNodeData, at place: [Int], press: @escaping PressPlace) -> UIMenuElement {
  let image = iconUIImage(node.icon)
  switch node.kind {
  case .act, .choice:
    let action = UIAction(title: node.label, subtitle: node.detail, image: image) { _ in press(place) }
    if node.destructive == true { action.attributes.insert(.destructive) }
    if node.disabled == true { action.attributes.insert(.disabled) }
    if node.kind == .choice { action.state = node.on == true ? .on : .off }
    return action
  case .menu:
    let nodes = (node.nodes ?? []).enumerated().map { index, inner in menuElement(inner, at: place + [index], press: press) }
    guard node.look == .quickRow else { return UIMenu(title: node.label, image: image, children: nodes) }
    return UIMenu(title: "", options: [.displayInline, .displayAsPalette], children: nodes)
  }
}

func treeUIMenu(_ json: String, press: @escaping ([Int]) -> Void) -> UIMenu? {
  guard let tree = readTree(json, as: RowMenuData.self), !tree.groups.isEmpty else { return nil }
  let groups = tree.groups.enumerated().map { group, nodes in
    UIMenu(options: .displayInline, children: nodes.enumerated().map { index, node in menuElement(node, at: [group, index], press: press) })
  }
  return UIMenu(title: tree.title ?? "", children: groups)
}

func treePreviewController(_ json: String) -> UIViewController? {
  guard let tree = readTree(json, as: RowMenuData.self)?.preview else { return nil }
  let controller = UIHostingController(rootView: PreviewCard(tree: tree, bordered: false).modifier(ReplayPrivateModifier()))
  if let heard = tree.heard?.said(at: Date()) {
    controller.view.isAccessibilityElement = true
    controller.view.accessibilityLabel = heard
  }
  controller.view.backgroundColor = .secondarySystemGroupedBackground
  controller.sizingOptions = .preferredContentSize
  controller.preferredContentSize = controller.sizeThatFits(
    in: CGSize(width: CGFloat(tree.width), height: .greatestFiniteMagnitude))
  return controller
}

func treeHasPreview(_ json: String) -> Bool {
  readTree(json, as: RowMenuData.self)?.preview != nil
}

private enum MenuMetric {
  static let row: CGFloat = 44
  static let detail: CGFloat = 16
  static let divider: CGFloat = 21
  static let chrome: CGFloat = 80
  static let leastShare: CGFloat = 0.5
  static let liftGrowth: CGFloat = 1.25
  static let stillRim: CGFloat = 8
}

@MainActor
private func roomBesideMenu(_ json: String, in window: UIWindow) -> CGFloat {
  let inside = window.bounds.inset(by: window.safeAreaInsets).height
  let groups = readTree(json, as: RowMenuData.self)?.groups ?? []
  let rows = groups.joined().reduce(CGFloat(0)) { sum, node in
    sum + MenuMetric.row + (node.detail == nil ? 0 : MenuMetric.detail)
  }
  let dividers = CGFloat(max(groups.count - 1, 0)) * MenuMetric.divider
  let menu = UIFontMetrics.default.scaledValue(for: rows + dividers + MenuMetric.chrome)
  return max(inside - menu, inside * MenuMetric.leastShare)
}

private struct HeldStill: View {
  let image: UIImage
  let edge: UIImage
  let size: CGSize

  var body: some View {
    Image(uiImage: image)
      .resizable()
      .padding(MenuMetric.stillRim)
      .background(Image(uiImage: edge).resizable())
      .frame(width: size.width, height: size.height)
      .accessibilityHidden(true)
      .modifier(ReplayPrivateModifier())
  }
}

@MainActor
private func heldStill(_ view: UIView, from drawn: UIView, within room: CGFloat) -> HeldStill? {
  guard view.bounds.height > 0 else { return nil }
  let place = view.convert(view.bounds, to: drawn)
  let rims = MenuMetric.stillRim * 2
  let scale = min(1, (room - rims) / place.height)
  let size = CGSize(width: place.width * scale, height: place.height * scale)
  let image = UIGraphicsImageRenderer(size: size).image { _ in
    drawn.drawHierarchy(
      in: CGRect(
        x: -place.minX * scale, y: -place.minY * scale,
        width: drawn.bounds.width * scale, height: drawn.bounds.height * scale),
      afterScreenUpdates: false)
  }
  let edgePixel = CGRect(x: image.size.width * image.scale / 2, y: image.scale, width: 1, height: 1).integral
  guard let edge = image.cgImage?.cropping(to: edgePixel) else { return nil }
  return HeldStill(
    image: image,
    edge: UIImage(cgImage: edge),
    size: CGSize(width: size.width + rims, height: size.height + rims))
}

@MainActor
func tallPreviewController(_ view: UIView, menu json: String) -> UIViewController? {
  guard let window = view.window else { return nil }
  let room = roomBesideMenu(json, in: window)
  guard view.bounds.height * MenuMetric.liftGrowth > room, let still = heldStill(view, from: view, within: room) else { return nil }
  let controller = UIHostingController(rootView: still)
  controller.view.backgroundColor = .clear
  controller.preferredContentSize = still.size
  return controller
}

@MainActor
private final class HeldPlace {
  weak var view: UIView?

  private var still: HeldStill?

  func take(menu json: String) -> HeldStill? {
    if let still { return still }
    guard let view, let window = view.window else { return nil }
    var drawn = view
    while let above = drawn.superview, !(above is UIScrollView) { drawn = above }
    still = heldStill(view, from: drawn, within: roomBesideMenu(json, in: window))
    return still
  }

  func letGo() {
    still = nil
  }
}

private struct HeldPlaceMark: UIViewRepresentable {
  let place: HeldPlace

  func makeUIView(context: Context) -> UIView {
    let view = UIView()
    view.isAccessibilityElement = false
    view.isUserInteractionEnabled = false
    return view
  }

  func updateUIView(_ view: UIView, context: Context) {
    place.view = view
  }
}

private struct HeldCardPreview: View {
  let json: String
  let place: HeldPlace

  var body: some View {
    place.take(menu: json).onDisappear { place.letGo() }
  }
}

private struct HeldCardMenu: ViewModifier {
  let json: String
  let card: Double
  let press: PressPlace

  @State private var place = HeldPlace()

  func body(content: Content) -> some View {
    content
      .background(HeldPlaceMark(place: place))
      .contentShape(.contextMenuPreview, RoundedRectangle(cornerRadius: card, style: .continuous))
      .contextMenu {
        RowMenuItems(json: json, press: press, timesMenu: true)
      } preview: {
        HeldCardPreview(json: json, place: place)
      }
  }
}

internal struct RowMenuModifier: ViewModifier, Record {
  static let name = "vespinRowMenu"

  @Field var menu: String = ""
  @Field var previewed: Bool = false
  @Field var card: Double = 0
  var eventDispatcher: EventDispatcher?

  init() {}

  init(from params: Dict, appContext: AppContext, eventDispatcher: EventDispatcher) throws {
    try self = .init(from: params, appContext: appContext)
    self.eventDispatcher = eventDispatcher
  }

  func body(content: Content) -> some View {
    let json = menu
    let dispatcher = eventDispatcher
    let press: PressPlace = { place in dispatcher?([Self.name: ["path": place]]) }
    if previewed {
      content.contextMenu {
        RowMenuItems(json: json, press: press, timesMenu: true)
      } preview: {
        RowMenuPreview(json: json)
      }
    } else if card > 0 {
      content.modifier(HeldCardMenu(json: json, card: card, press: press))
    } else {
      content.contextMenu {
        RowMenuItems(json: json, press: press, timesMenu: true)
      }
    }
  }
}

internal struct HeaderMenuModifier: ViewModifier, Record {
  static let name = "vespinHeaderMenu"

  @Field var menu: String = ""
  @Field var folds: Bool = false
  var eventDispatcher: EventDispatcher?

  init() {}

  init(from params: Dict, appContext: AppContext, eventDispatcher: EventDispatcher) throws {
    try self = .init(from: params, appContext: appContext)
    self.eventDispatcher = eventDispatcher
  }

  func body(content: Content) -> some View {
    let json = menu
    let dispatcher = eventDispatcher
    let press: PressPlace = { place in dispatcher?([Self.name: ["path": place]]) }
    if folds {
      Menu {
        RowMenuItems(json: json, press: press)
      } label: {
        content
      } primaryAction: {
        dispatcher?([Self.name: ["fold": true]])
      }
    } else {
      Menu {
        RowMenuItems(json: json, press: press)
      } label: {
        content
      }
    }
  }
}

internal struct RowSwipesModifier: ViewModifier, Record {
  static let name = "vespinRowSwipes"

  @Field var swipes: String = ""
  var eventDispatcher: EventDispatcher?

  init() {}

  init(from params: Dict, appContext: AppContext, eventDispatcher: EventDispatcher) throws {
    try self = .init(from: params, appContext: appContext)
    self.eventDispatcher = eventDispatcher
  }

  func body(content: Content) -> some View {
    let edges = readTree(swipes, as: [SwipeEdgeData].self) ?? []
    let dispatcher = eventDispatcher
    let press: PressPlace = { place in dispatcher?([Self.name: ["path": place]]) }
    content
      .modifier(SwipeEdge(edge: .trailing, place: 0, data: edges.first, press: press))
      .modifier(SwipeEdge(edge: .leading, place: 1, data: edges.count > 1 ? edges[1] : nil, press: press))
  }
}

private struct SwipeEdge: ViewModifier {
  let edge: HorizontalEdge
  let place: Int
  let data: SwipeEdgeData?
  let press: PressPlace

  func body(content: Content) -> some View {
    if let data, !data.nodes.isEmpty {
      content.swipeActions(edge: edge, allowsFullSwipe: data.full) {
        ForEach(Array(data.nodes.enumerated()), id: \.offset) { index, node in
          menuNode(node, at: [place, index], press: press)
        }
      }
    } else {
      content
    }
  }
}

private struct HeardAct {
  let name: String
  let place: [Int]
}

private func heardActs(_ groups: [[MenuNodeData]]) -> [HeardAct] {
  var named = Set<String>()
  var acts: [HeardAct] = []
  func walk(_ node: MenuNodeData, _ place: [Int]) {
    switch node.kind {
    case .act, .choice:
      guard node.disabled != true, let name = node.heard, named.insert(name).inserted else { return }
      acts.append(HeardAct(name: name, place: place))
    case .menu:
      for (index, inner) in (node.nodes ?? []).enumerated() { walk(inner, place + [index]) }
    }
  }
  for (group, nodes) in groups.enumerated() {
    for (index, node) in nodes.enumerated() { walk(node, [group, index]) }
  }
  return acts
}

private let heardActsAsked: Bool = {
  let defaults = UserDefaults.standard
  return defaults.bool(forKey: "logHeardActs") && defaults.string(forKey: "fixture") != nil
}()

internal struct RowHeardModifier: ViewModifier, Record {
  static let name = "vespinRowHeard"

  @Field var menu: String = ""
  var eventDispatcher: EventDispatcher?

  init() {}

  init(from params: Dict, appContext: AppContext, eventDispatcher: EventDispatcher) throws {
    try self = .init(from: params, appContext: appContext)
    self.eventDispatcher = eventDispatcher
  }

  func body(content: Content) -> some View {
    let dispatcher = eventDispatcher
    content.modifier(HeardActions(json: menu) { place in dispatcher?([Self.name: ["path": place]]) })
  }
}

private struct HeardActions: ViewModifier {
  let json: String
  let press: PressPlace
  @Environment(\.accessibilityVoiceOverEnabled) private var voiceOver
  @Environment(\.accessibilitySwitchControlEnabled) private var switchControl

  func body(content: Content) -> some View {
    let read = voiceOver || switchControl || GCKeyboard.coalesced != nil || heardActsAsked
    let acts = read ? heardActs(readTree(json, as: RowMenuData.self)?.groups ?? []) : []
    return content.accessibilityActions {
      ForEach(Array(acts.enumerated()).reversed(), id: \.offset) { _, act in
        Button(act.name) { press(act.place) }
      }
    }
  }
}

private enum PreviewNodeKind: String, Decodable {
  case column, row, wrap, pill, spacer, text, glyph, working, tile, face, rule
}

private struct PreviewNodeData: Decodable {
  let kind: PreviewNodeKind
  let align: String?
  let spacing: Double?
  let runSpacing: Double?
  let nodes: [PreviewNodeData]?
  let words: PreviewWords?
  let style: String?
  let weight: String?
  let ink: String?
  let fill: String?
  let paddingH: Double?
  let paddingV: Double?
  let lines: Int?
  let digits: Bool?
  let fixed: Bool?
  let asset: String?
  let system: String?
  let size: Double?
  let side: Double?
  let corner: Double?
  let mark: TileMark?
  let glyph: TileGlyph?
  let hue: String?
  let letter: String?
  let letterSize: Double?
  let letterInk: String?
  let picture: String?
  let edge: String?
  let dot: StatusDot?

  struct StatusDot: Decodable {
    let ink: String
    let size: Double
    let gap: Double
  }

  struct TileMark: Decodable {
    let asset: String
    let side: Double
  }

  struct TileGlyph: Decodable {
    let asset: String?
    let system: String?
    let size: Double
  }
}

private struct PreviewTreeData: Decodable {
  let width: Double
  let padding: Double
  let ground: String
  let root: PreviewNodeData
  let heard: PreviewWords?
}

private func previewTextStyle(_ name: String?) -> Font.TextStyle {
  switch name {
  case "largeTitle": .largeTitle
  case "title": .title
  case "title2": .title2
  case "title3": .title3
  case "headline": .headline
  case "subheadline": .subheadline
  case "callout": .callout
  case "footnote": .footnote
  case "caption": .caption
  case "caption2": .caption2
  default: .body
  }
}

private func previewWeight(_ name: String?) -> Font.Weight {
  switch name {
  case "medium": .medium
  case "semibold": .semibold
  case "bold": .bold
  default: .regular
  }
}

private func previewRowAlignment(_ name: String?) -> VerticalAlignment {
  switch name {
  case "top": .top
  case "firstTextBaseline": .firstTextBaseline
  default: .center
  }
}

private struct PreviewCard: View {
  let tree: PreviewTreeData
  let bordered: Bool

  var body: some View {
    PreviewNode(node: tree.root)
      .padding(tree.padding)
      .frame(width: tree.width, alignment: .topLeading)
      .background(Color(uiColor: .secondarySystemGroupedBackground))
      .overlay {
        if bordered {
          ContainerRelativeShape()
            .strokeBorder(Color(uiColor: .separator), lineWidth: 0.5)
        }
      }
  }
}

private struct PreviewNode: View {
  let node: PreviewNodeData

  var body: some View {
    switch node.kind {
    case .column:
      VStack(alignment: .leading, spacing: node.spacing.map { CGFloat($0) }) { children }
    case .row:
      HStack(alignment: previewRowAlignment(node.align), spacing: node.spacing.map { CGFloat($0) }) {
        children
      }
    case .wrap:
      let gap = CGFloat(node.spacing ?? 0)
      PreviewWrapLayout(spacing: gap, runSpacing: CGFloat(node.runSpacing ?? Double(gap))) {
        children
      }
    case .pill:
      pill
    case .spacer:
      Spacer(minLength: CGFloat(node.spacing ?? 4))
    case .text:
      words
    case .glyph:
      glyph
    case .working:
      PreviewWorkingMark(node: node)
    case .tile:
      tile
    case .face:
      PreviewFace(node: node)
    case .rule:
      Divider().foregroundStyle(Color(vespinHex: node.ink ?? ""))
    }
  }

  private var children: some View {
    ForEach(Array((node.nodes ?? []).enumerated()), id: \.offset) { _, child in
      AnyView(PreviewNode(node: child))
    }
  }

  @ViewBuilder
  private var words: some View {
    let text = Text(node.words?.said(at: Date()) ?? "")
      .font(Font.system(previewTextStyle(node.style)).weight(previewWeight(node.weight)))
    let digits = node.digits == true ? text.monospacedDigit() : text
    let drawn = digits
      .foregroundStyle(Color(vespinHex: node.ink ?? ""))
      .lineLimit(node.lines)
    if node.fixed == true {
      drawn.fixedSize()
    } else {
      drawn
    }
  }

  @ViewBuilder
  private var glyph: some View {
    let image = node.asset.map { Image($0) } ?? Image(systemName: node.system ?? "")
    let drawn = image
      .font(node.style != nil ? Font.system(previewTextStyle(node.style)) : Font.system(size: CGFloat(node.size ?? 24)))
      .foregroundStyle(Color(vespinHex: node.ink ?? ""))
      .accessibilityHidden(true)
    if let dot = node.dot {
      drawn.modifier(
        CornerDot(color: Color(vespinHex: dot.ink), size: CGFloat(dot.size), gap: CGFloat(dot.gap), bottom: true))
    } else {
      drawn
    }
  }

  private var pill: some View {
    let shape = RoundedRectangle(cornerRadius: CGFloat(node.corner ?? 999), style: .continuous)
    return HStack(alignment: .center, spacing: node.spacing.map { CGFloat($0) }) {
      children
    }
    .padding(.horizontal, CGFloat(node.paddingH ?? 0))
    .padding(.vertical, CGFloat(node.paddingV ?? 0))
    .background(shape.fill(Color(vespinHex: node.fill ?? "")))
    .overlay {
      if let edge = node.edge {
        shape.strokeBorder(Color(vespinHex: edge), lineWidth: 0.5)
      }
    }
  }

  private var tile: some View {
    let size = CGFloat(node.size ?? 0)
    let ink = Color(vespinHex: node.ink ?? "")
    return ZStack {
      if let mark = node.mark {
        Image(mark.asset)
          .resizable()
          .frame(width: CGFloat(mark.side), height: CGFloat(mark.side))
          .foregroundStyle(ink)
      } else if let glyph = node.glyph {
        (glyph.asset.map { Image($0) } ?? Image(systemName: glyph.system ?? ""))
          .font(.system(size: CGFloat(glyph.size)))
          .foregroundStyle(ink)
      }
    }
    .frame(width: size, height: size)
    .accessibilityHidden(true)
  }
}

private struct PreviewFace: View {
  let node: PreviewNodeData

  var body: some View {
    let size = CGFloat(node.size ?? 0)
    let corner = CGFloat(node.corner ?? 0)
    ZStack {
      if let picture = node.picture, let url = URL(string: picture) {
        AsyncImage(url: url) { phase in
          switch phase {
          case .success(let image):
            image
              .resizable()
              .scaledToFill()
              .frame(width: size, height: size)
              .clipShape(RoundedRectangle(cornerRadius: corner))
          case .failure:
            letter
          default:
            Color.clear
          }
        }
      } else {
        letter
      }
    }
    .frame(width: size, height: size)
    .accessibilityHidden(true)
  }

  private var letter: some View {
    ZStack {
      RoundedRectangle(cornerRadius: CGFloat(node.corner ?? 0))
        .foregroundStyle(Color(vespinHex: node.hue ?? ""))
      if let edge = node.edge {
        RoundedRectangle(cornerRadius: CGFloat(node.corner ?? 0))
          .strokeBorder(Color(vespinHex: edge), lineWidth: 0.5)
      }
      Text(node.letter ?? "")
        .font(.system(size: CGFloat(node.letterSize ?? 0), weight: .semibold, design: .rounded))
        .foregroundStyle(Color(vespinHex: node.letterInk ?? ""))
    }
  }
}

private struct PreviewWrapLayout: Layout {
  let spacing: CGFloat
  let runSpacing: CGFloat

  func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
    let limit = proposal.width ?? .infinity
    var x: CGFloat = 0
    var y: CGFloat = 0
    var rowHeight: CGFloat = 0
    var maxWidth: CGFloat = 0

    for subview in subviews {
      let size = subview.sizeThatFits(
        ProposedViewSize(width: limit.isFinite ? limit : nil, height: nil)
      )
      if x > 0 && x + spacing + size.width > limit {
        x = 0
        y += rowHeight + runSpacing
        rowHeight = 0
      }
      let placedX = x > 0 ? x + spacing : 0
      x = placedX + size.width
      rowHeight = max(rowHeight, size.height)
      maxWidth = max(maxWidth, x)
    }
    return CGSize(width: limit.isFinite ? limit : maxWidth, height: y + rowHeight)
  }

  func placeSubviews(
    in bounds: CGRect,
    proposal: ProposedViewSize,
    subviews: Subviews,
    cache: inout ()
  ) {
    let limit = bounds.width
    var x: CGFloat = 0
    var y: CGFloat = 0
    var rowHeight: CGFloat = 0
    var rowItems: [(LayoutSubview, CGSize, CGFloat)] = []

    func flush() {
      for (subview, size, itemX) in rowItems {
        let itemY = bounds.minY + y + (rowHeight - size.height) / 2
        subview.place(
          at: CGPoint(x: bounds.minX + itemX, y: itemY),
          proposal: ProposedViewSize(width: size.width, height: size.height)
        )
      }
      rowItems.removeAll(keepingCapacity: true)
    }

    for subview in subviews {
      let size = subview.sizeThatFits(ProposedViewSize(width: limit, height: nil))
      if x > 0 && x + spacing + size.width > limit {
        flush()
        x = 0
        y += rowHeight + runSpacing
        rowHeight = 0
      }
      let placedX = x > 0 ? x + spacing : 0
      rowItems.append((subview, size, placedX))
      x = placedX + size.width
      rowHeight = max(rowHeight, size.height)
    }
    flush()
  }
}

private struct PreviewWorkingMark: View {
  let node: PreviewNodeData

  var body: some View {
    let side = CGFloat(node.side ?? 0)
    return WorkingBreathMark()
      .frame(width: side, height: side)
      .foregroundStyle(Color(vespinHex: node.ink ?? ""))
      .accessibilityHidden(true)
  }
}
