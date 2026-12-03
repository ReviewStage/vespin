// NativeInteractionsModule.swift -- the SwiftUI modifiers @expo/ui lacks, registered with its modifier registry so `@repo/ui-native` can hand them to any view: the keyboard focus's ring left off a list's row, a mark inked as its row's selection is prominent or not, a bar's subtitle under its title, some of its words in colors of their own, and a picture before it, a column's or a stack screen's, the latter's title standing at the bar's leading edge where asked, a list handed to the stack's bar so its large title collapses as it scrolls and its standing search field stands over the scroll edge, a list's rows set in from its sides while it keeps its width, a list's least row height, a list's rows held still on the screen as rows land above them, a list keeping the field holding the keyboard over it as the field's row grows, a list's rows scrolled clear of a search field floating on the keyboard, a row dragged out as its link, pictures dropped from Photos or Files, a link dropped on a place, and a row's long press menu, preview, swipes, and VoiceOver Actions and a section header's menu built from data (`RowMenu.swift`); a row's time said and moved on natively (`RowTime.swift`); when touches land and lift and how long a row's menu took to be built, for JavaScript to time its lag behind the finger (`InputWatch.swift`); a view of React Native views a long press opens UIKit's own menu on, such as a mention's chip, lifting a preview of its own where its tree holds one (`ContextMenuView.swift`); a zero-size view among React Native views hosted in SwiftUI through which a scroll around them cancels their presses (`ScrollCancelsPressesView`); and lowering the keyboard whatever field holds it.
//
// Each modifier is a `Record` built from the parameters JavaScript gives
// (`packages/ui-native/src/interactions.ts`), as @expo/ui's own are, and one
// that answers sends its event under its own type's name, which is how
// @expo/ui hands a modifier's event to the listener given beside it. A view
// handed a modifier this build does not register draws as it would without
// it, so the JavaScript stands whether or not this module is built in.

import ExpoModulesCore
import ExpoUI
import SwiftUI
import UIKit
import UniformTypeIdentifiers

/// The names the modifiers are registered under, which `interactions.ts` names too.
private enum ModifierName {
  static let cellFocusRingOff = "vespinCellFocusRingOff"
  static let prominentInk = "vespinProminentInk"
  static let fillOffProminence = "vespinFillOffProminence"
  static let columnSubtitle = "vespinColumnSubtitle"
  static let stackSubtitle = "vespinStackSubtitle"
  static let stackScrollEdge = "vespinStackScrollEdge"
  static let sideMargins = "vespinSideMargins"
  static let rowMinHeight = "vespinRowMinHeight"
  static let holdsPlace = "vespinHoldsPlace"
  static let floatingFieldRoom = "vespinFloatingFieldRoom"
  static let keepsFieldInView = "vespinKeepsFieldInView"
  static let dragLink = "vespinDragLink"
  static let dropPictures = "vespinDropPictures"
  static let dropLink = "vespinDropLink"
  static let rowMenu = RowMenuModifier.name
  static let rowSwipes = RowSwipesModifier.name
  static let rowHeard = RowHeardModifier.name
  static let headerMenu = HeaderMenuModifier.name
  static let rowTime = RowTimeModifier.name
  static let all = [
    cellFocusRingOff, prominentInk, fillOffProminence, columnSubtitle, stackSubtitle, stackScrollEdge, sideMargins, rowMinHeight, holdsPlace,
    floatingFieldRoom, keepsFieldInView, dragLink, dropPictures, dropLink, rowMenu, rowSwipes, rowHeard, headerMenu, rowTime,
  ]
}

/// How a dropped picture is kept for JavaScript to read: a JPEG at the quality the photo picker reads one at (`use-attached-pictures.ts`).
private let droppedPictureQuality: CGFloat = 0.7

public final class NativeInteractionsModule: Module {
  public func definition() -> ModuleDefinition {
    Name("NativeInteractions")

    // A tap's lifting and a row's menu being built, timed by the touch watch on every window (`InputWatch.swift`).
    Events(InputWatch.tappedEvent, InputWatch.menuShownEvent)

    // Note that the modifiers are registered as the module is made, before any view draws, as the registry asks, and the touch watch stands on the windows from then on.
    OnCreate {
      InputWatch.module = self
      InputWatch.start()
      SettledKeyboard.start()
      EditingField.start()
      ViewModifierRegistry.register(ModifierName.cellFocusRingOff) { params, appContext, _ in
        return try CellFocusRingOffModifier(from: params, appContext: appContext)
      }
      ViewModifierRegistry.register(ModifierName.prominentInk) { params, appContext, _ in
        return try ProminentInkModifier(from: params, appContext: appContext)
      }
      ViewModifierRegistry.register(ModifierName.fillOffProminence) { params, appContext, _ in
        return try FillOffProminenceModifier(from: params, appContext: appContext)
      }
      ViewModifierRegistry.register(ModifierName.columnSubtitle) { params, appContext, _ in
        return try ColumnSubtitleModifier(from: params, appContext: appContext)
      }
      ViewModifierRegistry.register(ModifierName.stackSubtitle) { params, appContext, _ in
        return try StackSubtitleModifier(from: params, appContext: appContext)
      }
      ViewModifierRegistry.register(ModifierName.stackScrollEdge) { params, appContext, _ in
        return try StackScrollEdgeModifier(from: params, appContext: appContext)
      }
      ViewModifierRegistry.register(ModifierName.sideMargins) { params, appContext, _ in
        return try SideMarginsModifier(from: params, appContext: appContext)
      }
      ViewModifierRegistry.register(ModifierName.rowMinHeight) { params, appContext, _ in
        return try RowMinHeightModifier(from: params, appContext: appContext)
      }
      ViewModifierRegistry.register(ModifierName.holdsPlace) { params, appContext, _ in
        return try HoldsPlaceModifier(from: params, appContext: appContext)
      }
      ViewModifierRegistry.register(ModifierName.floatingFieldRoom) { params, appContext, _ in
        return try FloatingFieldRoomModifier(from: params, appContext: appContext)
      }
      ViewModifierRegistry.register(ModifierName.keepsFieldInView) { params, appContext, _ in
        return try KeepsFieldInViewModifier(from: params, appContext: appContext)
      }
      ViewModifierRegistry.register(ModifierName.dragLink) { params, appContext, _ in
        return try DragLinkModifier(from: params, appContext: appContext)
      }
      ViewModifierRegistry.register(ModifierName.dropPictures) { params, appContext, eventDispatcher in
        return try DropPicturesModifier(from: params, appContext: appContext, eventDispatcher: eventDispatcher)
      }
      ViewModifierRegistry.register(ModifierName.dropLink) { params, appContext, eventDispatcher in
        return try DropLinkModifier(from: params, appContext: appContext, eventDispatcher: eventDispatcher)
      }
      ViewModifierRegistry.register(ModifierName.rowMenu) { params, appContext, eventDispatcher in
        return try RowMenuModifier(from: params, appContext: appContext, eventDispatcher: eventDispatcher)
      }
      ViewModifierRegistry.register(ModifierName.rowSwipes) { params, appContext, eventDispatcher in
        return try RowSwipesModifier(from: params, appContext: appContext, eventDispatcher: eventDispatcher)
      }
      ViewModifierRegistry.register(ModifierName.rowHeard) { params, appContext, eventDispatcher in
        return try RowHeardModifier(from: params, appContext: appContext, eventDispatcher: eventDispatcher)
      }
      ViewModifierRegistry.register(ModifierName.headerMenu) { params, appContext, eventDispatcher in
        return try HeaderMenuModifier(from: params, appContext: appContext, eventDispatcher: eventDispatcher)
      }
      ViewModifierRegistry.register(ModifierName.rowTime) { params, appContext, _ in
        return try RowTimeModifier(from: params, appContext: appContext)
      }
    }

    OnDestroy {
      ModifierName.all.forEach { ViewModifierRegistry.unregister($0) }
    }

    // A view of React Native views that a long press opens UIKit's own menu on, from a menu's tree, and the preview it lifts where the tree holds one (`ContextMenuView.swift`).
    // A zero-size view inside React Native views hosted in SwiftUI, through which a scroll around them cancels their presses (`ScrollCancelsPressesView`).
    View(ScrollCancelsPressesView.self) {}

    View(ContextMenuView.self) {
      Events("onPressPlace", "onPressPreview")

      Prop("menu") { (view: ContextMenuView, menu: String) in
        view.menu = menu
      }

      Prop("corner") { (view: ContextMenuView, corner: Double) in
        view.corner = CGFloat(corner)
      }
    }

    // Note that the keyboard is lowered by ending editing in every window of every scene, forced, since a SwiftUI field such as a split view's search, unlike React Native's, has no focus JavaScript can reach, and an action sent to the first responder never reached the search field of a split view's column on an iPad. It answers whether any field let go, and logs it, so a run on the simulator shows whether a pick reached it.
    AsyncFunction("lowerKeyboard") { () -> Bool in
      let windows = UIApplication.shared.connectedScenes
        .compactMap { $0 as? UIWindowScene }
        .flatMap { $0.windows }
      let lowered = windows.reduce(false) { ended, window in window.endEditing(true) || ended }
      NSLog("[Vespin] lowerKeyboard ended editing: %@", lowered ? "yes" : "no")
      return lowered
    }.runOnQueue(.main)
  }
}

// MARK: - Focus

/// A row of a `List` whose cell draws no keyboard focus ring, such as a sidebar's, whose selected row already stands on its own fill.
///
/// Note that an iPad with a keyboard or a pointer otherwise rings the
/// selected row of a `List` that keeps a selection, a ring as wide as the
/// row and drawn over its fill, which iPadOS's own sidebars (Mail, Files)
/// don't draw. The selection itself still moves with the arrow keys, and the
/// row's fill shows where it stands.
///
/// Note that the ring is UIKit's, the `UICollectionViewCell`'s own
/// `focusEffect`, which SwiftUI's `focusEffectDisabled()` and
/// `focusable(false)` never reach, on the list or on its rows (seen on the
/// iOS 26.5 and 27.2 iPad simulators). So the row carries a probe view that
/// finds the cell it stands in and clears that effect, leaving the focus
/// effects of the views inside the row, such as a fold button's, as they are.
internal struct CellFocusRingOffModifier: ViewModifier, Record {
  func body(content: Content) -> some View {
    content.background(CellFocusEffectOff())
  }
}

/// The probe a row carries: an empty view that clears its cell's focus effect each time it's placed or redrawn, since a cell is reused for other rows.
private struct CellFocusEffectOff: UIViewRepresentable {
  func makeUIView(context: Context) -> CellFocusEffectProbe {
    CellFocusEffectProbe()
  }

  func updateUIView(_ view: CellFocusEffectProbe, context: Context) {
    view.clearCellFocusEffect()
  }
}

private final class CellFocusEffectProbe: UIView {
  override init(frame: CGRect) {
    super.init(frame: frame)
    isUserInteractionEnabled = false
    isAccessibilityElement = false
  }

  required init?(coder: NSCoder) {
    nil
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    clearCellFocusEffect()
  }

  /// Clears the focus effect of the nearest collection view cell above the probe; outside a list it finds none and does nothing.
  func clearCellFocusEffect() {
    var view = superview
    while let current = view, !(current is UICollectionViewCell) {
      view = current.superview
    }
    (view as? UICollectionViewCell)?.focusEffect = nil
  }
}

// MARK: - Prominent ink

/// A mark's ink on a list's selection: the system's primary style while the row it stands in stands on a prominent selection, the sidebar's tint while its list holds the focus, and its own ink on the gray selection and everywhere else, the given color or the secondary style.
///
/// Note that it chooses between the two rather than standing the primary
/// style inside the mark's own ink, since a hierarchical style resolves
/// against the foreground style around it and took the mark's own copper,
/// the tint's own color. It reads the prominence where the mark stands,
/// inside the row, as SwiftUI sets it per row (`backgroundProminence`).
internal struct ProminentInkModifier: ViewModifier, Record {
  /// The mark's own ink off a prominent selection, where it takes no secondary style.
  @Field var color: UIColor? = nil
  /// Whether its own ink is the system's secondary style, such as a sidebar row's time.
  @Field var secondary: Bool = false
  /// Whether the ink stands as the view's tint, such as a gauge's, rather than its foreground.
  @Field var tint: Bool = false

  func body(content: Content) -> some View {
    content.modifier(ProminentInk(own: ownInk, tint: tint))
  }

  private var ownInk: AnyShapeStyle {
    if secondary { return AnyShapeStyle(HierarchicalShapeStyle.secondary) }
    return AnyShapeStyle(Color(uiColor: color ?? .label))
  }
}

/// The ink itself, chosen against the row's prominence where the mark stands.
private struct ProminentInk: ViewModifier {
  let own: AnyShapeStyle
  let tint: Bool
  @Environment(\.backgroundProminence) private var prominence

  func body(content: Content) -> some View {
    let ink = prominence == .increased ? AnyShapeStyle(HierarchicalShapeStyle.primary) : own
    return content.modifier(InkStanding(ink: ink, tint: tint))
  }
}

/// An ink stood as a view's tint or its foreground.
private struct InkStanding: ViewModifier {
  let ink: AnyShapeStyle
  let tint: Bool

  @ViewBuilder
  func body(content: Content) -> some View {
    if tint {
      content.tint(ink)
    } else {
      content.foregroundStyle(ink)
    }
  }
}

/// A capsule of the given fill under a view, such as a needs-you count's, but on a prominent selection, where the fill vanished into the tint and the view stands in the selection's ink alone (`ProminentInkModifier`).
internal struct FillOffProminenceModifier: ViewModifier, Record {
  @Field var color: UIColor? = nil

  func body(content: Content) -> some View {
    content.modifier(FillOffProminence(fill: color.map { Color(uiColor: $0) }))
  }
}

/// The capsule itself, left off against the row's prominence where the view stands.
private struct FillOffProminence: ViewModifier {
  let fill: Color?
  @Environment(\.backgroundProminence) private var prominence

  @ViewBuilder
  func body(content: Content) -> some View {
    if let fill, prominence != .increased {
      content.background(fill, in: Capsule())
    } else {
      content
    }
  }
}

// MARK: - Subtitle

/// A split view column's subtitle under its title, as Mail names its filter under Inbox: SwiftUI's own bar reads `navigationSubtitle`.
///
/// Note that the modifier stands on the column whether or not it has a
/// subtitle, an empty one drawing none, because adding or removing a
/// modifier changes the column's view type and so redraws everything under
/// it, the lists a tab keeps behind the one shown among them.
internal struct ColumnSubtitleModifier: ViewModifier, Record {
  @Field var subtitle: String = ""

  func body(content: Content) -> some View {
    content.navigationSubtitle(subtitle)
  }
}

/// A compact screen's subtitle under the title of the native stack's bar it's pushed under.
///
/// Note that react-native-screens draws that bar from its screen's
/// `UINavigationItem`, which no SwiftUI modifier reaches. So the screen
/// carries a probe that finds the view controller its navigation controller
/// holds and sets that item's `subtitle` (iOS 26), clearing it as it leaves
/// only while it still reads what the probe wrote. A probe with an empty
/// subtitle that has written nothing touches nothing.
///
/// Where `leading`, it also stands the item's title at the bar's leading
/// edge beside the back button (`UINavigationItem.ItemStyle.editor`), in
/// the bar's own row. Note that a centered title had nowhere to stand on an
/// iPad whose tab bar floats in the middle of that row, so UIKit dropped it
/// with its subtitle into a row of its own over the page's content.
///
/// Where it names a `titleMark`, a picture of the asset catalog such as a
/// Manager's face, it leads `title` with it as the item's attributed title
/// (iOS 26), the picture standing as tall as the title's line, drawn for the
/// screen's appearance and again as it changes, `titleGap` points clear of
/// the words; it clears that title as it clears its subtitle. Where it names
/// a `titleEmoji`, such as a Manager's emoji face, that emoji on its disc
/// stands in the picture's place, drawn into the attachment's image as a
/// row's face draws it.
///
/// Where it is handed `runs` with an ink of their own, such as a pull
/// request's lines added in green, it writes them as the item's attributed
/// subtitle (iOS 26), each run in its color and the rest left to the bar's
/// own gray, and clears that as it clears the plain one.
internal struct StackSubtitleModifier: ViewModifier, Record {
  @Field var subtitle: String = ""
  @Field var leading: Bool = false
  @Field var title: String = ""
  @Field var titleMark: String = ""
  @Field var titleGap: Double = 0
  @Field var titleEmoji: String = ""
  @Field var titleEmojiFill: String = ""
  @Field var titleEmojiFillDark: String = ""
  @Field var titleEmojiEdge: String = ""
  @Field var runs: [SubtitleRun] = []

  func body(content: Content) -> some View {
    content.background(
      StackSubtitleProbe(
        subtitle: subtitle,
        inked: inkedSubtitle(),
        leading: leading,
        title: title,
        titleMark: titleMark,
        titleGap: titleGap,
        emojiFace: titleEmoji.isEmpty
          ? nil
          : EmojiTitleFace(emoji: titleEmoji, fill: titleEmojiFill, fillDark: titleEmojiFillDark, edge: titleEmojiEdge)
      )
    )
  }

  /// The runs as one attributed string, each in its own color where it names one; none where no run names a color, so the plain subtitle stands.
  private func inkedSubtitle() -> AttributedString? {
    guard runs.contains(where: { $0.color != nil }) else { return nil }
    var built = AttributedString()
    for run in runs {
      var piece = AttributedString(run.text)
      if let color = run.color { piece.uiKit.foregroundColor = color }
      built.append(piece)
    }
    return built
  }
}

/// A run of a stack bar's subtitle: its words, and the color they take, where they take one of their own.
internal struct SubtitleRun: Record {
  @Field var text: String = ""
  @Field var color: UIColor? = nil
}

/// A Manager's emoji face as a bar's title leads with it: its emoji, its disc's fill in the light and the dark, and the hairline it stands inside in the light, as hex; an empty edge draws none.
private struct EmojiTitleFace: Equatable {
  let emoji: String
  let fill: String
  let fillDark: String
  let edge: String
}

/// How thick an emoji face's hairline stands, in points, as every face draws it (`manager-face-look.ts`'s `MANAGER_FACE_EDGE_WIDTH`).
private let emojiFaceEdgeWidth: CGFloat = 0.5

/// How much of an emoji face's disc its emoji fills, as every face sets it (`manager-face-look.ts`'s `MANAGER_FACE_EMOJI_SCALE`).
private let emojiFaceScale: CGFloat = 0.62

/// An emoji face drawn into a square of `side` points: its disc in the fill of `traits`' appearance, inside its hairline in the light, its emoji centered on it.
private func emojiFaceImage(_ face: EmojiTitleFace, side: CGFloat, traits: UITraitCollection) -> UIImage {
  let dark = traits.userInterfaceStyle == .dark
  let fill = UIColor(vespinHex: dark ? face.fillDark : face.fill)
  let words = NSAttributedString(string: face.emoji, attributes: [.font: UIFont.systemFont(ofSize: side * emojiFaceScale)])
  let drawn = words.size()
  let image = UIGraphicsImageRenderer(size: CGSize(width: side, height: side)).image { _ in
    fill.setFill()
    UIBezierPath(ovalIn: CGRect(x: 0, y: 0, width: side, height: side)).fill()
    // Note that the hairline is stroked inside the disc's edge, so the image keeps its square.
    if !dark, !face.edge.isEmpty {
      UIColor(vespinHex: face.edge).setStroke()
      let ring = UIBezierPath(ovalIn: CGRect(x: 0, y: 0, width: side, height: side).insetBy(dx: emojiFaceEdgeWidth / 2, dy: emojiFaceEdgeWidth / 2))
      ring.lineWidth = emojiFaceEdgeWidth
      ring.stroke()
    }
    words.draw(at: CGPoint(x: (side - drawn.width) / 2, y: (side - drawn.height) / 2))
  }
  return image.withRenderingMode(.alwaysOriginal)
}

/// The probe a screen carries: an empty view that writes its subtitle to the stack's item each time it's placed or redrawn.
private struct StackSubtitleProbe: UIViewRepresentable {
  let subtitle: String
  let inked: AttributedString?
  let leading: Bool
  let title: String
  let titleMark: String
  let titleGap: Double
  let emojiFace: EmojiTitleFace?

  func makeUIView(context: Context) -> StackSubtitleView {
    StackSubtitleView()
  }

  func updateUIView(_ view: StackSubtitleView, context: Context) {
    view.leading = leading
    view.emojiFace = emojiFace
    view.marked = titleMark.isEmpty || title.isEmpty ? nil : (title: title, mark: titleMark, gap: titleGap)
    view.inked = inked
    view.subtitle = subtitle
  }

  static func dismantleUIView(_ view: StackSubtitleView, coordinator: ()) {
    view.clear()
  }
}

private final class StackSubtitleView: UIView {
  /// The item this probe wrote to, what it wrote there, and the style it found there before it stood the title at the leading edge, so it clears only its own.
  private weak var item: UINavigationItem?
  private var written: String?
  private var styleFound: UINavigationItem.ItemStyle?
  /// The attributed title this probe wrote, so it clears only its own.
  private var writtenTitle: AttributedString?
  /// The attributed subtitle this probe wrote, so it clears only its own.
  private var writtenInked: AttributedString?

  var subtitle = "" {
    didSet { write() }
  }

  /// The subtitle with some runs in their own colors; none for a plain one.
  var inked: AttributedString? {
    didSet {
      if inked != oldValue { write() }
    }
  }

  var leading = false {
    didSet { write() }
  }

  /// The title to lead with a picture, the picture's name in the asset catalog, and the points between them; none for a plain title.
  var marked: (title: String, mark: String, gap: Double)? {
    didSet {
      if marked?.title != oldValue?.title || marked?.mark != oldValue?.mark || marked?.gap != oldValue?.gap { write() }
    }
  }

  /// The emoji face that stands in the picture's place, where the title is a Manager's that wears one.
  var emojiFace: EmojiTitleFace? {
    didSet {
      if emojiFace != oldValue { write() }
    }
  }

  override init(frame: CGRect) {
    super.init(frame: frame)
    isUserInteractionEnabled = false
    isAccessibilityElement = false
    // Note that the picture is drawn for one appearance, so the title is written again as light and dark trade places.
    registerForTraitChanges([UITraitUserInterfaceStyle.self]) { (view: StackSubtitleView, _: UITraitCollection) in
      view.write()
    }
  }

  required init?(coder: NSCoder) {
    nil
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    write()
  }

  /// Clears the subtitle this probe wrote, unless something else has written over it since.
  func clear() {
    if let item, item.subtitle == written {
      item.subtitle = nil
    }
    if let item, let writtenTitle, item.attributedTitle == writtenTitle {
      item.attributedTitle = nil
    }
    writtenTitle = nil
    if let item, let writtenInked, item.attributedSubtitle == writtenInked {
      item.attributedSubtitle = nil
    }
    writtenInked = nil
    if let item, let styleFound, item.style == .editor {
      item.style = styleFound
    }
    item = nil
    written = nil
    styleFound = nil
  }

  /// Sets the subtitle on the item of the nearest view controller a navigation controller holds, moving off an item it wrote to before.
  private func write() {
    guard window != nil, let held = heldController() else {
      clear()
      return
    }
    if item !== held.navigationItem { clear() }
    stand(held.navigationItem)
    lead(held.navigationItem)
    if subtitle.isEmpty && written == nil { return }
    let shown = subtitle.isEmpty ? nil : subtitle
    held.navigationItem.subtitle = shown
    item = held.navigationItem
    written = shown
    ink(held.navigationItem, shown: shown)
  }

  /// Writes the subtitle's inked runs as the item's attributed subtitle while there are words to show, or takes away the one it wrote once there are none.
  private func ink(_ held: UINavigationItem, shown: String?) {
    guard shown != nil, let inked else {
      if let writtenInked, held.attributedSubtitle == writtenInked { held.attributedSubtitle = nil }
      writtenInked = nil
      return
    }
    held.attributedSubtitle = inked
    writtenInked = inked
  }

  /// Leads the item's title with the picture `marked` names, as one attributed title, or takes away the one it wrote once it names none.
  private func lead(_ held: UINavigationItem) {
    let font = UIFont.preferredFont(forTextStyle: .headline)
    let side = font.lineHeight
    let drawnFace = emojiFace.map { emojiFaceImage($0, side: side, traits: traitCollection) }
    guard let marked, let picture = drawnFace ?? UIImage(named: marked.mark, in: nil, compatibleWith: traitCollection) else {
      if let writtenTitle, held.attributedTitle == writtenTitle { held.attributedTitle = nil }
      writtenTitle = nil
      return
    }
    // Note that the bar's title drops kerning, so the gap is blank canvas on the picture's trailing side.
    let gap = CGFloat(marked.gap)
    let spaced = UIGraphicsImageRenderer(size: CGSize(width: side + gap, height: side)).image { _ in
      picture.draw(in: CGRect(x: 0, y: 0, width: side, height: side))
    }
    let attachment = NSTextAttachment(image: spaced.withRenderingMode(picture.renderingMode))
    // Note that a bound's origin is measured up from the baseline, so the picture's middle stands on the middle of the title's capitals.
    attachment.bounds = CGRect(x: 0, y: (font.capHeight - side) / 2, width: side + gap, height: side)
    // Note that the title is built as Swift's attributed string directly, the picture standing in the object replacement character under UIKit's own attachment attribute, as `NSAttributedString(attachment:)` stands it; converting from Foundation's walks UIKit's whole attribute scope by reflection the first time a process does it, 23–44 ms of a Manager chat's first open on the simulator (STAG-6494).
    var title = AttributedString("\u{FFFC}")
    title[AttributeScopes.UIKitAttributes.AttachmentAttribute.self] = attachment
    title.append(AttributedString(marked.title))
    held.attributedTitle = title
    item = held
    writtenTitle = title
  }

  /// Stands the item's title at the leading edge while `leading`, keeping the style it found to put back, and puts that back once it isn't.
  private func stand(_ held: UINavigationItem) {
    if leading {
      if styleFound == nil { styleFound = held.style }
      held.style = .editor
      item = held
    } else if let styleFound {
      if held.style == .editor { held.style = styleFound }
      self.styleFound = nil
    }
  }

  /// The view controller above the probe whose parent is a navigation controller: the stack's screen, past the hosting controller standing inside it.
  private func heldController() -> UIViewController? {
    var responder: UIResponder? = next
    while let current = responder {
      if let controller = current as? UIViewController, controller.parent is UINavigationController {
        return controller
      }
      responder = current.next
    }
    return nil
  }
}

// MARK: - Scroll edge

/// A list handed to the native stack's bar as the scroll view at its top edge, so a large title collapses into the bar as the list scrolls, as Mail's does, and a search field in the bar stands over the list's scroll edge, as Settings' does.
///
/// Note that UIKit finds the scroll view a bar follows only as its screen's
/// view's first descendant, or by the screen's `contentScrollView(for:)`,
/// and a `Host`'s list stands inside a hosting controller that is the
/// screen's child, so the bar never followed it: the large title stood still
/// while the rows scrolled under it. So the list carries a probe that finds
/// the scroll view it stands beside and sets it on the screen's controller
/// (`setContentScrollView(_:for:)`). It acts only for a react-native-screens
/// screen, so a SwiftUI split view's own columns, which SwiftUI follows
/// itself, are left as they were: a list's only where the screen stands a
/// large title or a search field that stands in its bar, and a page's own
/// scroll (`inline`) on an inline bar too, so the bar draws the system's
/// scroll edge over what scrolls under it rather than a thread's words
/// running clear under its buttons' glass.
///
/// Note that a search field standing under a pushed page's inline title
/// (`hidesSearchBarWhenScrolling` off), such as a pull request's Find a
/// file, stands over the list's top edge effect only for the scroll view
/// UIKit follows: unfollowed, the rows ran under it, a row's words drawn
/// clear through the field. A field the bar tucks away as the list scrolls
/// is left unfollowed, because following the list collapsed it as the page
/// opened.
internal struct StackScrollEdgeModifier: ViewModifier, Record {
  @Field var inline: Bool = false

  func body(content: Content) -> some View {
    content.background(StackScrollEdgeProbe(inline: inline))
  }
}

/// The probe a list carries: an empty view behind it that hands the list's scroll view to the stack's screen each time it's placed or laid out.
private struct StackScrollEdgeProbe: UIViewRepresentable {
  let inline: Bool

  func makeUIView(context: Context) -> StackScrollEdgeView {
    StackScrollEdgeView()
  }

  func updateUIView(_ view: StackScrollEdgeView, context: Context) {
    view.inline = inline
    view.handOver()
  }
}

private final class StackScrollEdgeView: UIView {
  /// Whether a screen whose bar stands an inline title takes the scroll too, as a page's own scroll does.
  var inline = false

  override init(frame: CGRect) {
    super.init(frame: frame)
    isUserInteractionEnabled = false
    isAccessibilityElement = false
  }

  required init?(coder: NSCoder) {
    nil
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    handOver()
    // Note that the list's own scroll view may be placed after its background, so the probe looks again once this pass settles.
    DispatchQueue.main.async { [weak self] in self?.handOver() }
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    handOver()
  }

  /// Sets the scroll view as the top edge's on the screen whose bar follows it, where it isn't already.
  func handOver() {
    guard window != nil, let screen = followingScreen(), let scrollView = nearestScrollView() else { return }
    if screen.contentScrollView(for: .top) === scrollView { return }
    screen.setContentScrollView(scrollView, for: .top)
  }

  /// The react-native-screens screen above the probe, past the hosting controller standing inside it, where its bar follows a scroll: it stands a large title or a standing search field, or any bar for a page's own scroll.
  private func followingScreen() -> UIViewController? {
    var responder: UIResponder? = next
    while let current = responder {
      if let controller = current as? UIViewController, let stack = controller.parent as? UINavigationController {
        let native = NSStringFromClass(type(of: stack)).hasPrefix("RNS")
        let item = controller.navigationItem
        // Note that a search field the bar tucks away is left as it was, because following the list collapsed it as the page opened.
        let standingSearch = item.searchController != nil && !item.hidesSearchBarWhenScrolling
        let follows = inline || item.largeTitleDisplayMode == .always || standingSearch
        return native && follows ? controller : nil
      }
      responder = current.next
    }
    return nil
  }
}

private extension UIView {
  /// The scroll view nearest a probe standing behind a list: the first found under the closest of its ancestors that holds one, which is the list it stands behind.
  func nearestScrollView() -> UIScrollView? {
    nearestScrollViews().first
  }

  /// Every scroll view under the closest of the probe's ancestors that holds one, breadth first, none of them inside another, short of the screen's controller.
  func nearestScrollViews() -> [UIScrollView] {
    var ancestor = superview
    while let current = ancestor {
      let found = scrollViews(under: current)
      if !found.isEmpty { return found }
      if current.next is UIViewController { return [] }
      ancestor = current.superview
    }
    return []
  }

  /// The scroll views under `view`, breadth first, passing over the probe itself and what each scroll view holds.
  private func scrollViews(under view: UIView) -> [UIScrollView] {
    var found: [UIScrollView] = []
    var queue = view.subviews.filter { $0 !== self }
    while !queue.isEmpty {
      let next = queue.removeFirst()
      if let scrollView = next as? UIScrollView {
        found.append(scrollView)
        continue
      }
      queue.append(contentsOf: next.subviews)
    }
    return found
  }
}

// MARK: - Scroll cancels presses

/// React Native views hosted in SwiftUI (`RNHostView`) whose presses a scroll cancels, as UIKit cancels every control's touches when a scroll view's pan begins.
///
/// Note that React Native's touch handler, the surface root's
/// `RCTSurfaceTouchHandler`, cancels its touches only for a gesture
/// recognizer outside the surface (its `canBePreventedByGestureRecognizer`),
/// and a SwiftUI list or scroll view inside a `Host` stands inside it. Nor
/// does such a scroll send React Native the scroll events its responders
/// give way on. So a press begun on hosted views was never canceled by the
/// list scrolling around them, and fired as the finger lifted over them, which
/// a drag always does, since the content moves with the finger: a swipe up a
/// task's page opened its description's editor. The views hold this view,
/// zero-size and inert, which watches the pan of every scroll view it stands
/// in and, as one begins, cancels the touches of the touch handlers above it,
/// as React Native cancels its own (`_cancelTouches`: disabled, then enabled
/// again), so the presses get a touch cancel and run nothing, whichever press
/// they are. Note too that it stands among the hosted React Native views
/// rather than as a SwiftUI modifier on their host, so the SwiftUI around
/// them, a held message's context menu among it, stands as it would without
/// it.
final class ScrollCancelsPressesView: ExpoView {
  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    isUserInteractionEnabled = false
    isAccessibilityElement = false
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    guard window != nil else { return }
    var ancestor = superview
    while let current = ancestor {
      if let scrollView = current as? UIScrollView { ScrollPressCanceler.watch(scrollView) }
      ancestor = current.superview
    }
  }
}

/// The one watcher a scroll view's pan carries, however many hosted views stand in it, kept with the scroll view itself.
@MainActor
private final class ScrollPressCanceler: NSObject {
  /// The key the watcher is kept under on its scroll view.
  private static var key: UInt8 = 0

  /// Note that React Native's touch handler is found by its class's name, since its header is React Native's own and this module builds against ExpoUI alone.
  private static let touchHandlerClass: AnyClass? = NSClassFromString("RCTSurfaceTouchHandler")

  /// Watches the scroll view's pan where nothing watches it yet.
  static func watch(_ scrollView: UIScrollView) {
    if objc_getAssociatedObject(scrollView, &key) != nil { return }
    let canceler = ScrollPressCanceler()
    scrollView.panGestureRecognizer.addTarget(canceler, action: #selector(panned(_:)))
    objc_setAssociatedObject(scrollView, &key, canceler, .OBJC_ASSOCIATION_RETAIN_NONATOMIC)
  }

  /// Cancels the touches of every React Native touch handler above the scroll view holding one, as its pan begins.
  @objc private func panned(_ pan: UIPanGestureRecognizer) {
    guard pan.state == .began, let handlerClass = Self.touchHandlerClass else { return }
    var ancestor = pan.view?.superview
    while let current = ancestor {
      for handler in current.gestureRecognizers ?? [] where handler.isKind(of: handlerClass) {
        guard handler.state == .began || handler.state == .changed else { continue }
        handler.isEnabled = false
        handler.isEnabled = true
      }
      ancestor = current.superview
    }
  }
}

// MARK: - Margins

/// A scroll view's content set in from its sides by `length`, SwiftUI's `contentMargins(_:_:for: .scrollContent)`, while the scroll view keeps its whole width.
///
/// Note that a plain list wider than the reading width stands its rows in a
/// centered column this way rather than in a frame, so a drag, a trackpad or
/// a pull to refresh in the ground beside the column still scrolls it, as
/// Mail's and Settings' do; `listSectionMargins` moved no plain list's rows.
internal struct SideMarginsModifier: ViewModifier, Record {
  @Field var length: CGFloat = 0

  func body(content: Content) -> some View {
    content.contentMargins(.horizontal, length, for: .scrollContent)
  }
}

// MARK: - Room for a field over the keyboard

/// A list whose rows scroll clear of a search field floating on the keyboard, as the rows of Apple's own search tabs do: the field's room is added to the list's bottom content and indicator margins while it stands there.
///
/// Note that SwiftUI insets a hosted list for the keyboard alone, its last
/// row scrolling up to about the keyboard's top, while iOS 26 stands a search
/// tab's field, and a compact bar's integrated one, on its own glass over the
/// keyboard, outside any safe area the hosting controller is told of. So the last rows of the results stood behind the field, and a
/// short list could not scroll them clear (STAG-7938). So the list carries a
/// probe that, each time the keyboard settles or the list is laid out, finds
/// the search field taking the keyboard's words and, where it stands on the keyboard
/// over the list's lower half, measures how far it reaches above the edge
/// the list's rows already stand clear of, the bottom safe area SwiftUI gives
/// the list, keyboard included; that room is the list's extra bottom margin,
/// so every row scrolls up to the field's top edge. Nothing is measured by hand: the field's frame and
/// the keyboard's are UIKit's own, so the room follows any field height,
/// text size, or keyboard. Note that iOS 26 publishes no guide for the
/// floating field: the keyboard layout guide covers the keyboard alone, and
/// the safe area leaves the field out, which is the bug itself, so its
/// height is read from the focused search field itself, as UIKit posts it.
internal struct FloatingFieldRoomModifier: ViewModifier, Record {
  func body(content: Content) -> some View {
    content.modifier(FloatingFieldRoom())
  }
}

/// The room held for the field, and the margins it sets.
private struct FloatingFieldRoom: ViewModifier {
  @State private var room: CGFloat = 0
  /// The bottom safe area SwiftUI stands the list's rows clear of, the keyboard's included where it insets for it.
  @State private var inset: CGFloat = 0

  func body(content: Content) -> some View {
    content
      .onGeometryChange(for: CGFloat.self, of: { proxy in proxy.safeAreaInsets.bottom }) { inset = $0 }
      .contentMargins(.bottom, room, for: .scrollContent)
      .contentMargins(.bottom, room, for: .scrollIndicators)
      .background(FloatingFieldRoomProbe(room: $room, inset: inset))
  }
}

/// The probe a list carries: an empty view behind it that measures the field over the keyboard each time the keyboard settles or the list is laid out.
private struct FloatingFieldRoomProbe: UIViewRepresentable {
  @Binding var room: CGFloat
  let inset: CGFloat

  func makeUIView(context: Context) -> FloatingFieldRoomView {
    FloatingFieldRoomView()
  }

  func updateUIView(_ view: FloatingFieldRoomView, context: Context) {
    view.onRoom = { next in
      if abs(next - room) > 0.5 { room = next }
    }
    view.inset = inset
    view.measure()
  }
}

private final class FloatingFieldRoomView: UIView {
  /// Where the room measured goes: the list's margins.
  var onRoom: ((CGFloat) -> Void)?
  /// The keyboard's last settled frame in screen coordinates, none while it stands down.
  private var keyboard: CGRect?
  /// The room last told, so a layout that changes nothing tells nothing.
  private var told: CGFloat = 0
  /// The bottom safe area SwiftUI already stands the list's rows clear of, as its geometry last told it.
  var inset: CGFloat = 0

  override init(frame: CGRect) {
    super.init(frame: frame)
    isUserInteractionEnabled = false
    isAccessibilityElement = false
    // Note that a list drawn while the keyboard already stands, such as the results the first key typed swaps in for Recent, heard none of its moves, so it starts from the one the module keeps.
    keyboard = SettledKeyboard.frame
    let center = NotificationCenter.default
    // Note that the room follows the keyboard once it has settled, since the field moves with it and stands where it stops only then, and goes only once the keyboard has gone, so a drag that lowers it partway, or lets it back up, never leaves rows under the field.
    center.addObserver(self, selector: #selector(keyboardSettled(_:)), name: UIResponder.keyboardDidChangeFrameNotification, object: nil)
    center.addObserver(self, selector: #selector(keyboardSettled(_:)), name: UIResponder.keyboardDidShowNotification, object: nil)
    center.addObserver(self, selector: #selector(keyboardLowered(_:)), name: UIResponder.keyboardDidHideNotification, object: nil)
  }

  required init?(coder: NSCoder) {
    nil
  }

  deinit {
    NotificationCenter.default.removeObserver(self)
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    measure()
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    measure()
  }

  @objc private func keyboardSettled(_ notification: Notification) {
    keyboard = (notification.userInfo?[UIResponder.keyboardFrameEndUserInfoKey] as? NSValue)?.cgRectValue
    measure()
  }

  @objc private func keyboardLowered(_ notification: Notification) {
    keyboard = nil
    measure()
  }

  /// Tells the list the room the field over the keyboard takes above the keyboard's top, or none where no such field stands over it.
  func measure() {
    let next = fieldRoom()
    guard abs(next - told) > 0.5 else { return }
    told = next
    // Note that the room is told after this pass, since the probe is measured while SwiftUI lays the list out, and state changed then is dropped.
    DispatchQueue.main.async { [weak self] in self?.onRoom?(next) }
  }

  private func fieldRoom() -> CGFloat {
    // Note that only a search field taking the keyboard's words counts, so a composer docked on the keyboard, which already leaves its own room under the rows (`GlassDock`), never does.
    guard let window, let keyboard, let list = nearestScrollViews().first,
      let field = EditingField.field as? UISearchTextField, field.isFirstResponder, field.window === window
    else { return 0 }
    let screen = window.windowScene?.screen ?? window.screen
    let keyboardTop = window.convert(keyboard, from: screen.coordinateSpace).minY
    let listFrame = list.convert(list.bounds, to: nil)
    let fieldFrame = field.convert(field.bounds, to: nil)
    // Note that only a field standing on the keyboard over the list's lower half takes room, so a field over the list's top, such as an iPad column's, or one the keyboard covers, takes none.
    let onKeyboard = fieldFrame.maxY <= keyboardTop + 1 && fieldFrame.minY < keyboardTop
    let overFoot = fieldFrame.midY > listFrame.midY && fieldFrame.minY < listFrame.maxY
    guard onKeyboard, overFoot else { return 0 }
    // Note that the room is how far the field reaches above the edge the list's rows already stand clear of, its bottom safe area as SwiftUI gives it, rather than above the keyboard's top, because that edge stood short of the keyboard's top on the folded iPhone Duo (STAG-7938's run, Dec 2).
    return max(0, listFrame.maxY - inset - fieldFrame.minY)
  }
}

/// The text field that last began taking the keyboard's words, as UIKit posts it, kept from the module's start.
///
/// Note that the field is told by UIKit's own public notice
/// (`textDidBeginEditingNotification`), never found by walking views,
/// because iOS 26 floats a search tab's field in a bar of its own, a
/// `UISearchTextField` the screen's search controller's bar does not hold
/// where it stands (STAG-7938's run, Dec 2).
enum EditingField {
  /// The field, only read and written on the main queue, where its notices are handed.
  nonisolated(unsafe) private(set) static weak var field: UITextField?

  /// Whether the watch stands, so a module made again, as a reload makes it, never stands a second.
  nonisolated(unsafe) private static var started = false

  /// Keeps the field as one begins editing and lets it go as it ends, from now on.
  static func start() {
    guard !started else { return }
    started = true
    let center = NotificationCenter.default
    center.addObserver(forName: UITextField.textDidBeginEditingNotification, object: nil, queue: .main) { notice in
      field = notice.object as? UITextField
    }
    center.addObserver(forName: UITextField.textDidEndEditingNotification, object: nil, queue: .main) { notice in
      if notice.object as? UITextField === field { field = nil }
    }
  }
}

/// The keyboard's last settled frame in screen coordinates, kept from the module's start for a list drawn while it already stands.
enum SettledKeyboard {
  /// The frame, none while the keyboard stands down. Note that it is only read and written on the main queue, where every observer below is handed its notification.
  nonisolated(unsafe) private(set) static var frame: CGRect?

  /// Whether the watch stands, so a module made again, as a reload makes it, never stands a second.
  nonisolated(unsafe) private static var started = false

  /// Keeps the keyboard's frame as it settles and as it goes, from now on.
  static func start() {
    guard !started else { return }
    started = true
    let center = NotificationCenter.default
    let settled: @Sendable (Notification) -> Void = { notification in
      frame = (notification.userInfo?[UIResponder.keyboardFrameEndUserInfoKey] as? NSValue)?.cgRectValue
    }
    center.addObserver(forName: UIResponder.keyboardDidChangeFrameNotification, object: nil, queue: .main, using: settled)
    center.addObserver(forName: UIResponder.keyboardDidShowNotification, object: nil, queue: .main, using: settled)
    center.addObserver(forName: UIResponder.keyboardDidHideNotification, object: nil, queue: .main) { _ in frame = nil }
  }
}

// MARK: - Row height

/// The least height a list's rows stand at, SwiftUI's `defaultMinListRowHeight`, so a row's own padding sets its height above it.
///
/// Note that iOS 26 raised a list's own least row height to about 52 pt,
/// so a row of one line, whose padding stands it 44 pt tall, stood 52 pt
/// whatever its padding said. It is only a floor: a row whose words grow
/// with Dynamic Type grows past it.
internal struct RowMinHeightModifier: ViewModifier, Record {
  @Field var height: CGFloat = 0

  func body(content: Content) -> some View {
    content.environment(\.defaultMinListRowHeight, height)
  }
}

// MARK: - Holding the reader's place

/// A list whose rows stand still on the screen as rows land above them, as Mail's and Slack's do, so the row a thumb is about to tap stays under it.
///
/// Note that SwiftUI's own way, `scrollPosition(id:)` over a
/// `scrollTargetLayout`, holds a `ScrollView`'s lazy stack but never a
/// `List`, as Apple's engineers answer on the forums, and a `List` is what
/// draws the rows' swipes, selection and edit mode. Its `UICollectionView`
/// keeps its offset as rows come above, so every row under the reader slid
/// down one place with each new one. So the list carries a probe that finds
/// its collection view and keeps the topmost row on the screen and how far
/// below the visible top it stands; as the content's size changes, within
/// the same update that moved the rows, it moves the offset by however far
/// that row moved, so the rows on the screen stand where they stood.
/// Scrolled to its very top, the list moves nothing, so a new row shows at
/// the top as before.
internal struct HoldsPlaceModifier: ViewModifier, Record {
  /// The keys of the list's keyed rows in the order they stand, where its caller hands them, and how many rows stand before them.
  @Field var keys: [String] = []
  @Field var lead: Int = 0
  @Field var keyed: Bool = false

  func body(content: Content) -> some View {
    content.background(HoldsPlaceProbe(rows: keyed ? KeyedRows(keys: keys, lead: lead) : nil))
  }
}

/// A list's rows as its caller keys them: one section, `lead` rows before the keyed ones, each keyed one's place by its key, and any rows after them.
private struct KeyedRows {
  let lead: Int
  let keys: [String]
  let places: [String: Int]

  var count: Int { keys.count }

  init(keys: [String], lead: Int) {
    self.lead = lead
    self.keys = keys
    places = Dictionary(keys.enumerated().map { ($1, $0) }, uniquingKeysWith: { first, _ in first })
  }
}

/// A row the hold keeps, as a keyed list names it: one of the rows before the keyed ones by its place, a keyed row by its key, or one of the rows after them by its place from the end.
private enum KeptRow {
  case lead(Int)
  case key(String)
  case tail(Int)
}

/// The probe a list carries: an empty view behind it that watches the list's collection view each time it's placed or laid out.
private struct HoldsPlaceProbe: UIViewRepresentable {
  let rows: KeyedRows?

  func makeUIView(context: Context) -> HoldsPlaceView {
    HoldsPlaceView()
  }

  func updateUIView(_ view: HoldsPlaceView, context: Context) {
    view.rows = rows
    view.watch()
  }
}

/// The iOS whose `List` the hold was proven on, a collection view under the probe's closest ancestor; on any other the list scrolls as the system has it.
private let provenMajorVersion = 27

private final class HoldsPlaceView: UIView {
  /// The collection view watched, and what watches its offset and its content's size.
  private weak var list: UICollectionView?
  private var watches: [NSKeyValueObservation] = []
  /// The row kept, the one whose field holds the keyboard or else the topmost on the screen, and how far below the visible top its top stood when last seen.
  private weak var anchor: UICollectionViewCell?
  private var anchorTop: CGFloat = 0
  /// The list's rows as its caller keys them, and the kept row as they name it; none where the list hands no keys.
  var rows: KeyedRows?
  private var kept: KeptRow?
  /// Whether the offset is being moved here, so the move isn't read as the reader's scroll.
  private var moving = false
  /// What hears a field take or let go of the keyboard.
  private var focusWatches: [NSObjectProtocol] = []

  override init(frame: CGRect) {
    super.init(frame: frame)
    isUserInteractionEnabled = false
    isAccessibilityElement = false
    // Note that the row kept is marked again as a field takes or lets go of the keyboard, since a tap from one row's field to another's moves no offset, and the row left would be held as the one taken grows.
    let center = NotificationCenter.default
    focusWatches = [
      UITextView.textDidBeginEditingNotification, UITextView.textDidEndEditingNotification,
      UITextField.textDidBeginEditingNotification, UITextField.textDidEndEditingNotification,
    ].map { name in
      center.addObserver(forName: name, object: nil, queue: .main) { [weak self] _ in
        MainActor.assumeIsolated { self?.mark() }
      }
    }
  }

  required init?(coder: NSCoder) {
    nil
  }

  deinit {
    watches.forEach { $0.invalidate() }
    focusWatches.forEach { NotificationCenter.default.removeObserver($0) }
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    watch()
    // Note that the list's own collection view may be placed after its background, so the probe looks again once this pass settles.
    DispatchQueue.main.async { [weak self] in self?.watch() }
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    watch()
  }

  /// Watches the list's collection view, where it isn't watched already: only on the iOS it was proven on, and only where exactly one collection view stands beside the probe, so a view tree SwiftUI draws otherwise is left as the system scrolls it.
  func watch() {
    guard window != nil, ProcessInfo.processInfo.operatingSystemVersion.majorVersion == provenMajorVersion else { return }
    let found = nearestScrollViews().compactMap { $0 as? UICollectionView }
    guard found.count == 1, let found = found.first else { return }
    if found === list { return }
    watches.forEach { $0.invalidate() }
    list = found
    watches = [
      found.observe(\.contentOffset) { [weak self] _, _ in
        MainActor.assumeIsolated { self?.mark() }
      },
      found.observe(\.contentSize) { [weak self] _, _ in
        MainActor.assumeIsolated { self?.hold() }
      },
    ]
    mark()
  }

  /// The offset at which the list stands at its very top, under its bar.
  private func topOffset(of list: UICollectionView) -> CGFloat {
    -list.adjustedContentInset.top
  }

  /// Keeps the topmost row on the screen and how far below the visible top it stands, as the reader scrolls.
  private func mark() {
    guard !moving, let list else { return }
    let visibleTop = list.contentOffset.y + list.adjustedContentInset.top
    let top = focusedRow(in: list) ?? list.visibleCells
      .filter { $0.frame.maxY > visibleTop }
      .min { $0.frame.minY < $1.frame.minY }
    anchor = top
    anchorTop = (top?.frame.minY ?? 0) - list.contentOffset.y
    kept = top.flatMap { list.indexPath(for: $0) }.flatMap { keptRow(at: $0, in: list) }
  }

  /// The row on the screen whose field holds the keyboard, such as a feed card whose box the reader types in; none where no field of the list's holds it.
  ///
  /// Note that the row the reader types in is the one held while they type,
  /// rather than the topmost, since rows between the two drawn anew or
  /// measured as the field's words change would otherwise carry the field
  /// away from under the reader's eyes, the keyboard up; the field's own
  /// row growing is `keepsFieldInView`'s.
  private func focusedRow(in list: UICollectionView) -> UICollectionViewCell? {
    guard let field = UIResponder.vespinFirst() as? UIView, field.isDescendant(of: list) else { return nil }
    var ancestor = field.superview
    while let current = ancestor, !(current is UICollectionViewCell) { ancestor = current.superview }
    guard let cell = ancestor as? UICollectionViewCell, list.visibleCells.contains(cell) else { return nil }
    return cell
  }

  /// The keyed list's one section, and its rows as the caller's keys name them, where the list stands as those keys say; none otherwise.
  private func keyedRows(of list: UICollectionView) -> (rows: KeyedRows, count: Int)? {
    guard let rows, list.numberOfSections == 1 else { return nil }
    let count = list.numberOfItems(inSection: 0)
    guard count >= rows.lead + rows.count else { return nil }
    return (rows, count)
  }

  /// The row at `path` as a keyed list names it.
  private func keptRow(at path: IndexPath, in list: UICollectionView) -> KeptRow? {
    guard let keyed = keyedRows(of: list) else { return nil }
    let (rows, count) = keyed
    let item = path.item
    if item < rows.lead { return .lead(item) }
    if item >= rows.lead + rows.count { return .tail(count - item) }
    return .key(rows.keys[item - rows.lead])
  }

  /// Where a row a keyed list names stands now; none where it left.
  private func place(of row: KeptRow, in list: UICollectionView) -> IndexPath? {
    guard let keyed = keyedRows(of: list) else { return nil }
    let (rows, count) = keyed
    let item: Int?
    switch row {
    case .lead(let at): item = at
    case .key(let key): item = rows.places[key].map { rows.lead + $0 }
    case .tail(let fromEnd): item = count - fromEnd
    }
    guard let item, item >= 0, item < count else { return nil }
    return IndexPath(item: item, section: 0)
  }

  /// Where the kept row stands now among the list's rows.
  ///
  /// Note that SwiftUI hands a row's cell to another row as it draws a row
  /// anew, such as a feed card whose box stands an `@`'s list: the cell then
  /// named a row thousands of points away, and the list jumped there with
  /// the keyboard up (STAG-8895). So a list whose caller hands its rows'
  /// keys, such as the feed, finds the row by its key, whatever its cell or
  /// its place among the rows did; one that hands none follows its cell.
  private func anchorPlace(in list: UICollectionView) -> IndexPath? {
    if let kept, keyedRows(of: list) != nil { return place(of: kept, in: list) }
    return anchor.flatMap { list.indexPath(for: $0) }
  }

  /// Moves the offset by however far the kept row moved as the content's size changed, unless the list stands at its very top, where a row landing above shows.
  ///
  /// Note that the row's place is read from the layout, which has already
  /// placed the update's rows by the time it hands the content's new size,
  /// and that the offset moves within that same update, so the move rides
  /// the update's own animation, the rows sliding in place under a still
  /// screen. The kept row keeps its distance from the top, since it was held
  /// there, so nothing marks it again until the reader scrolls.
  private func hold() {
    // Note that a list under the reader's finger, or still gliding from it, is theirs to move, so the offset stands as the system has it.
    guard !moving, let list, !list.isTracking, !list.isDragging, !list.isDecelerating else { return }
    let top = topOffset(of: list)
    guard list.contentOffset.y > top + 0.5, let path = anchorPlace(in: list),
      let placed = list.collectionViewLayout.layoutAttributesForItem(at: path)
    else { return }
    let moved = placed.frame.minY - (list.contentOffset.y + anchorTop)
    guard abs(moved) > 0.5 else { return }
    let bottom = max(top, list.contentSize.height + list.adjustedContentInset.bottom - list.bounds.height)
    moving = true
    list.contentOffset.y = min(max(list.contentOffset.y + moved, top), bottom)
    moving = false
    NSLog("[Vespin] holdsPlace moved the offset %.1f pt for rows above", moved)
  }
}

// MARK: - Keeping the focused field in view

/// A list that keeps the field holding the keyboard over the keyboard as the row it stands in grows, as the system keeps a focused field in view, such as a feed card's box over which an `@` offers its list.
///
/// Note that a `List` scrolls a field into view as it takes the keyboard,
/// but not as the row around it grows afterwards: a feed card whose box
/// stands an `@`'s list over its field grows above the field and pushes it
/// down, under the keyboard. So the list carries a probe that keeps the
/// focused field and its row's height; as that row grows, it moves the
/// offset so a field pushed under the visible bottom, the keyboard's top
/// where the keyboard covers it, stands just over it again, the list it
/// grew above standing over it. A field the reader scrolled out of view is
/// theirs: it is left until they bring it back.
internal struct KeepsFieldInViewModifier: ViewModifier, Record {
  func body(content: Content) -> some View {
    content.background(KeepsFieldInViewProbe())
  }
}

/// The probe a list carries: an empty view behind it that watches the list's collection view each time it's placed.
private struct KeepsFieldInViewProbe: UIViewRepresentable {
  func makeUIView(context: Context) -> KeepsFieldInViewView {
    KeepsFieldInViewView()
  }

  func updateUIView(_ view: KeepsFieldInViewView, context: Context) {
    view.watch()
  }
}

/// How far over the visible bottom a field is lifted to.
private let fieldMargin: CGFloat = 8

private extension UIResponder {
  /// The responder that answered the last ask for the first one.
  nonisolated(unsafe) private static weak var answered: UIResponder?

  /// The app's first responder, such as the field holding the keyboard; none where nothing holds it.
  static func vespinFirst() -> UIResponder? {
    answered = nil
    UIApplication.shared.sendAction(#selector(UIResponder.vespinAnswerFirst), to: nil, from: nil, for: nil)
    return answered
  }

  /// Note that an action sent to no target goes to the first responder, which answers it here.
  @objc private func vespinAnswerFirst() {
    UIResponder.answered = self
  }
}

private final class KeepsFieldInViewView: UIView {
  /// The collection view watched, and what watches its offset and its content's size.
  private weak var list: UICollectionView?
  private var watches: [NSKeyValueObservation] = []
  /// What hears the keyboard come, move and go, and a field take or let go of it.
  private var keyboardWatches: [NSObjectProtocol] = []
  /// The keyboard's frame on the screen as it was last told, none while it is down.
  private var keyboard: CGRect?
  /// The field kept, and whether it is still held, which it is no longer once the reader scrolled it out of view.
  private weak var field: UIView?
  private var held = false
  /// The height of the field's row as last seen, so only that row's growth moves the field.
  private var fieldRow: CGFloat?
  /// Whether the offset is being moved here, so the move isn't read as a scroll.
  private var moving = false

  override init(frame: CGRect) {
    super.init(frame: frame)
    isUserInteractionEnabled = false
    isAccessibilityElement = false
    let center = NotificationCenter.default
    // Note that both are handed the main queue, where UIKit's views live, so each runs on the main actor.
    keyboardWatches = [
      center.addObserver(forName: UIResponder.keyboardWillChangeFrameNotification, object: nil, queue: .main) { [weak self] note in
        let frame = (note.userInfo?[UIResponder.keyboardFrameEndUserInfoKey] as? NSValue)?.cgRectValue
        MainActor.assumeIsolated { self?.keyboard = frame }
      },
      center.addObserver(forName: UIResponder.keyboardWillHideNotification, object: nil, queue: .main) { [weak self] _ in
        MainActor.assumeIsolated { self?.keyboard = nil }
      },
      // Note that the field is marked where it stands once the keyboard has settled, since the list need not scroll for a field the keyboard came up under.
      center.addObserver(forName: UIResponder.keyboardDidChangeFrameNotification, object: nil, queue: .main) { [weak self] _ in
        MainActor.assumeIsolated { self?.mark() }
      },
    ] + [
      UITextView.textDidBeginEditingNotification, UITextView.textDidEndEditingNotification,
      UITextField.textDidBeginEditingNotification, UITextField.textDidEndEditingNotification,
    ].map { name in
      // Note that a field taken up as it takes the keyboard is marked where it stands then, since a tap from one row's field to another's moves neither the offset nor the keyboard, and a field first seen as its row grows would be read with that growth already in it.
      center.addObserver(forName: name, object: nil, queue: .main) { [weak self] _ in
        MainActor.assumeIsolated { self?.mark() }
      }
    }
  }

  required init?(coder: NSCoder) {
    nil
  }

  deinit {
    watches.forEach { $0.invalidate() }
    keyboardWatches.forEach { NotificationCenter.default.removeObserver($0) }
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    watch()
    // Note that the list's own collection view may be placed after its background, so the probe looks again once this pass settles.
    DispatchQueue.main.async { [weak self] in self?.watch() }
  }

  /// Watches the list's collection view, where it isn't watched already, only where exactly one collection view stands beside the probe.
  func watch() {
    guard window != nil else { return }
    let found = nearestScrollViews().compactMap { $0 as? UICollectionView }
    guard found.count == 1, let found = found.first else { return }
    if found === list { return }
    watches.forEach { $0.invalidate() }
    list = found
    watches = [
      found.observe(\.contentOffset) { [weak self] _, _ in
        MainActor.assumeIsolated { self?.mark() }
      },
      found.observe(\.contentSize) { [weak self] _, _ in
        MainActor.assumeIsolated { self?.keepNowAndSettled() }
      },
    ]
  }

  /// Keeps the field in view as the content's size changes, and again once this pass settles, since the field inside a row may be placed after the list hands its new size.
  private func keepNowAndSettled() {
    keep(settled: false)
    DispatchQueue.main.async { [weak self] in self?.keep(settled: true) }
  }

  /// The field holding the keyboard inside the list; none where the keyboard is held elsewhere or not at all.
  private func focusedField(in list: UICollectionView) -> UIView? {
    guard let field = UIResponder.vespinFirst() as? UIView, field.isDescendant(of: list) else { return nil }
    return field
  }

  /// The bottom of what the reader sees of the list around `field`, in its content's points: over its bar's and the keyboard's insets, and over the keyboard where it covers the field.
  ///
  /// Note that a keyboard docked at the list's foot hides all under its
  /// top, but an iPad's floating keyboard hides only what stands under it,
  /// so a field standing clear below one is in view and kept where it stands.
  private func visibleBottom(of list: UICollectionView, around field: CGRect) -> CGFloat {
    let bottom = list.contentOffset.y + list.bounds.height - list.adjustedContentInset.bottom
    guard let covering = keyboardFrame(in: list) else { return bottom }
    let docked = covering.maxY >= list.bounds.maxY - 1 && covering.intersects(list.bounds)
    guard docked || covering.intersects(field) else { return bottom }
    return min(bottom, covering.minY)
  }

  /// The keyboard's frame in the list's content's points, as the list stands scrolled now; none while it is down.
  private func keyboardFrame(in list: UICollectionView) -> CGRect? {
    guard let keyboard, let screen = list.window?.screen else { return nil }
    return list.convert(keyboard, from: screen.coordinateSpace)
  }

  /// Where the field stands in the list's content, the height of the row it stands in, and where the visible bottom around it stands; none where it stands in no row the list has laid out, or above the visible top.
  ///
  /// Note that the field's place is read from its row's layout, which the
  /// list has already moved by the time it hands the content's new size,
  /// rather than from its views, which it may not have placed yet in that
  /// update: a place read from the views went stale as `holdsPlace` moved
  /// the offset for rows above, and each probe then moved the list
  /// thousands of points against the other. The field is read by how far
  /// it stands over its row's foot, which the row's growth above it leaves
  /// as it was.
  private func standing(of field: UIView, in list: UICollectionView) -> (rect: CGRect, row: CGFloat, bottom: CGFloat)? {
    var ancestor = field.superview
    while let current = ancestor, !(current is UICollectionViewCell) { ancestor = current.superview }
    guard let cell = ancestor as? UICollectionViewCell, let path = list.indexPath(for: cell),
      let row = list.collectionViewLayout.layoutAttributesForItem(at: path)
    else { return nil }
    let inCell = field.convert(field.bounds, to: cell)
    let overFoot = cell.bounds.maxY - inCell.maxY
    // Note that a field standing past its row's foot was placed before its row was, so it is read again once the row is.
    guard overFoot >= 0 else { return nil }
    let rect = CGRect(
      x: row.frame.minX + inCell.minX, y: row.frame.maxY - overFoot - inCell.height,
      width: inCell.width, height: inCell.height)
    guard rect.minY >= list.contentOffset.y + list.adjustedContentInset.top else { return nil }
    return (rect, row.frame.height, visibleBottom(of: list, around: rect))
  }

  /// Takes up the field holding the keyboard as it changes, held, since a field that takes the keyboard is meant to be seen, and its row's height.
  private func take(_ focused: UIView?, in list: UICollectionView) {
    guard focused !== field else { return }
    field = focused
    held = focused != nil
    fieldRow = nil
    guard let focused, let stands = standing(of: focused, in: list) else { return }
    fieldRow = stands.row
  }

  /// Holds the field again as the list brings it into view, and lets it go once the reader scrolls it out of view.
  private func mark() {
    guard !moving, let list else { return }
    take(focusedField(in: list), in: list)
    guard let field else { return }
    // Note that the row's height is left to `keep`, since `holdsPlace` may move the offset within the very update that grew the row, before `keep` reads it.
    if let stands = standing(of: field, in: list), stands.rect.maxY <= stands.bottom {
      held = true
    } else if list.isTracking || list.isDragging || list.isDecelerating {
      held = false
    }
  }

  /// Moves the offset so a field its own row's growth pushed under the visible bottom stands just over it again.
  ///
  /// Note that only the field's own row growing moves it, since rows
  /// landing or measured above are `holdsPlace`'s to hold. And the field is
  /// lifted just over the visible bottom rather than back where it stood,
  /// since the list grown above it then keeps the most room under the bar:
  /// lifted back where it stood, a tall `@` list ran under the iPhone Duo's
  /// large title, and its first person could not be tapped.
  ///
  /// Note that a row read as grown with its field still in view keeps the
  /// height it had before, unless this is the read after the pass settled,
  /// since the list may size the row before it moves the field inside it,
  /// and a height taken then would leave the settled read no growth to lift
  /// the field by.
  private func keep(settled: Bool) {
    guard !moving, let list, !list.isTracking, !list.isDragging, !list.isDecelerating else { return }
    take(focusedField(in: list), in: list)
    guard let field, let stands = standing(of: field, in: list) else { return }
    let grew = fieldRow.map { stands.row > $0 + 0.5 } ?? false
    let under = stands.rect.maxY > stands.bottom
    if !grew || under || settled { fieldRow = stands.row }
    guard grew, held, under else { return }
    let target = stands.bottom - list.contentOffset.y - fieldMargin
    var moved = stands.rect.maxY - list.contentOffset.y - target
    let top = -list.adjustedContentInset.top
    let bottom = max(top, list.contentSize.height + list.adjustedContentInset.bottom - list.bounds.height)
    let now = list.contentOffset.y
    var offset = min(max(now + moved, top), bottom)
    // Note that a floating keyboard the field was pushed past may stand over where the lift would land it, which scrolls with the offset: the field is lifted over the keyboard there, or, where the end of the list holds the lift short of it, set in the room under the keyboard, as near its foot as fits.
    if let covering = keyboardFrame(in: list), stands.rect.intersects(covering.offsetBy(dx: 0, dy: offset - now)) {
      moved = max(moved, stands.rect.maxY + fieldMargin - covering.minY)
      offset = min(max(now + moved, top), bottom)
      if stands.rect.intersects(covering.offsetBy(dx: 0, dy: offset - now)) {
        let view = list.bounds.height - list.adjustedContentInset.bottom
        let below = min(max(stands.rect.maxY + fieldMargin - view, top), bottom)
        if stands.rect.minY >= covering.maxY + below - now { offset = below }
      }
    }
    moving = true
    list.contentOffset.y = offset
    moving = false
    moved = offset - now
    NSLog("[Vespin] keepsFieldInView moved the offset %.1f pt to keep the focused field over the keyboard", moved)
  }
}

// MARK: - Drag

/// A view dragged out as its link, which another app takes as a URL and a place in this one reads back (`DropLinkModifier`).
internal struct DragLinkModifier: ViewModifier, Record {
  @Field var url: String = ""

  func body(content: Content) -> some View {
    if let link = URL(string: url), !url.isEmpty {
      content.onDrag { NSItemProvider(object: link as NSURL) }
    } else {
      content
    }
  }
}

// MARK: - Drop

/// The files kept from one drop, by the place each was dropped in, written from the item providers' own queues.
private final class DroppedFiles: @unchecked Sendable {
  private let lock = NSLock()
  private var kept: [Int: String] = [:]

  func keep(_ uri: String, at index: Int) {
    lock.lock()
    kept[index] = uri
    lock.unlock()
  }

  func inOrder() -> [String] {
    lock.lock()
    defer { lock.unlock() }
    return kept.keys.sorted().compactMap { kept[$0] }
  }
}

/// A dropped picture kept as a JPEG under the app's temporary folder, or nothing where it could not be read as a picture.
private func keepPicture(at url: URL) -> URL? {
  guard let image = UIImage(contentsOfFile: url.path),
        let jpeg = image.jpegData(compressionQuality: droppedPictureQuality) else {
    return nil
  }
  let kept = FileManager.default.temporaryDirectory
    .appendingPathComponent(UUID().uuidString)
    .appendingPathExtension("jpg")
  do {
    try jpeg.write(to: kept)
    return kept
  } catch {
    return nil
  }
}

/// Pictures dropped on a view, from Photos, Files, or another app: each kept as a JPEG, then handed to JavaScript together as file addresses, in the order they were dropped, with how many were dropped, so one that could not be kept is said rather than lost.
internal struct DropPicturesModifier: ViewModifier, Record {
  var eventDispatcher: EventDispatcher?

  init() {}

  init(from params: Dict, appContext: AppContext, eventDispatcher: EventDispatcher) throws {
    try self = .init(from: params, appContext: appContext)
    self.eventDispatcher = eventDispatcher
  }

  func body(content: Content) -> some View {
    content.onDrop(of: [UTType.image], isTargeted: nil) { providers in
      let pictures = providers.filter { $0.hasItemConformingToTypeIdentifier(UTType.image.identifier) }
      if pictures.isEmpty {
        return false
      }
      let dispatcher = eventDispatcher
      let files = DroppedFiles()
      let group = DispatchGroup()
      for (index, provider) in pictures.enumerated() {
        group.enter()
        // Note that the file a provider hands over is deleted once its handler returns, so it is copied before then.
        _ = provider.loadFileRepresentation(forTypeIdentifier: UTType.image.identifier) { url, _ in
          if let url, let kept = keepPicture(at: url) {
            files.keep(kept.absoluteString, at: index)
          }
          group.leave()
        }
      }
      let dropped = pictures.count
      group.notify(queue: .main) {
        // Note that the event is typed, since a literal mixing a list and a count infers no type of its own.
        let event: [String: Any] = ["uris": files.inOrder(), "dropped": dropped]
        dispatcher?([ModifierName.dropPictures: event])
      }
      return true
    }
  }
}

/// A link dropped on a view, such as a task's row dragged onto a section, handed to JavaScript as its address.
internal struct DropLinkModifier: ViewModifier, Record {
  var eventDispatcher: EventDispatcher?

  init() {}

  init(from params: Dict, appContext: AppContext, eventDispatcher: EventDispatcher) throws {
    try self = .init(from: params, appContext: appContext)
    self.eventDispatcher = eventDispatcher
  }

  func body(content: Content) -> some View {
    content.onDrop(of: [UTType.url], isTargeted: nil) { providers in
      guard let provider = providers.first(where: { $0.canLoadObject(ofClass: NSURL.self) }) else {
        return false
      }
      let dispatcher = eventDispatcher
      _ = provider.loadObject(ofClass: NSURL.self) { reading, _ in
        guard let link = (reading as? NSURL)?.absoluteString else {
          return
        }
        DispatchQueue.main.async {
          dispatcher?([ModifierName.dropLink: ["url": link]])
        }
      }
      return true
    }
  }
}
