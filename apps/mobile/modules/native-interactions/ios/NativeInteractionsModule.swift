import ExpoModulesCore
import ExpoUI
import SwiftUI
import UIKit
import UniformTypeIdentifiers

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
  static let keepsPlace = "vespinKeepsPlace"
  static let opensOnRow = "vespinOpensOnRow"
  static let floatingFieldRoom = "vespinFloatingFieldRoom"
  static let keepsFieldInView = "vespinKeepsFieldInView"
  static let dragLink = "vespinDragLink"
  static let dropPictures = "vespinDropPictures"
  static let dropLink = "vespinDropLink"
  static let dropOnRow = "vespinDropOnRow"
  static let rowMenu = RowMenuModifier.name
  static let rowSwipes = RowSwipesModifier.name
  static let rowHeard = RowHeardModifier.name
  static let headerMenu = HeaderMenuModifier.name
  static let rowTime = RowTimeModifier.name
  static let codeWords = CodeWordsModifier.name
  static let workingBreath = WorkingBreathModifier.name
  static let dictationWave = DictationWaveModifier.name
  static let sparedMarks = SparedMarksModifier.name
  static let cornerDot = CornerDotModifier.name
  static let replayPrivate = ReplayPrivateModifier.name
  static let replayShownGlyph = ReplayShownGlyphModifier.name
  static let all = [
    cellFocusRingOff, prominentInk, fillOffProminence, columnSubtitle, stackSubtitle, stackScrollEdge, sideMargins, rowMinHeight, holdsPlace,
    keepsPlace, opensOnRow, floatingFieldRoom, keepsFieldInView, dragLink, dropPictures, dropLink, dropOnRow, rowMenu, rowSwipes, rowHeard, headerMenu,
    rowTime, codeWords, workingBreath, dictationWave, sparedMarks, cornerDot, replayPrivate, replayShownGlyph,
  ]
}

private let droppedPictureQuality: CGFloat = 0.7

public final class NativeInteractionsModule: Module {
  private var filePicker: FilePickerSession?

  public func definition() -> ModuleDefinition {
    Name("NativeInteractions")

    Events(InputWatch.tappedEvent, InputWatch.menuShownEvent)

    OnCreate {
      InputWatch.module = self
      InputWatch.start()
      SettledKeyboard.start()
      EditingField.start()
      VespinFocusRemoval.start()
      ReplayChrome.start()
      ReplayPrivateFields.start()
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
      ViewModifierRegistry.register(ModifierName.keepsPlace) { params, appContext, _ in
        return try KeepsPlaceModifier(from: params, appContext: appContext)
      }
      ViewModifierRegistry.register(ModifierName.opensOnRow) { params, appContext, _ in
        return try OpensOnRowModifier(from: params, appContext: appContext)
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
      ViewModifierRegistry.register(ModifierName.dropOnRow) { params, appContext, eventDispatcher in
        return try DropOnRowModifier(from: params, appContext: appContext, eventDispatcher: eventDispatcher)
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
      ViewModifierRegistry.register(ModifierName.codeWords) { params, appContext, _ in
        return try CodeWordsModifier(from: params, appContext: appContext)
      }
      ViewModifierRegistry.register(ModifierName.workingBreath) { params, appContext, _ in
        return try WorkingBreathModifier(from: params, appContext: appContext)
      }
      ViewModifierRegistry.register(ModifierName.dictationWave) { params, appContext, _ in
        return try DictationWaveModifier(from: params, appContext: appContext)
      }
      ViewModifierRegistry.register(ModifierName.sparedMarks) { params, appContext, _ in
        return try SparedMarksModifier(from: params, appContext: appContext)
      }
      ViewModifierRegistry.register(ModifierName.cornerDot) { params, appContext, _ in
        return try CornerDotModifier(from: params, appContext: appContext)
      }
      ViewModifierRegistry.register(ModifierName.replayPrivate) { params, appContext, _ in
        return try ReplayPrivateModifier(from: params, appContext: appContext)
      }
      ViewModifierRegistry.register(ModifierName.replayShownGlyph) { params, appContext, _ in
        return try ReplayShownGlyphModifier(from: params, appContext: appContext)
      }
    }

    OnDestroy {
      ModifierName.all.forEach { ViewModifierRegistry.unregister($0) }
    }

    View(ScrollCancelsPressesView.self) {
      Prop("heldForMenu") { (view: ScrollCancelsPressesView, held: Bool) in
        view.heldForMenu = held
      }
    }

    View(ContextMenuView.self) {
      Events("onPressPlace", "onPressPreview", "onTap")

      Prop("menu") { (view: ContextMenuView, menu: String) in
        view.menu = menu
      }

      Prop("taps") { (view: ContextMenuView, taps: Bool) in
        view.taps = taps
      }

      Prop("corner") { (view: ContextMenuView, corner: Double) in
        view.corner = CGFloat(corner)
      }

      Prop("liftGround") { (view: ContextMenuView, color: UIColor?) in
        view.liftGround = color ?? .clear
      }
    }

    View(MessageBarView.self) {
      Events("onPressQuick", "onPressMore")

      Prop("quick") { (view: MessageBarView, quick: String) in
        view.quick = quick
      }

      Prop("more") { (view: MessageBarView, more: String) in
        view.more = more
      }

      Prop("row") { (view: MessageBarView, row: String) in
        view.row = row
      }

      AsyncFunction("toggle") { (view: MessageBarView) in
        view.toggle()
      }
    }

    View(MessageWordsView.self) {
      Events("onCopyMarkdown")

      Prop("row") { (view: MessageWordsView, row: String) in
        view.row = row
      }

      Prop("markdown") { (view: MessageWordsView, markdown: String) in
        view.markdown = markdown
      }
    }

    View(MenuButtonView.self) {
      Events("onPressPlace")

      Prop("menu") { (view: MenuButtonView, menu: String) in
        view.menu = menu
      }

      Prop("heard") { (view: MenuButtonView, heard: String) in
        view.button.accessibilityLabel = heard
      }

      Prop("buttonId") { (view: MenuButtonView, id: String?) in
        view.button.accessibilityIdentifier = id
      }
    }

    View(RowDragDropView.self) {
      Events("onTargeted", "onDropped")

      Prop("link") { (view: RowDragDropView, link: String?) in
        view.link = link.flatMap { URL(string: $0) }
      }

      Prop("takes") { (view: RowDragDropView, takes: RowDropTakes?) in
        view.takes = takes
      }
    }

    View(DottedGlyphView.self) {
      Prop("glyph") { (view: DottedGlyphView, glyph: String) in
        view.glyph = glyph
      }

      Prop("ink") { (view: DottedGlyphView, ink: UIColor) in
        view.ink = ink
      }

      Prop("dotInk") { (view: DottedGlyphView, ink: UIColor) in
        view.dotInk = ink
      }

      Prop("dotSize") { (view: DottedGlyphView, size: Double) in
        view.dotSize = CGFloat(size)
      }

      Prop("gap") { (view: DottedGlyphView, gap: Double) in
        view.gap = CGFloat(gap)
      }
    }

    AsyncFunction("lowerKeyboard") { () -> Bool in
      let windows = UIApplication.shared.connectedScenes
        .compactMap { $0 as? UIWindowScene }
        .flatMap { $0.windows }
      let lowered = windows.reduce(false) { ended, window in window.endEditing(true) || ended }
      NSLog("[Vespin] lowerKeyboard ended editing: %@", lowered ? "yes" : "no")
      return lowered
    }.runOnQueue(.main)

    AsyncFunction("cameraAvailable") { () -> Bool in
      UIImagePickerController.isSourceTypeAvailable(.camera)
    }.runOnQueue(.main)

    AsyncFunction("pickFiles") { (allowMultiple: Bool, promise: Promise) in
      let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
      let front = scenes.filter { $0.activationState == .foregroundActive }
      let window =
        front.flatMap(\.windows).first(where: \.isKeyWindow)
        ?? scenes.flatMap(\.windows).first(where: \.isKeyWindow)
      var presenter = window?.rootViewController
      while let shown = presenter?.presentedViewController, !shown.isBeingDismissed {
        presenter = shown
      }
      guard let presenter, presenter.viewIfLoaded?.window != nil,
            presenter.presentedViewController == nil else {
        promise.resolve([[String: String]]())
        return
      }
      let picker = UIDocumentPickerViewController(forOpeningContentTypes: [.item], asCopy: true)
      picker.allowsMultipleSelection = allowMultiple
      let session = FilePickerSession { [weak self] picked in
        self?.filePicker = nil
        promise.resolve(picked)
      }
      self.filePicker = session
      picker.delegate = session
      picker.presentationController?.delegate = session
      presenter.present(picker, animated: true)
    }.runOnQueue(.main)
  }
}

private final class FilePickerSession: NSObject, UIDocumentPickerDelegate, UIAdaptivePresentationControllerDelegate {
  private var finish: (([[String: String]]) -> Void)?

  init(finish: @escaping ([[String: String]]) -> Void) {
    self.finish = finish
  }

  private func complete(_ urls: [URL]) {
    guard let finish else { return }
    self.finish = nil
    let files: [[String: String]] = urls.map { url in
      let mime = UTType(filenameExtension: url.pathExtension)?.preferredMIMEType ?? "application/octet-stream"
      return [
        "uri": url.absoluteString,
        "name": url.lastPathComponent,
        "mimeType": mime,
      ]
    }
    finish(files)
  }

  func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
    complete(urls)
  }

  func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) {
    complete([])
  }

  func presentationControllerDidDismiss(_ presentationController: UIPresentationController) {
    complete([])
  }
}

internal struct CellFocusRingOffModifier: ViewModifier, Record {
  func body(content: Content) -> some View {
    content.background(CellFocusEffectOff())
  }
}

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

  func clearCellFocusEffect() {
    var view = superview
    while let current = view, !(current is UICollectionViewCell) {
      view = current.superview
    }
    (view as? UICollectionViewCell)?.focusEffect = nil
  }
}

internal struct ProminentInkModifier: ViewModifier, Record {
  @Field var color: UIColor? = nil
  @Field var secondary: Bool = false
  @Field var tint: Bool = false

  func body(content: Content) -> some View {
    content.modifier(ProminentInk(own: ownInk, tint: tint))
  }

  private var ownInk: AnyShapeStyle {
    if secondary { return AnyShapeStyle(HierarchicalShapeStyle.secondary) }
    return AnyShapeStyle(Color(uiColor: color ?? .label))
  }
}

private struct ProminentInk: ViewModifier {
  let own: AnyShapeStyle
  let tint: Bool
  @Environment(\.backgroundProminence) private var prominence

  func body(content: Content) -> some View {
    let ink = prominence == .increased ? AnyShapeStyle(HierarchicalShapeStyle.primary) : own
    return content.modifier(InkStanding(ink: ink, tint: tint))
  }
}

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

internal struct FillOffProminenceModifier: ViewModifier, Record {
  @Field var color: UIColor? = nil

  func body(content: Content) -> some View {
    content.modifier(FillOffProminence(fill: color.map { Color(uiColor: $0) }))
  }
}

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

internal struct ColumnSubtitleModifier: ViewModifier, Record {
  @Field var subtitle: String = ""

  func body(content: Content) -> some View {
    content.navigationSubtitle(subtitle)
  }
}

internal struct StackSubtitleModifier: ViewModifier, Record {
  @Field var subtitle: String = ""
  @Field var leading: Bool = false
  @Field var title: String = ""
  @Field var titleMark: String = ""
  @Field var titleGap: Double = 0
  @Field var titleMarkInk: String = ""
  @Field var titleMarkInkDark: String = ""
  @Field var titleEmoji: String = ""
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
        titleInk: titleMarkInk.isEmpty ? nil : TitleMarkInk(light: titleMarkInk, dark: titleMarkInkDark),
        titleEmoji: titleEmoji.isEmpty ? nil : titleEmoji
      )
    )
  }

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

internal struct SubtitleRun: Record {
  @Field var text: String = ""
  @Field var color: UIColor? = nil
}

private struct TitleMarkInk: Equatable {
  let light: String
  let dark: String

  func color(for traits: UITraitCollection) -> UIColor {
    UIColor(vespinHex: traits.userInterfaceStyle == .dark ? dark : light)
  }
}

private struct MarkedTitle: Equatable {
  let title: String
  let mark: String
  let gap: Double
  let ink: TitleMarkInk?
}

private let emojiFaceScale: CGFloat = 0.84

private func emojiFaceImage(_ emoji: String, side: CGFloat) -> UIImage {
  let words = NSAttributedString(string: emoji, attributes: [.font: UIFont.systemFont(ofSize: side * emojiFaceScale)])
  let drawn = words.size()
  let image = UIGraphicsImageRenderer(size: CGSize(width: side, height: side)).image { _ in
    words.draw(at: CGPoint(x: (side - drawn.width) / 2, y: (side - drawn.height) / 2))
  }
  return image.withRenderingMode(.alwaysOriginal)
}

private struct StackSubtitleProbe: UIViewRepresentable {
  let subtitle: String
  let inked: AttributedString?
  let leading: Bool
  let title: String
  let titleMark: String
  let titleGap: Double
  let titleInk: TitleMarkInk?
  let titleEmoji: String?

  func makeUIView(context: Context) -> StackSubtitleView {
    StackSubtitleView()
  }

  func updateUIView(_ view: StackSubtitleView, context: Context) {
    view.leading = leading
    view.titleEmoji = titleEmoji
    view.marked = titleMark.isEmpty || title.isEmpty ? nil : MarkedTitle(title: title, mark: titleMark, gap: titleGap, ink: titleInk)
    view.inked = inked
    view.subtitle = subtitle
  }

  static func dismantleUIView(_ view: StackSubtitleView, coordinator: ()) {
    view.clear()
  }
}

private final class StackSubtitleView: UIView {
  private weak var item: UINavigationItem?
  private var written: String?
  private var styleFound: UINavigationItem.ItemStyle?
  private var writtenTitle: AttributedString?
  private var writtenInked: AttributedString?

  var subtitle = "" {
    didSet { write() }
  }

  var inked: AttributedString? {
    didSet {
      if inked != oldValue { write() }
    }
  }

  var leading = false {
    didSet { write() }
  }

  var marked: MarkedTitle? {
    didSet {
      if marked != oldValue { write() }
    }
  }

  var titleEmoji: String? {
    didSet {
      if titleEmoji != oldValue { write() }
    }
  }

  override init(frame: CGRect) {
    super.init(frame: frame)
    isUserInteractionEnabled = false
    isAccessibilityElement = false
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

  private func ink(_ held: UINavigationItem, shown: String?) {
    guard shown != nil, let inked else {
      if let writtenInked, held.attributedSubtitle == writtenInked { held.attributedSubtitle = nil }
      writtenInked = nil
      return
    }
    held.attributedSubtitle = inked
    writtenInked = inked
  }

  private func lead(_ held: UINavigationItem) {
    let font = UIFont.preferredFont(forTextStyle: .headline)
    let side = font.lineHeight
    let drawnFace = titleEmoji.map { emojiFaceImage($0, side: side) }
    guard let marked, let picture = drawnFace ?? inkedMark(marked) else {
      if let writtenTitle, held.attributedTitle == writtenTitle { held.attributedTitle = nil }
      writtenTitle = nil
      return
    }
    let gap = CGFloat(marked.gap)
    let spaced = UIGraphicsImageRenderer(size: CGSize(width: side + gap, height: side)).image { _ in
      picture.draw(in: CGRect(x: 0, y: 0, width: side, height: side))
    }
    let attachment = NSTextAttachment(image: spaced.withRenderingMode(picture.renderingMode))
    attachment.bounds = CGRect(x: 0, y: (font.capHeight - side) / 2, width: side + gap, height: side)
    var title = AttributedString("\u{FFFC}")
    title[AttributeScopes.UIKitAttributes.AttachmentAttribute.self] = attachment
    title.append(AttributedString(marked.title))
    held.attributedTitle = title
    item = held
    writtenTitle = title
  }

  private func inkedMark(_ marked: MarkedTitle) -> UIImage? {
    guard let found = UIImage(named: marked.mark, in: nil, compatibleWith: traitCollection) else { return nil }
    guard let ink = marked.ink else { return found }
    return found.withTintColor(ink.color(for: traitCollection), renderingMode: .alwaysOriginal)
  }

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

internal struct StackScrollEdgeModifier: ViewModifier, Record {
  @Field var inline: Bool = false

  func body(content: Content) -> some View {
    content.background(StackScrollEdgeProbe(inline: inline))
  }
}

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
    DispatchQueue.main.async { [weak self] in self?.handOver() }
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    handOver()
  }

  func handOver() {
    guard window != nil, let screen = followingScreen(), let scrollView = nearestScrollView() else { return }
    if screen.contentScrollView(for: .top) === scrollView { return }
    screen.setContentScrollView(scrollView, for: .top)
  }

  private func followingScreen() -> UIViewController? {
    var responder: UIResponder? = next
    while let current = responder {
      if let controller = current as? UIViewController, let stack = controller.parent as? UINavigationController {
        let native = NSStringFromClass(type(of: stack)).hasPrefix("RNS")
        let item = controller.navigationItem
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
  func nearestScrollView() -> UIScrollView? {
    nearestScrollViews().first
  }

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

final class ScrollCancelsPressesView: ExpoView {
  var heldForMenu = false {
    didSet { guardHeld() }
  }

  private weak var guarded: UIView?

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
    guardHeld()
  }

  override func willMove(toSuperview newSuperview: UIView?) {
    super.willMove(toSuperview: newSuperview)
    if newSuperview !== guarded { releaseHeld() }
  }

  private func guardHeld() {
    guard heldForMenu, window != nil, let hosted = superview else {
      releaseHeld()
      return
    }
    if guarded === hosted { return }
    releaseHeld()
    MenuHoldGuard.guarding(hosted)
    guarded = hosted
  }

  private func releaseHeld() {
    guard let held = guarded else { return }
    MenuHoldGuard.release(held)
    guarded = nil
  }
}

@MainActor
private final class ScrollPressCanceler: NSObject {
  private static var key: UInt8 = 0

  static func watch(_ scrollView: UIScrollView) {
    if objc_getAssociatedObject(scrollView, &key) != nil { return }
    let canceler = ScrollPressCanceler()
    scrollView.panGestureRecognizer.addTarget(canceler, action: #selector(panned(_:)))
    objc_setAssociatedObject(scrollView, &key, canceler, .OBJC_ASSOCIATION_RETAIN_NONATOMIC)
  }

  @objc private func panned(_ pan: UIPanGestureRecognizer) {
    guard pan.state == .began else { return }
    cancelReactPresses(above: pan.view?.superview)
  }
}

internal struct SideMarginsModifier: ViewModifier, Record {
  @Field var length: CGFloat = 0

  func body(content: Content) -> some View {
    content.contentMargins(.horizontal, length, for: .scrollContent)
  }
}

internal struct FloatingFieldRoomModifier: ViewModifier, Record {
  func body(content: Content) -> some View {
    content.modifier(FloatingFieldRoom())
  }
}

private struct FloatingFieldRoom: ViewModifier {
  @State private var room: CGFloat = 0
  @State private var inset: CGFloat = 0

  func body(content: Content) -> some View {
    content
      .onGeometryChange(for: CGFloat.self, of: { proxy in proxy.safeAreaInsets.bottom }) { inset = $0 }
      .contentMargins(.bottom, room, for: .scrollContent)
      .contentMargins(.bottom, room, for: .scrollIndicators)
      .background(FloatingFieldRoomProbe(room: $room, inset: inset))
  }
}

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
  var onRoom: ((CGFloat) -> Void)?
  private var keyboard: CGRect?
  private var told: CGFloat = 0
  var inset: CGFloat = 0

  override init(frame: CGRect) {
    super.init(frame: frame)
    isUserInteractionEnabled = false
    isAccessibilityElement = false
    keyboard = SettledKeyboard.frame
    let center = NotificationCenter.default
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

  func measure() {
    let next = fieldRoom()
    guard abs(next - told) > 0.5 else { return }
    told = next
    DispatchQueue.main.async { [weak self] in self?.onRoom?(next) }
  }

  private func fieldRoom() -> CGFloat {
    guard let window, let keyboard, let list = nearestScrollViews().first,
      let field = EditingField.field as? UISearchTextField, field.isFirstResponder, field.window === window
    else { return 0 }
    let screen = window.windowScene?.screen ?? window.screen
    let keyboardTop = window.convert(keyboard, from: screen.coordinateSpace).minY
    let listFrame = list.convert(list.bounds, to: nil)
    let fieldFrame = field.convert(field.bounds, to: nil)
    let onKeyboard = fieldFrame.maxY <= keyboardTop + 1 && fieldFrame.minY < keyboardTop
    let overFoot = fieldFrame.midY > listFrame.midY && fieldFrame.minY < listFrame.maxY
    guard onKeyboard, overFoot else { return 0 }
    return max(0, listFrame.maxY - inset - fieldFrame.minY)
  }
}

enum EditingField {
  nonisolated(unsafe) private(set) static weak var field: UITextField?

  nonisolated(unsafe) private static var started = false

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

enum SettledKeyboard {
  nonisolated(unsafe) private(set) static var frame: CGRect?

  nonisolated(unsafe) private static var started = false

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

internal struct RowMinHeightModifier: ViewModifier, Record {
  @Field var height: CGFloat = 0

  func body(content: Content) -> some View {
    content.environment(\.defaultMinListRowHeight, height)
  }
}

internal struct HoldsPlaceModifier: ViewModifier, Record {
  @Field var keys: [String] = []
  @Field var lead: Int = 0
  @Field var keyed: Bool = false

  func body(content: Content) -> some View {
    content.background(HoldsPlaceProbe(rows: keyed ? KeyedRows(keys: keys, lead: lead) : nil))
  }
}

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

private enum KeptRow {
  case lead(Int)
  case key(String)
  case tail(Int)
}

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

private let provenMajorVersion = 27

private final class HoldsPlaceView: UIView {
  private weak var list: UICollectionView?
  private var watches: [NSKeyValueObservation] = []
  private weak var anchor: UICollectionViewCell?
  private var anchorTop: CGFloat = 0
  var rows: KeyedRows?
  private var kept: KeptRow?
  private var moving = false
  private var focusWatches: [NSObjectProtocol] = []

  override init(frame: CGRect) {
    super.init(frame: frame)
    isUserInteractionEnabled = false
    isAccessibilityElement = false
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
    DispatchQueue.main.async { [weak self] in self?.watch() }
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    watch()
  }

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

  private func topOffset(of list: UICollectionView) -> CGFloat {
    -list.adjustedContentInset.top
  }

  private func mark() {
    guard !moving, let list else { return }
    let visibleTop = list.contentOffset.y + list.adjustedContentInset.top
    let top = focusedRow(in: list) ?? list.visibleCells
      .filter { $0.frame.maxY > visibleTop }
      .min { $0.frame.minY < $1.frame.minY }
    let path = top.flatMap { list.indexPath(for: $0) }
    anchor = top
    anchorTop = (placedTop(of: top, at: path, in: list) ?? 0) - list.contentOffset.y
    kept = path.flatMap { keptRow(at: $0, in: list) }
  }

  private func placedTop(of cell: UICollectionViewCell?, at path: IndexPath?, in list: UICollectionView) -> CGFloat? {
    guard let path, let placed = list.collectionViewLayout.layoutAttributesForItem(at: path) else {
      return cell?.frame.minY
    }
    return placed.frame.minY
  }

  private func focusedRow(in list: UICollectionView) -> UICollectionViewCell? {
    guard let field = UIResponder.vespinFirst() as? UIView, field.isDescendant(of: list) else { return nil }
    var ancestor = field.superview
    while let current = ancestor, !(current is UICollectionViewCell) { ancestor = current.superview }
    guard let cell = ancestor as? UICollectionViewCell, list.visibleCells.contains(cell) else { return nil }
    return cell
  }

  private func keyedRows(of list: UICollectionView) -> (rows: KeyedRows, count: Int)? {
    guard let rows, list.numberOfSections == 1 else { return nil }
    let count = list.numberOfItems(inSection: 0)
    guard count >= rows.lead + rows.count else { return nil }
    return (rows, count)
  }

  private func keptRow(at path: IndexPath, in list: UICollectionView) -> KeptRow? {
    guard let keyed = keyedRows(of: list) else { return nil }
    let (rows, count) = keyed
    let item = path.item
    if item < rows.lead { return .lead(item) }
    if item >= rows.lead + rows.count { return .tail(count - item) }
    return .key(rows.keys[item - rows.lead])
  }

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

  private func anchorPlace(in list: UICollectionView) -> IndexPath? {
    if let kept, keyedRows(of: list) != nil { return place(of: kept, in: list) }
    return anchor.flatMap { list.indexPath(for: $0) }
  }

  private func hold() {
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

internal struct KeepsPlaceModifier: ViewModifier, Record {
  func body(content: Content) -> some View {
    content.background(KeepsPlaceProbe())
  }
}

private struct KeepsPlaceProbe: UIViewRepresentable {
  func makeUIView(context: Context) -> KeepsPlaceView {
    KeepsPlaceView()
  }

  func updateUIView(_ view: KeepsPlaceView, context: Context) {
    view.watch()
  }
}

private final class KeepsPlaceView: UIView {
  private weak var list: UICollectionView?
  private var offsetWatch: NSKeyValueObservation?
  private var kept: CGFloat?
  private var moving = false
  private var settling = false

  override init(frame: CGRect) {
    super.init(frame: frame)
    isUserInteractionEnabled = false
    isAccessibilityElement = false
  }

  required init?(coder: NSCoder) {
    nil
  }

  deinit {
    offsetWatch?.invalidate()
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    watch()
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    watch()
    keep()
  }

  func watch() {
    guard window != nil, ProcessInfo.processInfo.operatingSystemVersion.majorVersion == provenMajorVersion else { return }
    let found = nearestScrollViews().compactMap { $0 as? UICollectionView }
    guard found.count == 1, let found = found.first, found !== list else { return }
    offsetWatch?.invalidate()
    list = found
    kept = nil
    offsetWatch = found.observe(\.contentOffset) { [weak self] _, _ in
      MainActor.assumeIsolated { self?.keep() }
    }
    keep()
  }

  private func transition() -> (any UIViewControllerTransitionCoordinator)? {
    var responder: UIResponder? = next
    while let current = responder {
      if let controller = current as? UIViewController, controller.parent is UINavigationController {
        guard let coordinator = controller.transitionCoordinator else { return nil }
        let moving = [UITransitionContextViewControllerKey.from, .to].map { coordinator.viewController(forKey: $0) }
        return moving.contains { $0 === controller } ? coordinator : nil
      }
      responder = current.next
    }
    return nil
  }

  private func keep() {
    guard !moving, let list else { return }
    guard !driven(list), let coordinator = transition() else {
      kept = list.contentOffset.y
      return
    }
    settle(after: coordinator)
    restore(list)
  }

  private func driven(_ list: UICollectionView) -> Bool {
    if list.isTracking || list.isDragging || list.isDecelerating { return true }
    guard let field = UIResponder.vespinFirst() as? UIView else { return false }
    return field.isDescendant(of: list)
  }

  private func settle(after coordinator: any UIViewControllerTransitionCoordinator) {
    guard !settling else { return }
    settling = true
    let queued = coordinator.animate(alongsideTransition: nil) { [weak self] _ in
      MainActor.assumeIsolated {
        guard let self else { return }
        self.settling = false
        guard let list = self.list else { return }
        if self.driven(list) {
          self.kept = list.contentOffset.y
        } else {
          self.restore(list)
        }
      }
    }
    if !queued { settling = false }
  }

  private func restore(_ list: UICollectionView) {
    guard let kept else { return }
    let top = -list.adjustedContentInset.top
    let bottom = max(top, list.contentSize.height + list.adjustedContentInset.bottom - list.bounds.height)
    let placed = min(max(kept, top), bottom)
    let moved = placed - list.contentOffset.y
    guard abs(moved) > 0.5 else { return }
    moving = true
    list.contentOffset.y = placed
    moving = false
    NSLog("[Vespin] keepsPlace restored the offset %.1f pt", moved)
  }
}

internal struct OpensOnRowModifier: ViewModifier, Record {
  @Field var row: String = ""
  @Field var ready: Bool = false

  func body(content: Content) -> some View {
    OpensOnRow(row: row, ready: ready) { content }
  }
}

private struct OpensOnRow<Content: View>: View {
  let row: String
  let ready: Bool
  @ViewBuilder let content: () -> Content
  @State private var opened = false

  var body: some View {
    ScrollViewReader { list in
      content()
        .onChange(of: ready, initial: true) {
          guard ready, !opened else { return }
          opened = true
          DispatchQueue.main.async { list.scrollTo(row, anchor: .center) }
        }
    }
  }
}

internal struct KeepsFieldInViewModifier: ViewModifier, Record {
  func body(content: Content) -> some View {
    content.background(KeepsFieldInViewProbe())
  }
}

private struct KeepsFieldInViewProbe: UIViewRepresentable {
  func makeUIView(context: Context) -> KeepsFieldInViewView {
    KeepsFieldInViewView()
  }

  func updateUIView(_ view: KeepsFieldInViewView, context: Context) {
    view.watch()
  }
}

private let fieldMargin: CGFloat = 8

private extension UIResponder {
  nonisolated(unsafe) private static weak var answered: UIResponder?

  static func vespinFirst() -> UIResponder? {
    answered = nil
    UIApplication.shared.sendAction(#selector(UIResponder.vespinAnswerFirst), to: nil, from: nil, for: nil)
    return answered
  }

  @objc private func vespinAnswerFirst() {
    UIResponder.answered = self
  }
}

private final class KeepsFieldInViewView: UIView {
  private weak var list: UICollectionView?
  private var watches: [NSKeyValueObservation] = []
  private var keyboardWatches: [NSObjectProtocol] = []
  private var keyboard: CGRect?
  private weak var field: UIView?
  private var held = false
  private var fieldRow: CGFloat?
  private var moving = false

  override init(frame: CGRect) {
    super.init(frame: frame)
    isUserInteractionEnabled = false
    isAccessibilityElement = false
    let center = NotificationCenter.default
    keyboardWatches = [
      center.addObserver(forName: UIResponder.keyboardWillChangeFrameNotification, object: nil, queue: .main) { [weak self] note in
        let frame = (note.userInfo?[UIResponder.keyboardFrameEndUserInfoKey] as? NSValue)?.cgRectValue
        MainActor.assumeIsolated { self?.keyboard = frame }
      },
      center.addObserver(forName: UIResponder.keyboardWillHideNotification, object: nil, queue: .main) { [weak self] _ in
        MainActor.assumeIsolated { self?.keyboard = nil }
      },
      center.addObserver(forName: UIResponder.keyboardDidChangeFrameNotification, object: nil, queue: .main) { [weak self] _ in
        MainActor.assumeIsolated { self?.mark() }
      },
    ] + [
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
    keyboardWatches.forEach { NotificationCenter.default.removeObserver($0) }
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    watch()
    DispatchQueue.main.async { [weak self] in self?.watch() }
  }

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

  private func keepNowAndSettled() {
    keep(settled: false)
    DispatchQueue.main.async { [weak self] in self?.keep(settled: true) }
  }

  private func focusedField(in list: UICollectionView) -> UIView? {
    guard let field = UIResponder.vespinFirst() as? UIView, field.isDescendant(of: list) else { return nil }
    return field
  }

  private func visibleBottom(of list: UICollectionView, around field: CGRect) -> CGFloat {
    let bottom = list.contentOffset.y + list.bounds.height - list.adjustedContentInset.bottom
    guard let covering = keyboardFrame(in: list) else { return bottom }
    let docked = covering.maxY >= list.bounds.maxY - 1 && covering.intersects(list.bounds)
    guard docked || covering.intersects(field) else { return bottom }
    return min(bottom, covering.minY)
  }

  private func keyboardFrame(in list: UICollectionView) -> CGRect? {
    guard let keyboard, let screen = list.window?.screen else { return nil }
    return list.convert(keyboard, from: screen.coordinateSpace)
  }

  private func standing(of field: UIView, in list: UICollectionView) -> (rect: CGRect, row: CGFloat, bottom: CGFloat)? {
    var ancestor = field.superview
    while let current = ancestor, !(current is UICollectionViewCell) { ancestor = current.superview }
    guard let cell = ancestor as? UICollectionViewCell, let path = list.indexPath(for: cell),
      let row = list.collectionViewLayout.layoutAttributesForItem(at: path)
    else { return nil }
    let inCell = field.convert(field.bounds, to: cell)
    let overFoot = cell.bounds.maxY - inCell.maxY
    guard overFoot >= 0 else { return nil }
    let rect = CGRect(
      x: row.frame.minX + inCell.minX, y: row.frame.maxY - overFoot - inCell.height,
      width: inCell.width, height: inCell.height)
    guard rect.minY >= list.contentOffset.y + list.adjustedContentInset.top else { return nil }
    return (rect, row.frame.height, visibleBottom(of: list, around: rect))
  }

  private func take(_ focused: UIView?, in list: UICollectionView) {
    guard focused !== field else { return }
    field = focused
    held = focused != nil
    fieldRow = nil
    guard let focused, let stands = standing(of: focused, in: list) else { return }
    fieldRow = stands.row
  }

  private func mark() {
    guard !moving, let list else { return }
    take(focusedField(in: list), in: list)
    guard let field else { return }
    if let stands = standing(of: field, in: list), stands.rect.maxY <= stands.bottom {
      held = true
    } else if list.isTracking || list.isDragging || list.isDecelerating {
      held = false
    }
  }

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
        _ = provider.loadFileRepresentation(forTypeIdentifier: UTType.image.identifier) { url, _ in
          if let url, let kept = keepPicture(at: url) {
            files.keep(kept.absoluteString, at: index)
          }
          group.leave()
        }
      }
      let dropped = pictures.count
      group.notify(queue: .main) {
        let event: [String: Any] = ["uris": files.inOrder(), "dropped": dropped]
        dispatcher?([ModifierName.dropPictures: event])
      }
      return true
    }
  }
}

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

let rowDropTypes: [UTType] = [.image, .url, .plainText, .data]

private enum RowDropKind {
  case picture, link, text, file
}

private func rowDropKind(of provider: NSItemProvider, taking takes: RowDropTakes) -> RowDropKind? {
  if takes == .link { return provider.canLoadObject(ofClass: NSURL.self) ? .link : nil }
  if provider.hasItemConformingToTypeIdentifier(UTType.image.identifier) { return .picture }
  let fileLink = provider.hasItemConformingToTypeIdentifier(UTType.fileURL.identifier)
  if provider.hasItemConformingToTypeIdentifier(UTType.url.identifier), !fileLink { return .link }
  if provider.hasItemConformingToTypeIdentifier(UTType.plainText.identifier), !fileLink, provider.suggestedName == nil {
    return .text
  }
  if provider.hasItemConformingToTypeIdentifier(UTType.data.identifier) { return .file }
  return nil
}

private final class RowDropped: @unchecked Sendable {
  private let lock = NSLock()
  private var pictures: [Int: String] = [:]
  private var files: [Int: [String: String]] = [:]
  private var texts: [Int: String] = [:]
  private var unreadable = 0

  func keepPicture(_ uri: String, at index: Int) {
    lock.lock()
    pictures[index] = uri
    lock.unlock()
  }

  func keepFile(_ file: [String: String], at index: Int) {
    lock.lock()
    files[index] = file
    lock.unlock()
  }

  func keepText(_ text: String, at index: Int) {
    lock.lock()
    texts[index] = text
    lock.unlock()
  }

  func missed() {
    lock.lock()
    unreadable += 1
    lock.unlock()
  }

  func event() -> [String: Any] {
    lock.lock()
    defer { lock.unlock() }
    return [
      "pictures": pictures.keys.sorted().compactMap { pictures[$0] },
      "files": files.keys.sorted().compactMap { files[$0] },
      "texts": texts.keys.sorted().compactMap { texts[$0] },
      "unreadable": unreadable,
    ]
  }
}

private func keepDroppedFile(at url: URL, named name: String) -> URL? {
  let ext = (name as NSString).pathExtension.isEmpty ? url.pathExtension : (name as NSString).pathExtension
  var kept = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
  if !ext.isEmpty { kept = kept.appendingPathExtension(ext) }
  do {
    try FileManager.default.copyItem(at: url, to: kept)
    return kept
  } catch {
    return nil
  }
}

private func droppedFileName(_ provider: NSItemProvider, _ url: URL, _ type: UTType?) -> String {
  let suggested = provider.suggestedName ?? url.deletingPathExtension().lastPathComponent
  let base = suggested.isEmpty ? url.deletingPathExtension().lastPathComponent : suggested
  if !(base as NSString).pathExtension.isEmpty { return base }
  let ext = url.pathExtension.isEmpty ? type?.preferredFilenameExtension ?? "" : url.pathExtension
  return ext.isEmpty ? base : "\(base).\(ext)"
}

private func readRowDrop(
  _ provider: NSItemProvider,
  as kind: RowDropKind,
  at index: Int,
  into dropped: RowDropped,
  then done: @escaping @Sendable () -> Void
) {
  switch kind {
  case .picture:
    _ = provider.loadFileRepresentation(forTypeIdentifier: UTType.image.identifier) { url, _ in
      if let url, let kept = keepPicture(at: url) {
        dropped.keepPicture(kept.absoluteString, at: index)
      } else {
        dropped.missed()
      }
      done()
    }
  case .link:
    _ = provider.loadObject(ofClass: NSURL.self) { reading, _ in
      if let link = (reading as? NSURL)?.absoluteString, !link.isEmpty {
        dropped.keepText(link, at: index)
      } else {
        dropped.missed()
      }
      done()
    }
  case .text:
    _ = provider.loadObject(ofClass: NSString.self) { reading, _ in
      if let text = reading as? String, !text.isEmpty {
        dropped.keepText(text, at: index)
      } else {
        dropped.missed()
      }
      done()
    }
  case .file:
    let identifier =
      provider.registeredTypeIdentifiers.first { UTType($0)?.conforms(to: .data) == true }
      ?? UTType.data.identifier
    let type = UTType(identifier)
    _ = provider.loadFileRepresentation(forTypeIdentifier: identifier) { url, _ in
      guard let url else {
        dropped.missed()
        done()
        return
      }
      let name = droppedFileName(provider, url, type)
      guard let kept = keepDroppedFile(at: url, named: name) else {
        dropped.missed()
        done()
        return
      }
      let mime =
        UTType(filenameExtension: (name as NSString).pathExtension)?.preferredMIMEType
        ?? type?.preferredMIMEType
        ?? "application/octet-stream"
      dropped.keepFile(["uri": kept.absoluteString, "name": name, "mimeType": mime], at: index)
      done()
    }
  }
}

internal struct DropOnRowModifier: ViewModifier, Record {
  @Field var fill: UIColor? = nil
  @Field var corner: Double = 0
  @Field var leading: Double = 0
  @Field var trailing: Double = 0
  @Field var vertical: Double = 0
  var eventDispatcher: EventDispatcher?

  init() {}

  init(from params: Dict, appContext: AppContext, eventDispatcher: EventDispatcher) throws {
    try self = .init(from: params, appContext: appContext)
    self.eventDispatcher = eventDispatcher
  }

  func body(content: Content) -> some View {
    content.modifier(
      DropOnRow(
        fill: fill.map { Color(uiColor: $0) } ?? Color(uiColor: .systemFill),
        corner: corner,
        insets: EdgeInsets(top: vertical, leading: leading, bottom: vertical, trailing: trailing),
        dispatcher: eventDispatcher
      )
    )
  }
}

private func readRowDrops(
  _ providers: [NSItemProvider],
  taking takes: RowDropTakes,
  then dispatch: @escaping ([String: Any]) -> Void
) -> Bool {
  let read = providers.compactMap { provider in rowDropKind(of: provider, taking: takes).map { (provider, $0) } }
  if read.isEmpty {
    return false
  }
  let dropped = RowDropped()
  let group = DispatchGroup()
  for (index, (provider, kind)) in read.enumerated() {
    group.enter()
    readRowDrop(provider, as: kind, at: index, into: dropped) { group.leave() }
  }
  group.notify(queue: .main) {
    dispatch(dropped.event())
  }
  return true
}

private struct DropOnRow: ViewModifier {
  let fill: Color
  let corner: Double
  let insets: EdgeInsets
  let dispatcher: EventDispatcher?
  @State private var targeted = false

  func body(content: Content) -> some View {
    let dispatcher = dispatcher
    return content
      .background {
        ZStack {
          if targeted {
            RoundedRectangle(cornerRadius: corner).fill(fill).padding(insets)
          }
          RowDropProbe(
            onTargeted: { targeted = $0 },
            onDrop: { event in dispatcher?([ModifierName.dropOnRow: event]) }
          )
          .allowsHitTesting(false)
          .accessibilityHidden(true)
        }
      }
  }
}

private struct RowDropProbe: UIViewRepresentable {
  let onTargeted: (Bool) -> Void
  let onDrop: ([String: Any]) -> Void

  func makeUIView(context: Context) -> RowDropProbeView {
    RowDropProbeView()
  }

  func updateUIView(_ view: RowDropProbeView, context: Context) {
    view.target.onTargeted = onTargeted
    view.target.onDrop = onDrop
    view.attach()
  }

  static func dismantleUIView(_ view: RowDropProbeView, coordinator: ()) {
    view.detach()
  }
}

final class RowDropTarget: NSObject, UIDropInteractionDelegate {
  var takes = RowDropTakes.anything
  var onTargeted: ((Bool) -> Void)?
  var onDrop: (([String: Any]) -> Void)?
  private var targeted = false

  private func mark(_ now: Bool) {
    guard now != targeted else { return }
    targeted = now
    onTargeted?(now)
  }

  func dropInteraction(_ interaction: UIDropInteraction, canHandle session: UIDropSession) -> Bool {
    session.hasItemsConforming(toTypeIdentifiers: takes.types.map(\.identifier))
  }

  func dropInteraction(_ interaction: UIDropInteraction, sessionDidUpdate session: UIDropSession) -> UIDropProposal {
    mark(true)
    return UIDropProposal(operation: .copy)
  }

  func dropInteraction(_ interaction: UIDropInteraction, sessionDidExit session: UIDropSession) {
    mark(false)
  }

  func dropInteraction(_ interaction: UIDropInteraction, sessionDidEnd session: UIDropSession) {
    mark(false)
  }

  func dropInteraction(_ interaction: UIDropInteraction, performDrop session: UIDropSession) {
    mark(false)
    let handler = onDrop
    _ = readRowDrops(session.items.map(\.itemProvider), taking: takes) { event in handler?(event) }
  }
}

private final class RowDropProbeView: UIView {
  let target = RowDropTarget()
  private lazy var interaction = UIDropInteraction(delegate: target)
  private weak var host: UIView?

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
    if window == nil {
      detach()
    } else {
      attach()
    }
  }

  func attach() {
    guard window != nil else { return }
    var view = superview
    while let current = view, !(current is UICollectionViewCell) {
      view = current.superview
    }
    guard let place = view ?? superview, place !== host else { return }
    detach()
    place.addInteraction(interaction)
    host = place
  }

  func detach() {
    host?.removeInteraction(interaction)
    host = nil
  }
}
