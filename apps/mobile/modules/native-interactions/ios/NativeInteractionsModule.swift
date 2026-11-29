// NativeInteractionsModule.swift -- the SwiftUI modifiers @expo/ui lacks, registered with its modifier registry so `@repo/ui-native` can hand them to any view: the keyboard focus's ring left off a list's row, a bar's subtitle under its title, some of its words in colors of their own, and a picture before it, a column's or a stack screen's, the latter's title standing at the bar's leading edge where asked, a list handed to the stack's bar so its large title collapses and its search field tucks away as it scrolls, React Native's presses inside a SwiftUI host canceled as the scroll views around it start to scroll, a list's rows set in from its sides while it keeps its width, a row dragged out as its link, pictures dropped from Photos or Files, a link dropped on a place, and a row's long press menu, preview, swipes, and VoiceOver Actions and a section header's menu built from data (`RowMenu.swift`); a view of React Native views a long press opens UIKit's own menu on, such as a mention's chip (`ContextMenuView.swift`); and lowering the keyboard whatever field holds it.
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
  static let columnSubtitle = "vespinColumnSubtitle"
  static let stackSubtitle = "vespinStackSubtitle"
  static let stackScrollEdge = "vespinStackScrollEdge"
  static let scrollCancelsPresses = "vespinScrollCancelsPresses"
  static let sideMargins = "vespinSideMargins"
  static let dragLink = "vespinDragLink"
  static let dropPictures = "vespinDropPictures"
  static let dropLink = "vespinDropLink"
  static let rowMenu = RowMenuModifier.name
  static let rowSwipes = RowSwipesModifier.name
  static let rowHeard = RowHeardModifier.name
  static let headerMenu = HeaderMenuModifier.name
  static let all = [
    cellFocusRingOff, columnSubtitle, stackSubtitle, stackScrollEdge, scrollCancelsPresses, sideMargins, dragLink,
    dropPictures, dropLink, rowMenu, rowSwipes, rowHeard, headerMenu,
  ]
}

/// How a dropped picture is kept for JavaScript to read: a JPEG at the quality the photo picker reads one at (`use-attached-pictures.ts`).
private let droppedPictureQuality: CGFloat = 0.7

public final class NativeInteractionsModule: Module {
  public func definition() -> ModuleDefinition {
    Name("NativeInteractions")

    // Note that the modifiers are registered as the module is made, before any view draws, as the registry asks.
    OnCreate {
      ViewModifierRegistry.register(ModifierName.cellFocusRingOff) { params, appContext, _ in
        return try CellFocusRingOffModifier(from: params, appContext: appContext)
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
      ViewModifierRegistry.register(ModifierName.scrollCancelsPresses) { params, appContext, _ in
        return try ScrollCancelsPressesModifier(from: params, appContext: appContext)
      }
      ViewModifierRegistry.register(ModifierName.sideMargins) { params, appContext, _ in
        return try SideMarginsModifier(from: params, appContext: appContext)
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
    }

    OnDestroy {
      ModifierName.all.forEach { ViewModifierRegistry.unregister($0) }
    }

    // A view of React Native views that a long press opens UIKit's own menu on, from a menu's tree (`ContextMenuView.swift`).
    View(ContextMenuView.self) {
      Events("onPressPlace")

      Prop("menu") { (view: ContextMenuView, menu: String) in
        view.menu = menu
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
/// the words; it clears that title as it clears its subtitle.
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
  @Field var runs: [SubtitleRun] = []

  func body(content: Content) -> some View {
    content.background(
      StackSubtitleProbe(
        subtitle: subtitle,
        inked: inkedSubtitle(),
        leading: leading,
        title: title,
        titleMark: titleMark,
        titleGap: titleGap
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

/// The probe a screen carries: an empty view that writes its subtitle to the stack's item each time it's placed or redrawn.
private struct StackSubtitleProbe: UIViewRepresentable {
  let subtitle: String
  let inked: AttributedString?
  let leading: Bool
  let title: String
  let titleMark: String
  let titleGap: Double

  func makeUIView(context: Context) -> StackSubtitleView {
    StackSubtitleView()
  }

  func updateUIView(_ view: StackSubtitleView, context: Context) {
    view.leading = leading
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
    guard let marked, let picture = UIImage(named: marked.mark, in: nil, compatibleWith: traitCollection) else {
      if let writtenTitle, held.attributedTitle == writtenTitle { held.attributedTitle = nil }
      writtenTitle = nil
      return
    }
    let font = UIFont.preferredFont(forTextStyle: .headline)
    let side = font.lineHeight
    // Note that the bar's title drops kerning, so the gap is blank canvas on the picture's trailing side.
    let gap = CGFloat(marked.gap)
    let spaced = UIGraphicsImageRenderer(size: CGSize(width: side + gap, height: side)).image { _ in
      picture.draw(in: CGRect(x: 0, y: 0, width: side, height: side))
    }
    let attachment = NSTextAttachment(image: spaced.withRenderingMode(picture.renderingMode))
    // Note that a bound's origin is measured up from the baseline, so the picture's middle stands on the middle of the title's capitals.
    attachment.bounds = CGRect(x: 0, y: (font.capHeight - side) / 2, width: side + gap, height: side)
    let built = NSMutableAttributedString(attachment: attachment)
    built.append(NSAttributedString(string: marked.title))
    // Note that the item takes Swift's attributed string, so the attachment crosses as UIKit's own attribute, and a title that cannot cross is left plain.
    guard let title = try? AttributedString(built, including: \.uiKit) else { return }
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
/// screen that stands a large title or a search field in its bar, so a
/// SwiftUI split view's own columns, which SwiftUI follows itself, and a
/// pushed page's plain inline bar are left as they were.
///
/// Note that a pushed page's search field under its inline title, such as a
/// pull request's Find a file, is the system's own to tuck away as the list
/// scrolls and to stand over the list's top edge effect, which UIKit does
/// only for the scroll view it follows: unfollowed, the field stood still
/// over the rows, a row's words drawn clear through it.
internal struct StackScrollEdgeModifier: ViewModifier, Record {
  func body(content: Content) -> some View {
    content.background(StackScrollEdgeProbe())
  }
}

/// The probe a list carries: an empty view behind it that hands the list's scroll view to the stack's screen each time it's placed or laid out.
private struct StackScrollEdgeProbe: UIViewRepresentable {
  func makeUIView(context: Context) -> StackScrollEdgeView {
    StackScrollEdgeView()
  }

  func updateUIView(_ view: StackScrollEdgeView, context: Context) {
    view.handOver()
  }
}

private final class StackScrollEdgeView: UIView {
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

  /// Sets the list's scroll view as the top edge's on the screen whose bar follows a scroll, where it isn't already.
  func handOver() {
    guard window != nil, let screen = followingScreen(), let scrollView = nearestScrollView() else { return }
    if screen.contentScrollView(for: .top) === scrollView { return }
    screen.setContentScrollView(scrollView, for: .top)
  }

  /// The react-native-screens screen above the probe, past the hosting controller standing inside it, where its bar follows a scroll: it stands a large title or a search field.
  private func followingScreen() -> UIViewController? {
    var responder: UIResponder? = next
    while let current = responder {
      if let controller = current as? UIViewController, let stack = controller.parent as? UINavigationController {
        let native = NSStringFromClass(type(of: stack)).hasPrefix("RNS")
        let item = controller.navigationItem
        let follows = item.largeTitleDisplayMode == .always || item.searchController != nil
        return native && follows ? controller : nil
      }
      responder = current.next
    }
    return nil
  }

  /// The scroll view nearest the probe: the first found under the closest of its ancestors that holds one, which is the list it stands behind.
  private func nearestScrollView() -> UIScrollView? {
    var ancestor = superview
    while let current = ancestor {
      if let found = firstScrollView(under: current) { return found }
      if current.next is UIViewController { return nil }
      ancestor = current.superview
    }
    return nil
  }

  /// The first scroll view under `view`, breadth first, passing over the probe itself.
  private func firstScrollView(under view: UIView) -> UIScrollView? {
    var queue = view.subviews.filter { $0 !== self }
    while !queue.isEmpty {
      let next = queue.removeFirst()
      if let scrollView = next as? UIScrollView { return scrollView }
      queue.append(contentsOf: next.subviews)
    }
    return nil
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
/// task's page opened its description's editor. The views carry a probe that
/// watches the pan of every scroll view they stand in and, as one begins,
/// cancels the touches of the touch handlers above it, as React Native
/// cancels its own (`_cancelTouches`: disabled, then enabled again), so the
/// presses get a touch cancel and run nothing, whichever press they are.
internal struct ScrollCancelsPressesModifier: ViewModifier, Record {
  func body(content: Content) -> some View {
    content.background(ScrollCancelsPressesProbe())
  }
}

/// The probe hosted views carry: an empty view behind them that watches the scroll views it stands in each time it's placed, since a list reuses its cells.
private struct ScrollCancelsPressesProbe: UIViewRepresentable {
  func makeUIView(context: Context) -> ScrollCancelsPressesView {
    ScrollCancelsPressesView()
  }

  func updateUIView(_ view: ScrollCancelsPressesView, context: Context) {}
}

private final class ScrollCancelsPressesView: UIView {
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
