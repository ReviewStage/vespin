import Combine
import SwiftUI
import UIKit
import os

let offerSignposter = OSSignposter(subsystem: "dev.vespin.ios", category: "MentionList")

struct OfferGlyphData: Decodable, Equatable {
  let asset: String?
  let system: String?
}

struct OfferMarkData: Decodable, Equatable {
  let kind: String
  let asset: String?
  let system: String?
  let ink: String?
  let size: Double?
  let corner: Double?
  let well: String?
  let mark: TileMark?
  let glyph: TileGlyph?
  let hue: String?
  let letter: String?
  let letterSize: Double?
  let letterInk: String?
  let picture: String?
  let edge: String?
  let original: Bool?
  let dot: StatusDot?

  struct StatusDot: Decodable, Equatable {
    let ink: String
    let size: Double
    let gap: Double
  }

  struct TileMark: Decodable, Equatable {
    let asset: String
    let side: Double
  }

  struct TileGlyph: Decodable, Equatable {
    let asset: String?
    let system: String?
    let size: Double
  }
}

struct OfferRowData: Decodable, Equatable {
  let id: String
  let title: String
  let detail: String?
  let opens: Bool
  let mark: OfferMarkData
  let owner: OfferMarkData?
  let heard: String?
  let leading: Bool?
}

struct OfferGroupData: Decodable, Equatable {
  let title: String?
  let rows: [OfferRowData]
}

struct OfferCrumbData: Decodable, Equatable {
  let title: String
  let mark: OfferMarkData
}

struct OfferInksData: Decodable, Equatable {
  let text: String
  let muted: String
  let selected: String
}

struct OfferTreeData: Decodable, Equatable {
  let sigil: String
  let query: String
  let groups: [OfferGroupData]
  let crumb: OfferCrumbData?
  let empty: String?
  let chevron: OfferGlyphData
  let back: OfferGlyphData
  let inks: OfferInksData

  var rowCount: Int { groups.reduce(0) { $0 + $1.rows.count } }

  var blank: Bool { rowCount == 0 && empty == nil && crumb == nil }

  func place(_ flat: Int) -> (group: Int, row: Int)? {
    var left = flat
    for (group, each) in groups.enumerated() {
      if left < each.rows.count { return (group, left) }
      left -= each.rows.count
    }
    return nil
  }

  func flat(group: Int, row: Int) -> Int {
    groups.prefix(group).reduce(0) { $0 + $1.rows.count } + row
  }

  func find(_ id: String) -> (group: Int, row: Int)? {
    for (group, each) in groups.enumerated() {
      if let row = each.rows.firstIndex(where: { $0.id == id }) { return (group, row) }
    }
    return nil
  }

  func pastFirstWord() -> OfferTreeData {
    let kept = groups.compactMap { group -> OfferGroupData? in
      let rows = group.rows.filter { $0.leading != true }
      return rows.isEmpty ? nil : OfferGroupData(title: group.title, rows: rows)
    }
    guard kept != groups else { return self }
    let headed = kept.count == 1 ? [OfferGroupData(title: nil, rows: kept[0].rows)] : kept

    return OfferTreeData(
      sigil: sigil, query: query, groups: headed, crumb: crumb, empty: empty,
      chevron: chevron, back: back, inks: inks
    )
  }
}

func readOfferTree(_ json: String?) -> OfferTreeData? {
  guard let json, !json.isEmpty, let data = json.data(using: .utf8) else { return nil }
  return try? JSONDecoder().decode(OfferTreeData.self, from: data)
}

struct OfferBaresData: Decodable, Equatable {
  let mention: OfferTreeData?
  let skill: OfferTreeData?

  func tree(for sigil: String) -> OfferTreeData? {
    switch sigil {
    case OfferSigil.mention: return mention
    case OfferSigil.skill: return skill
    default: return nil
    }
  }
}

enum OfferSigil {
  static let mention = "@"
  static let skill = "/"
}

func readOfferBares(_ json: String?) -> OfferBaresData? {
  guard let json, !json.isEmpty, let data = json.data(using: .utf8),
    let bares = try? JSONDecoder().decode(OfferBaresData.self, from: data),
    bares.mention != nil || bares.skill != nil
  else { return nil }
  return bares
}

final class OfferModel: ObservableObject {
  @Published var tree: OfferTreeData?
  @Published var chosen: Int?
  @Published var contentHeight: CGFloat = 0
  var onPick: ((Int, Int) -> Void)?
  var onBack: (() -> Void)?
}

private func offerColor(_ hex: String?) -> Color {
  guard let hex else { return .clear }
  let digits = hex.hasPrefix("#") ? String(hex.dropFirst()) : hex
  guard digits.count == 6 || digits.count == 8, let value = UInt64(digits, radix: 16) else { return .clear }
  let rgba = digits.count == 8 ? value : (value << 8) | 0xff
  return Color(
    .sRGB,
    red: Double((rgba >> 24) & 0xff) / 255,
    green: Double((rgba >> 16) & 0xff) / 255,
    blue: Double((rgba >> 8) & 0xff) / 255,
    opacity: Double(rgba & 0xff) / 255
  )
}

private func offerImage(asset: String?, system: String?) -> Image {
  if let asset { return Image(asset) }
  return Image(systemName: system ?? "")
}

private struct OfferMark: View {
  let mark: OfferMarkData

  var body: some View {
    let size = CGFloat(mark.size ?? 16)
    Group {
      switch mark.kind {
      case "tile":
        ZStack {
          RoundedRectangle(cornerRadius: CGFloat(mark.corner ?? 0)).foregroundStyle(offerColor(mark.well))
          if let tile = mark.mark {
            Image(tile.asset)
              .resizable()
              .frame(width: CGFloat(tile.side), height: CGFloat(tile.side))
              .foregroundStyle(offerColor(mark.ink))
          } else if let glyph = mark.glyph {
            offerImage(asset: glyph.asset, system: glyph.system)
              .font(.system(size: CGFloat(glyph.size)))
              .foregroundStyle(offerColor(mark.ink))
          }
        }
      case "face":
        OfferFace(mark: mark, size: size)
      case "glyph" where mark.original == true:
        Image(mark.asset ?? "")
          .resizable()
          .scaledToFit()
          .foregroundStyle(offerColor(mark.ink))
      default:
        offerImage(asset: mark.asset, system: mark.system)
          .font(.system(size: size))
          .foregroundStyle(offerColor(mark.ink))
      }
    }
    .frame(width: size, height: size)
    .modifier(OfferStatusDot(dot: mark.dot))
    .accessibilityHidden(true)
  }
}

private struct OfferStatusDot: ViewModifier {
  let dot: OfferMarkData.StatusDot?

  @ViewBuilder
  func body(content: Content) -> some View {
    if let dot {
      let size = CGFloat(dot.size)
      content
        .mask { OfferDotHole(dot: size, gap: CGFloat(dot.gap)).fill(style: FillStyle(eoFill: true)) }
        .overlay(alignment: .bottomTrailing) {
          Circle().fill(offerColor(dot.ink)).frame(width: size, height: size)
        }
    } else {
      content
    }
  }
}

private struct OfferDotHole: Shape {
  let dot: CGFloat
  let gap: CGFloat

  func path(in rect: CGRect) -> Path {
    var path = Path(rect)
    let corner = CGRect(x: rect.maxX - dot, y: rect.maxY - dot, width: dot, height: dot)
    path.addEllipse(in: corner.insetBy(dx: -gap, dy: -gap))
    return path
  }
}

private struct OfferFace: View {
  let mark: OfferMarkData
  let size: CGFloat

  private var corner: CGFloat {
    CGFloat(mark.corner ?? Double(size / 2))
  }

  var body: some View {
    if let picture = mark.picture, let decoded = dataURIImage(picture) {
      Image(uiImage: decoded)
        .resizable()
        .scaledToFill()
        .frame(width: size, height: size)
        .clipShape(RoundedRectangle(cornerRadius: corner, style: .continuous))
    } else if let picture = mark.picture, let url = URL(string: picture) {
      AsyncImage(url: url) { phase in
        switch phase {
        case .success(let image):
          image
            .resizable()
            .scaledToFill()
            .frame(width: size, height: size)
            .clipShape(RoundedRectangle(cornerRadius: corner, style: .continuous))
        case .failure:
          letter
        default:
          letter
        }
      }
    } else {
      letter
    }
  }

  private var letter: some View {
    ZStack {
      RoundedRectangle(cornerRadius: corner, style: .continuous)
        .foregroundStyle(offerColor(mark.hue))
      if let edge = mark.edge {
        RoundedRectangle(cornerRadius: corner, style: .continuous)
          .strokeBorder(offerColor(edge), lineWidth: 0.5)
      }
      Text(mark.letter ?? "")
        .font(.system(size: CGFloat(mark.letterSize ?? 0), weight: .semibold, design: .rounded))
        .foregroundStyle(offerColor(mark.letterInk))
    }
  }
}

private let widenWords = "All kinds"

private let markColumn: CGFloat = 18

private let rowInsets = EdgeInsets(top: 5, leading: 12, bottom: 5, trailing: 12)

private let crumbInsets = EdgeInsets(top: 7, leading: 12, bottom: 7, trailing: 12)

private let headerInsets = EdgeInsets(top: 6, leading: 12, bottom: 2, trailing: 12)

private let emptyInsets = EdgeInsets(top: 8, leading: 12, bottom: 8, trailing: 12)

private let minRowHeight: CGFloat = 34

private let minHeaderHeight: CGFloat = 22

struct OfferListView: View {
  @ObservedObject var model: OfferModel
  @Environment(\.dynamicTypeSize) private var typeSize

  var body: some View {
    if let tree = model.tree {
      ScrollViewReader { proxy in
        List {
          if let crumb = tree.crumb {
            Section { back(tree, crumb) }
          }
          if tree.groups.isEmpty, let empty = tree.empty {
            Text(empty)
              .font(.footnote)
              .foregroundStyle(offerColor(tree.inks.muted))
              .listRowInsets(emptyInsets)
              .listRowSeparator(.hidden)
              .listRowBackground(Color.clear)
          }
          ForEach(Array(tree.groups.enumerated()), id: \.offset) { group, each in
            Section {
              ForEach(Array(each.rows.enumerated()), id: \.offset) { row, item in
                line(tree, item, group: group, row: row)
              }
            } header: {
              if let title = each.title {
                Text(title)
                  .font(.caption.weight(.semibold))
                  .foregroundStyle(offerColor(tree.inks.muted))
                  .textCase(nil)
                  .listRowInsets(headerInsets)
              }
            }
          }
        }
        .listStyle(.plain)
        .listSectionSpacing(4)
        .environment(\.defaultMinListRowHeight, minRowHeight)
        .environment(\.defaultMinListHeaderHeight, minHeaderHeight)
        .scrollContentBackground(.hidden)
        .scrollDismissesKeyboard(.never)
        .onScrollGeometryChange(for: CGFloat.self) { geometry in
          geometry.contentSize.height
        } action: { _, height in
          model.contentHeight = height
        }
        .onChange(of: model.chosen) { _, chosen in
          if let chosen { proxy.scrollTo(chosen, anchor: .center) }
        }
      }
    }
  }

  private func back(_ tree: OfferTreeData, _ crumb: OfferCrumbData) -> some View {
    Button {
      model.onBack?()
    } label: {
      HStack(spacing: 6) {
        offerImage(asset: tree.back.asset, system: tree.back.system)
          .font(.caption.weight(.semibold))
          .foregroundStyle(offerColor(tree.inks.muted))
        OfferMark(mark: crumb.mark)
        Text(crumb.title)
          .font(.subheadline.weight(.semibold))
          .foregroundStyle(offerColor(tree.inks.text))
          .lineLimit(1)
      }
    }
    .listRowInsets(crumbInsets)
    .listRowSeparator(.visible, edges: .bottom)
    .listRowBackground(Color.clear)
    .accessibilityLabel(widenWords)
    .accessibilityHint(crumb.title)
  }

  private func line(_ tree: OfferTreeData, _ item: OfferRowData, group: Int, row: Int) -> some View {
    let flat = tree.flat(group: group, row: row)
    let lines = typeSize.isAccessibilitySize ? nil : 1
    return Button {
      model.onPick?(group, row)
    } label: {
      HStack(spacing: 8) {
        OfferMark(mark: item.mark).frame(width: markColumn)
        VStack(alignment: .leading, spacing: 0) {
          HStack(spacing: 4) {
            if let owner = item.owner { OfferMark(mark: owner) }
            Text(item.title)
              .font(.subheadline)
              .foregroundStyle(offerColor(tree.inks.text))
              .lineLimit(lines)
          }
          if let detail = item.detail {
            Text(detail)
              .font(.caption)
              .foregroundStyle(offerColor(tree.inks.muted))
              .lineLimit(lines)
          }
        }
        if item.opens {
          Spacer()
          offerImage(asset: tree.chevron.asset, system: tree.chevron.system)
            .font(.caption2.weight(.semibold))
            .foregroundStyle(offerColor(tree.inks.muted))
            .accessibilityHidden(true)
        }
      }
    }
    .id(flat)
    .listRowInsets(rowInsets)
    .listRowSeparator(.hidden)
    .listRowBackground(model.chosen == flat ? offerColor(tree.inks.selected) : Color.clear)
    .accessibilityLabel(item.title)
    .accessibilityValue(item.heard ?? "")
  }
}

private let offerMost: CGFloat = 320

private let offerLeast: CGFloat = 100

private let offerClear: CGFloat = 64

private let offerUnderClear: CGFloat = 12

private let offerWidest: CGFloat = 420

private let offerMargin: CGFloat = 16

final class KeyboardWatch {
  static let shared = KeyboardWatch()

  private(set) var frame: CGRect?

  private init() {
    NotificationCenter.default.addObserver(
      forName: UIResponder.keyboardWillChangeFrameNotification, object: nil, queue: .main
    ) { [weak self] note in
      self?.frame = note.userInfo?[UIResponder.keyboardFrameEndUserInfoKey] as? CGRect
    }
  }
}

final class OfferController: NSObject, UIPopoverPresentationControllerDelegate {
  let model = OfferModel()
  var onLetGo: (() -> Void)?
  private weak var anchor: UIView?
  private var heightKept: AnyCancellable?
  private var under = false

  private lazy var host: UIHostingController<OfferListView> = {
    let host = UIHostingController(rootView: OfferListView(model: model))
    host.view.backgroundColor = .clear
    return host
  }()

  private var wanted = false

  private var closing = false

  private var opening: OSSignpostIntervalState?

  private var frameWatch: CADisplayLink?

  private var rowsLaid = false

  private var stoodOnce = false

  var shown: Bool { wanted }

  override init() {
    super.init()
    heightKept = model.$contentHeight.dropFirst().sink { [weak self] _ in
      DispatchQueue.main.async { self?.fit() }
    }
  }

  func prepare() {
    _ = host.view
  }

  func beginOpening() {
    guard !wanted else { return }
    if opening != nil { endOpening(drawn: false) }
    let warmth = stoodOnce ? "warm" : "cold"
    opening = offerSignposter.beginInterval("AtToList", id: offerSignposter.makeSignpostID(), "\(warmth, privacy: .public)")
  }

  func cancelOpening() {
    guard opening != nil, !wanted else { return }
    endOpening(drawn: false)
  }

  func show(over field: UIView) {
    guard !wanted else { return }
    wanted = true
    anchor = field
    guard !closing else { return }
    present()
  }

  private func present() {
    guard let field = anchor, let presenter = viewController(holding: field), presenter.presentedViewController == nil else {
      wanted = false
      if opening != nil { endOpening(drawn: false) }
      return
    }
    host.modalPresentationStyle = .popover
    guard let popover = host.popoverPresentationController else {
      wanted = false
      if opening != nil { endOpening(drawn: false) }
      return
    }
    popover.sourceView = field
    popover.sourceRect = field.bounds
    under = standsUnder(field)
    popover.permittedArrowDirections = under ? [.up] : [.down]
    popover.delegate = self
    popover.passthroughViews = [presenter.view]
    fit()
    presenter.present(host, animated: true)
    stoodOnce = true
    watchFirstFrame()
  }

  private func watchFirstFrame() {
    guard opening != nil, frameWatch == nil else { return }
    rowsLaid = false
    let link = CADisplayLink(target: self, selector: #selector(frameTicked))
    link.add(to: .main, forMode: .common)
    frameWatch = link
  }

  @objc private func frameTicked() {
    guard rowsLaid else {
      rowsLaid = host.view.window != nil && host.view.bounds.height > 0 && model.contentHeight > 0
      return
    }
    endOpening(drawn: true)
  }

  private func endOpening(drawn: Bool) {
    frameWatch?.invalidate()
    frameWatch = nil
    guard let opening else { return }
    if drawn {
      offerSignposter.endInterval("AtToList", opening, "drawn")
    } else {
      offerSignposter.endInterval("AtToList", opening, "let go")
    }
    self.opening = nil
  }

  func hide() {
    guard wanted else { return }
    wanted = false
    if opening != nil { endOpening(drawn: false) }
    guard !closing, host.presentingViewController != nil else { return }
    closing = true
    host.dismiss(animated: true) { [weak self] in
      guard let self else { return }
      self.closing = false
      if self.wanted { self.present() }
    }
  }

  private func fit() {
    guard let anchor, let window = anchor.window else { return }
    let wide = min(offerWidest, window.bounds.width - 2 * offerMargin)
    let room = min(offerMost, max(offerLeast, under ? roomUnder(anchor, in: window) : roomOver(anchor, in: window)))
    let rows = CGFloat(model.tree?.rowCount ?? 0)
    let guessed =
      rows * 38
      + CGFloat(model.tree?.groups.count ?? 0) * 24
      + (model.tree?.crumb != nil ? 36 : 0)
    let tall = model.contentHeight > 0 ? model.contentHeight : guessed
    host.preferredContentSize = CGSize(width: wide, height: min(room, max(tall, 44)))
  }

  private func roomOver(_ field: UIView, in window: UIWindow) -> CGFloat {
    field.convert(field.bounds, to: window).minY - window.safeAreaInsets.top - offerClear
  }

  private func roomUnder(_ field: UIView, in window: UIWindow) -> CGFloat {
    let floor = KeyboardWatch.shared.frame.map { window.convert($0, from: window.screen.coordinateSpace).minY }
      ?? window.bounds.height - window.safeAreaInsets.bottom
    return min(floor, window.bounds.height) - field.convert(field.bounds, to: window).maxY - offerUnderClear
  }

  private func standsUnder(_ field: UIView) -> Bool {
    guard let window = field.window else { return false }
    let over = roomOver(field, in: window)
    return over < offerMost && roomUnder(field, in: window) > over
  }

  private func viewController(holding view: UIView) -> UIViewController? {
    var responder: UIResponder? = view
    while let next = responder?.next {
      if let controller = next as? UIViewController { return controller }
      responder = next
    }
    return nil
  }

  func adaptivePresentationStyle(for controller: UIPresentationController, traitCollection: UITraitCollection) -> UIModalPresentationStyle {
    .none
  }

  func presentationControllerDidDismiss(_ presentationController: UIPresentationController) {
    wanted = false
    onLetGo?()
  }
}

struct BareOfferItemData: Decodable, Equatable, Identifiable {
  let id: String
  let title: String
  let mark: OfferMarkData
}

struct BareOfferData: Decodable, Equatable {
  let items: [BareOfferItemData]
  let ink: String
}

func readBareOffer(_ json: String?) -> BareOfferData? {
  guard let json, !json.isEmpty, let data = json.data(using: .utf8),
    let offer = try? JSONDecoder().decode(BareOfferData.self, from: data),
    !offer.items.isEmpty
  else { return nil }
  return offer
}

final class BareOfferModel: ObservableObject {
  @Published var offer: BareOfferData?
  var onPick: ((String) -> Void)?
}

private let bareShadowPad: CGFloat = 6

private let bareEdgeMargin: CGFloat = 10

private let bareLineGap: CGFloat = 2

struct BareOfferView: View {
  @ObservedObject var model: BareOfferModel

  var body: some View {
    if let offer = model.offer, !offer.items.isEmpty {
      ViewThatFits(in: .horizontal) {
        row(offer)
        ScrollView(.horizontal, showsIndicators: false) {
          row(offer)
        }
        .scrollBounceBehavior(.basedOnSize, axes: .horizontal)
      }
      .fixedSize(horizontal: false, vertical: true)
    }
  }

  private func row(_ offer: BareOfferData) -> some View {
    HStack(spacing: 8) {
      ForEach(offer.items) { item in
        Button {
          model.onPick?(item.id)
        } label: {
          HStack(spacing: 6) {
            OfferMark(mark: item.mark)
            Text(item.title)
              .font(.subheadline.weight(.medium))
              .foregroundStyle(offerColor(offer.ink))
              .lineLimit(1)
          }
        }
        .buttonStyle(.glass)
        .tint(offerColor(offer.ink))
        .accessibilityLabel(item.title)
        .accessibilityHint("Mention")
        .accessibilityIdentifier("bare-mention-suggestion")
      }
    }
    .padding(bareShadowPad)
  }
}

final class BareOfferController {
  let model = BareOfferModel()
  private var shown = false

  private lazy var host: UIHostingController<BareOfferView> = {
    let controller = UIHostingController(rootView: BareOfferView(model: model))
    controller.view.backgroundColor = .clear
    controller.safeAreaRegions = []
    controller.sizingOptions = .intrinsicContentSize
    return controller
  }()

  func show(_ offer: BareOfferData, above rectInWindow: CGRect, in window: UIWindow) {
    let changed = model.offer != offer
    if changed {
      model.offer = offer
    }
    if host.view.superview !== window {
      window.addSubview(host.view)
    }
    window.bringSubviewToFront(host.view)
    host.view.layoutIfNeeded()
    let maxWidth = max(window.bounds.width - 2 * bareEdgeMargin, 120)
    let measured = host.sizeThatFits(in: CGSize(width: maxWidth, height: 120))
    let width = min(ceil(measured.width), maxWidth)
    let height = max(ceil(measured.height), 44)
    let minX = bareEdgeMargin
    let maxX = max(minX, window.bounds.width - width - bareEdgeMargin)
    let x = min(max(rectInWindow.minX - bareShadowPad, minX), maxX)
    let minY = window.safeAreaInsets.top + 8
    let y = max(minY, rectInWindow.minY - height - bareLineGap)
    host.view.frame = CGRect(x: x, y: y, width: width, height: height)

    if !shown {
      shown = true
      if UIAccessibility.isReduceMotionEnabled {
        host.view.alpha = 1
      } else {
        host.view.alpha = 0
        UIView.animate(withDuration: 0.14) { [weak self] in
          self?.host.view.alpha = 1
        }
      }
    }
  }

  func hide() {
    guard shown || host.view.superview != nil || model.offer != nil else { return }
    shown = false
    model.offer = nil
    host.view.removeFromSuperview()
  }
}
