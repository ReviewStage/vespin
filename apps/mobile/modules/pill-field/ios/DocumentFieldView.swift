import ExpoModulesCore
import UIKit

struct DocumentValue: Convertible {
  let lines: [DocumentLine]
  let seen: Int

  static func convert(from value: Any?, appContext: AppContext) throws -> DocumentValue {
    guard let value = value as? [String: Any], let lines = value["lines"] as? [[String: Any]] else {
      throw Conversions.ConvertingException<DocumentValue>(value)
    }
    return DocumentValue(
      lines: try lines.map { try DocumentLine($0, appContext: appContext) },
      seen: value["seen"] as? Int ?? 0
    )
  }
}

struct FormatActRecord: Record {
  @Field var act: String = ""
  @Field var title: String = ""
  @Field var glyph: String = ""
}

struct CommentActRecord: Record {
  @Field var title: String = ""
  @Field var glyph: String = ""
}

struct FormatsRecord: Record {
  @Field var title: String = ""
  @Field var marks: [FormatActRecord] = []
  @Field var link: FormatActRecord? = nil
  @Field var mention: FormatActRecord? = nil
  @Field var blocksTitle: String = ""
  @Field var blocksGlyph: String = ""
  @Field var blocks: [FormatActRecord] = []
  @Field var indent: FormatActRecord? = nil
  @Field var outdent: FormatActRecord? = nil
}

enum DocumentFormat {
  case mark(String)
  case link
  case mention
  case indent
  case outdent
  case block(DocumentKind, level: Int?)

  init?(_ act: String) {
    if let style = MarkStyle(rawValue: act), [MarkStyle.strong, .emphasis, .strike, .code].contains(style) {
      self = .mark(act)
      return
    }

    switch act {
    case "link": self = .link
    case "mention": self = .mention
    case "indent": self = .indent
    case "outdent": self = .outdent
    case "heading-1": self = .block(.heading, level: 1)
    case "heading-2": self = .block(.heading, level: 2)
    case "heading-3": self = .block(.heading, level: 3)
    default:
      guard let kind = DocumentKind(rawValue: act), turnable.contains(kind) else { return nil }
      self = .block(kind, level: nil)
    }
  }
}

private let turnable: Set<DocumentKind> = [.paragraph, .heading, .bulletList, .orderedList, .taskList, .quote]

enum DocumentKind: String {
  case paragraph
  case heading
  case bulletList = "bullet-list"
  case orderedList = "ordered-list"
  case taskList = "task-list"
  case quote
  case code
  case rule
  case locked
}

enum ListMarker: String {
  case bullet
  case ordered
  case task

  init?(_ kind: DocumentKind) {
    switch kind {
    case .bulletList: self = .bullet
    case .orderedList: self = .ordered
    case .taskList: self = .task
    default: return nil
    }
  }

  var kind: DocumentKind {
    switch self {
    case .bullet: .bulletList
    case .ordered: .orderedList
    case .task: .taskList
    }
  }
}

final class LineFacts: NSObject {
  let block: Int
  let kind: String
  let level: Int?
  let start: Int?
  let language: String?
  let locked: String?
  let checked: Bool?
  let from: Int?
  let depth: Int?
  let marker: String?

  init(_ line: [String: Any]) {
    block = line["block"] as? Int ?? 0
    kind = line["kind"] as? String ?? DocumentKind.paragraph.rawValue
    level = line["level"] as? Int
    start = line["start"] as? Int
    language = line["language"] as? String
    locked = line["locked"] as? String
    checked = line["checked"] as? Bool
    from = line["from"] as? Int
    depth = line["depth"] as? Int
    marker = line["marker"] as? String
  }

  init(
    block: Int,
    kind: String,
    level: Int? = nil,
    start: Int? = nil,
    language: String? = nil,
    locked: String? = nil,
    checked: Bool? = nil,
    from: Int? = nil,
    depth: Int? = nil,
    marker: String? = nil
  ) {
    self.block = block
    self.kind = kind
    self.level = level
    self.start = start
    self.language = language
    self.locked = locked
    self.checked = checked
    self.from = from
    self.depth = depth
    self.marker = marker
  }

  var drawnKind: DocumentKind { DocumentKind(rawValue: kind) ?? .paragraph }

  var isListItem: Bool { ListMarker(drawnKind) != nil }

  var nesting: Int { isListItem ? max(0, depth ?? 0) : 0 }

  var itemKind: DocumentKind {
    guard nesting > 0 else { return drawnKind }
    return (marker.flatMap(ListMarker.init(rawValue:)) ?? .bullet).kind
  }

  func drawsAs(_ other: LineFacts) -> Bool {
    kind == other.kind && level == other.level && start == other.start && language == other.language
      && locked == other.locked && checked == other.checked && nesting == other.nesting
      && (nesting == 0 || itemKind == other.itemKind)
  }

  override func isEqual(_ object: Any?) -> Bool {
    guard let other = object as? LineFacts else { return false }
    return drawsAs(other) && block == other.block && from == other.from
  }

  override var hash: Int { block.hashValue ^ kind.hashValue }

  var told: [String: Any] {
    var facts: [String: Any] = ["block": block, "kind": kind]
    if let level { facts["level"] = level }
    if let start { facts["start"] = start }
    if let language { facts["language"] = language }
    if let locked { facts["locked"] = locked }
    if let checked { facts["checked"] = checked }
    if let from { facts["from"] = from }
    if nesting > 0 {
      facts["depth"] = nesting
      facts["marker"] = ListMarker(itemKind)?.rawValue ?? ListMarker.bullet.rawValue
    }
    return facts
  }
}

struct Card: Equatable {
  let source: String
  let title: String
  let detail: String

  init(_ card: [String: Any]) {
    source = card["source"] as? String ?? ""
    title = card["title"] as? String ?? ""
    detail = card["detail"] as? String ?? ""
  }
}

enum DocumentRun: Equatable {
  case words(String, marks: [String], link: String?)
  case pill(Pill)
  case card(Card)
  case media(MediaRun)
  case table(TableModel)

  init?(_ run: [String: Any], appContext: AppContext) throws {
    if let text = run["text"] as? String {
      self = .words(text, marks: run["marks"] as? [String] ?? [], link: run["link"] as? String)
    } else if let media = run["media"] as? [String: Any] {
      self = .media(MediaRun(media))
    } else if let table = run["table"] as? [String: Any] {
      self = .table(TableModel(table))
    } else if let pill = run["pill"] as? [String: Any] {
      self = .pill(Pill(try PillRecord.convert(from: pill, appContext: appContext)))
    } else if let card = run["card"] as? [String: Any] {
      self = .card(Card(card))
    } else {
      return nil
    }
  }

  var told: [String: Any] {
    switch self {
    case .words(let text, let marks, let link):
      var run: [String: Any] = ["text": text, "marks": marks]
      if let link { run["link"] = link }
      return run
    case .pill(let pill): return ["pill": ["markdown": pill.markdown]]
    case .card(let card): return ["card": ["source": card.source]]
    case .media(let media): return ["media": ["source": media.source]]
    case .table(let table): return ["table": ["source": table.source]]
    }
  }
}

struct DocumentLine {
  let facts: LineFacts
  let runs: [DocumentRun]

  init(_ line: [String: Any], appContext: AppContext) throws {
    facts = LineFacts(line)
    runs = try (line["runs"] as? [[String: Any]] ?? []).compactMap { try DocumentRun($0, appContext: appContext) }
  }

  init(facts: LineFacts, runs: [DocumentRun]) {
    self.facts = facts
    self.runs = runs
  }

  func drawsAs(_ other: DocumentLine) -> Bool {
    facts.drawsAs(other.facts) && runs == other.runs
  }

  func writesAs(_ other: DocumentLine) -> Bool {
    guard facts.drawsAs(other.facts), runs.count == other.runs.count else { return false }
    return zip(runs, other.runs).allSatisfy { run, next in
      if case .pill(let pill) = run, case .pill(let other) = next { return pill.markdown == other.markdown }
      return run == next
    }
  }

  var told: [String: Any] {
    var line = facts.told
    line["runs"] = runs.map(\.told)
    return line
  }
}

private let lineKey = NSAttributedString.Key("VespinLine")

private let linkKey = NSAttributedString.Key("VespinLink")

private struct ListRun {
  let kind: DocumentKind
  let start: Int
  var items: Int
}

private struct ListNesting {
  let block: Int
  let runs: [ListRun]
}

enum ItemMark: Equatable {
  case bullet(depth: Int)
  case number(Int)

  var next: ItemMark {
    switch self {
    case .bullet: self
    case .number(let number): .number(number + 1)
    }
  }
}

final class ItemMarkValue: NSObject {
  let mark: ItemMark
  let color: UIColor

  init(_ mark: ItemMark, color: UIColor) {
    self.mark = mark
    self.color = color
  }

  override func isEqual(_ object: Any?) -> Bool {
    guard let other = object as? ItemMarkValue else { return false }
    return other.mark == mark && other.color == color
  }

  override var hash: Int {
    switch mark {
    case .bullet(let depth): return depth
    case .number(let number): return 1_000 + number
    }
  }
}

let itemMarkKey = NSAttributedString.Key("dev.vespin.document.itemMark")

private enum MarkSize {
  static let gutter: CGFloat = 1.4
  static let gutterGap: CGFloat = 4
  static let bullet: CGFloat = 0.34
  static let bulletInset: CGFloat = 0.2
}

func listIndent() -> CGFloat {
  bodyFont().pointSize * MarkSize.gutter + MarkSize.gutterGap
}

func drawItemMark(_ mark: ItemMark, textStart: CGFloat, baseline: CGFloat, font: UIFont, color: UIColor) {
  let size = font.pointSize

  switch mark {
  case .bullet(let depth):
    let dot = size * MarkSize.bullet
    let middle = baseline - font.xHeight / 2
    let rect = CGRect(x: textStart - size * MarkSize.bulletInset - MarkSize.gutterGap - dot, y: middle - dot / 2, width: dot, height: dot)
    color.set()

    switch depth % 3 {
    case 0:
      UIBezierPath(ovalIn: rect).fill()
    case 1:
      let line = max(1, dot * 0.16)
      let ring = UIBezierPath(ovalIn: rect.insetBy(dx: line / 2, dy: line / 2))
      ring.lineWidth = line
      ring.stroke()
    default:
      UIBezierPath(rect: rect.insetBy(dx: dot * 0.08, dy: dot * 0.08)).fill()
    }
  case .number(let number):
    let face = UIFont.monospacedDigitSystemFont(ofSize: size, weight: .regular)
    let words = NSAttributedString(string: "\(number).", attributes: [.font: face, .foregroundColor: color])
    let width = words.size().width
    words.draw(at: CGPoint(x: textStart - MarkSize.gutterGap - width, y: baseline - face.ascender))
  }
}

private let codeFillKey = NSAttributedString.Key("VespinCodeFill")

private enum CodeFill {
  static let across: CGFloat = 2
  static let over: CGFloat = 0.22
  static let under: CGFloat = 0.25
  static let corner: CGFloat = 0.3
}

final class ItemMarkFragment: NSTextLayoutFragment {
  override var renderingSurfaceBounds: CGRect {
    let gutter = CGRect(x: -layoutFragmentFrame.minX, y: 0, width: layoutFragmentFrame.maxX, height: layoutFragmentFrame.height)
    return super.renderingSurfaceBounds.union(gutter)
  }

  private func drawCodeFills(at point: CGPoint, in context: CGContext) {
    for line in textLineFragments {
      let words = line.attributedString.string as NSString

      line.attributedString.enumerateAttribute(codeFillKey, in: line.characterRange) { value, range, _ in
        guard let color = value as? UIColor,
          let font = line.attributedString.attribute(.font, at: range.location, effectiveRange: nil) as? UIFont
        else { return }
        var end = NSMaxRange(range)
        while end > range.location, [0x20, 0x0A].contains(words.character(at: end - 1)) { end -= 1 }
        guard end > range.location else { return }

        let from = line.locationForCharacter(at: range.location).x
        let to = line.locationForCharacter(at: end).x
        let baseline = line.typographicBounds.minY + line.glyphOrigin.y
        let top = baseline - font.capHeight - font.pointSize * CodeFill.over
        let bottom = baseline + font.pointSize * CodeFill.under
        let start = line.typographicBounds.minX
        let left = max(-layoutFragmentFrame.minX, start + min(from, to) - CodeFill.across)
        let right = start + max(from, to) + CodeFill.across
        let box = CGRect(x: point.x + left, y: point.y + top, width: right - left, height: bottom - top)
        color.setFill()
        UIBezierPath(roundedRect: box, cornerRadius: font.pointSize * CodeFill.corner).fill()
      }
    }
  }

  override func draw(at point: CGPoint, in context: CGContext) {
    UIGraphicsPushContext(context)
    drawCodeFills(at: point, in: context)
    UIGraphicsPopContext()
    super.draw(at: point, in: context)
    guard let paragraph = textElement as? NSTextParagraph, let line = textLineFragments.first else { return }
    let text = paragraph.attributedString
    guard text.length > 0 else { return }
    var held: ItemMarkValue?

    text.enumerateAttribute(itemMarkKey, in: NSRange(location: 0, length: text.length)) { value, _, stop in
      guard let value = value as? ItemMarkValue else { return }
      held = value
      stop.pointee = true
    }

    guard let held else { return }
    let font = text.attribute(.font, at: 0, effectiveRange: nil) as? UIFont ?? bodyFont()
    let style = text.attribute(.paragraphStyle, at: 0, effectiveRange: nil) as? NSParagraphStyle
    let textStart = (style?.firstLineHeadIndent ?? 0) - layoutFragmentFrame.minX
    let baseline = line.typographicBounds.minY + line.glyphOrigin.y
    UIGraphicsPushContext(context)
    defer { UIGraphicsPopContext() }
    drawItemMark(held.mark, textStart: point.x + textStart, baseline: point.y + baseline, font: font, color: held.color)
  }
}

final class EndMarkView: UIView {
  var mark: ItemMark?
  var font: UIFont = bodyFont()
  var color: UIColor = .secondaryLabel
  var baseline: CGFloat = 0

  override init(frame: CGRect) {
    super.init(frame: frame)
    isOpaque = false
    backgroundColor = .clear
    isUserInteractionEnabled = false
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) {
    fatalError("An item's mark is never decoded.")
  }

  override func draw(_ rect: CGRect) {
    guard let mark else { return }
    drawItemMark(mark, textStart: bounds.width, baseline: baseline, font: font, color: color)
  }
}

private enum DocumentSpace {
  static let quoteIndent: CGFloat = 14
  static let blockGap: CGFloat = 10
  static let itemGapShare: CGFloat = 0.25
  static let cardHeight: CGFloat = 52
  static let cardRadius: CGFloat = 10
  static let cardPadding: CGFloat = 12
  static let caretClearance: CGFloat = 12
  static let offerSettle: TimeInterval = 0.1
  static let caretReveal: CGFloat = 48
}

final class TaskBoxAttachment: NSTextAttachment {
  let checked: Bool

  init(checked: Bool, look: Look) {
    self.checked = checked
    super.init(data: nil, ofType: nil)
    let configuration = UIImage.SymbolConfiguration(font: bodyFont(), scale: .medium)
    image = UIImage(systemName: checked ? "checkmark.square.fill" : "square", withConfiguration: configuration)?
      .withTintColor(checked ? look.text : look.placeholder, renderingMode: .alwaysOriginal)
    accessibilityLabel = checked ? "Done" : "Not done"
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) {
    fatalError("A task's box is never decoded.")
  }
}

final class BlockAttachment: NSTextAttachment {
  let card: Card?
  let look: Look

  init(card: Card?, look: Look) {
    self.card = card
    self.look = look
    super.init(data: nil, ofType: nil)
    accessibilityLabel = card.map { "\($0.title), \($0.detail)" } ?? "Divider"
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) {
    fatalError("A block is never decoded.")
  }

  override func viewProvider(
    for parentView: UIView?,
    location: any NSTextLocation,
    textContainer: NSTextContainer?
  ) -> NSTextAttachmentViewProvider? {
    let provider = BlockViewProvider(
      textAttachment: self,
      parentView: parentView,
      textLayoutManager: textContainer?.textLayoutManager,
      location: location
    )
    provider.tracksTextAttachmentViewBounds = true
    return provider
  }
}

final class BlockViewProvider: NSTextAttachmentViewProvider {
  override func loadView() {
    guard let attachment = textAttachment as? BlockAttachment else { return }
    view = BlockView(card: attachment.card, look: attachment.look)
  }

  override func attachmentBounds(
    for attributes: [NSAttributedString.Key: Any],
    location: any NSTextLocation,
    textContainer: NSTextContainer?,
    proposedLineFragment: CGRect,
    position: CGPoint
  ) -> CGRect {
    guard let attachment = textAttachment as? BlockAttachment else { return .zero }
    let width = max(proposedLineFragment.width - 1, 1)
    let font = attributes[.font] as? UIFont ?? bodyFont()

    if attachment.card == nil {
      return CGRect(x: 0, y: font.capHeight / 2, width: width, height: 1)
    }

    return CGRect(x: 0, y: font.descender, width: width, height: DocumentSpace.cardHeight)
  }
}

final class BlockView: UIView {
  init(card: Card?, look: Look) {
    super.init(frame: .zero)
    isUserInteractionEnabled = false
    isAccessibilityElement = false

    guard let card else {
      backgroundColor = look.placeholder
      return
    }

    backgroundColor = look.pillFill
    layer.cornerRadius = DocumentSpace.cardRadius
    layer.cornerCurve = .continuous
    let title = UILabel()
    title.text = card.title
    title.font = .preferredFont(forTextStyle: .subheadline).withWeight(.semibold)
    title.textColor = look.text
    let detail = UILabel()
    detail.text = card.detail
    detail.font = .preferredFont(forTextStyle: .footnote)
    detail.textColor = look.placeholder
    detail.lineBreakMode = .byTruncatingTail
    let stack = UIStackView(arrangedSubviews: [title, detail])
    stack.axis = .vertical
    stack.spacing = 2
    stack.translatesAutoresizingMaskIntoConstraints = false
    addSubview(stack)
    NSLayoutConstraint.activate([
      stack.leadingAnchor.constraint(equalTo: leadingAnchor, constant: DocumentSpace.cardPadding),
      stack.trailingAnchor.constraint(equalTo: trailingAnchor, constant: -DocumentSpace.cardPadding),
      stack.centerYAnchor.constraint(equalTo: centerYAnchor),
    ])
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) {
    fatalError("A block is never decoded.")
  }
}

extension UIFont {
  func withWeight(_ weight: UIFont.Weight) -> UIFont {
    .systemFont(ofSize: pointSize, weight: weight)
  }
}

final class DocumentFieldView: ExpoView, UITextViewDelegate, UIGestureRecognizerDelegate, UITextDragDelegate {
  let onLines = EventDispatcher()
  let onHeight = EventDispatcher()
  let onFocusChange = EventDispatcher()
  let onLinkAsk = EventDispatcher()
  let onMediaElsewhere = EventDispatcher()
  let onMediaFailed = EventDispatcher()
  let onCaret = EventDispatcher()
  let onCommentOpen = EventDispatcher()
  let onBlockComment = EventDispatcher()
  let onOpenMarked = EventDispatcher()

  private var marked: [(range: NSRange, id: String)] = []
  private var markedInk: UIColor = .systemOrange
  let onComment = EventDispatcher()
  let onOpenLink = EventDispatcher()
  let onOpenMedia = EventDispatcher()

  private let textView = DocumentTextView(usingTextLayoutManager: true)
  private let media = MediaShelf()
  private let tables = NSHashTable<UIView>.weakObjects()
  private let pills = NSHashTable<UIView>.weakObjects()
  private var pageScrolled: NSKeyValueObservation?
  private let comments = CommentMarks()

  private let placeholderLabel = UILabel()
  private let endMark = EndMarkView()

  private var changes = 0

  private var quiet = false

  private func quietly(_ edit: () -> Void) {
    let wasQuiet = quiet
    quiet = true
    defer { quiet = wasQuiet }
    edit()
  }

  private var typed: NSRange?

  private var landed: NSRange?

  var look = Look() {
    didSet {
      guard look != oldValue else { return }
      placeholderLabel.textColor = look.placeholder
      textView.tintColor = look.tint
      bar?.tintColor = look.text
      redraw(heldLines())
    }
  }

  var placeholder = "" {
    didSet {
      placeholderLabel.text = placeholder
      textView.accessibilityLabel = placeholder
    }
  }

  var editable = true {
    didSet { standEditable() }
  }

  var tapsToEdit = false {
    didSet {
      guard tapsToEdit != oldValue else { return }
      restTap.isEnabled = tapsToEdit
      if textView.textStorage.length > 0 { redraw(heldLines()) }
      textView.accessibilityCustomActions = tapsToEdit
        ? [UIAccessibilityCustomAction(name: "Edit") { [weak self] _ in self?.focusAtEnd(); return true }]
        : nil
      standEditable()
    }
  }

  private lazy var restTap: UITapGestureRecognizer = {
    let tap = UITapGestureRecognizer(target: self, action: #selector(pressedAtRest(_:)))
    tap.cancelsTouchesInView = false
    tap.delegate = self
    tap.isEnabled = false
    return tap
  }()

  private var typing: Bool {
    textView.isFirstResponder && (!tapsToEdit || keyboardTaken)
  }

  private var keyboardTaken = false

  private func standEditable() {
    textView.isEditable = editable && (!tapsToEdit || typing)
    standBar()
  }

  private func standBar() {
    let shown: UIView? = !tapsToEdit || keyboardTaken ? bar : nil
    guard textView.inputAccessoryView !== shown else { return }
    textView.inputAccessoryView = shown
    textView.reloadInputViews()
  }

  private func focusAtEnd() {
    editAt(textView.textStorage.length)
  }

  private func editAt(_ location: Int) {
    takeKeyboard(again: { [weak self] in self?.editAt(location) }) { [weak self] in
      guard let self else { return }
      self.textView.selectedRange = NSRange(location: min(location, self.textView.textStorage.length), length: 0)
    }
  }

  @objc private func pressedAtRest(_ tap: UITapGestureRecognizer) {
    guard tapsToEdit, tap.state == .ended, !typing else { return }
    let point = tap.location(in: textView)
    if openedViewAtRest(point) { return }
    if let at = pressedCharacter(point), openedAtRest(at, point: point) { return }
    guard editable else { return }
    let landed = textView.closestPosition(to: point) ?? textView.endOfDocument
    editAt(textView.offset(from: textView.beginningOfDocument, to: landed))
  }

  private func pressedCharacter(_ point: CGPoint) -> Int? {
    let length = textView.textStorage.length
    if let range = textView.characterRange(at: point) {
      let at = textView.offset(from: textView.beginningOfDocument, to: range.start)
      if at < length { return at }
    }
    guard let near = textView.closestPosition(to: point) else { return nil }
    let base = textView.offset(from: textView.beginningOfDocument, to: near)
    for at in [base, base - 1] where at >= 0 && at < length {
      guard let start = textView.position(from: textView.beginningOfDocument, offset: at),
        let end = textView.position(from: start, offset: 1),
        let range = textView.textRange(from: start, to: end)
      else { continue }
      if textView.firstRect(for: range).contains(point) { return at }
    }
    return nil
  }

  private func openedViewAtRest(_ point: CGPoint) -> Bool {
    let shown: [UIView] = pills.allObjects + media.shownViews()
    guard let pressed = shown.first(where: { $0.window != nil && !$0.isHidden && $0.convert($0.bounds, to: textView).contains(point) })
    else { return false }

    if let pill = pressed as? PillView { return pill.activates?() ?? false }

    if let picture = pressed as? MediaView, media.opensAtRest(picture.run.address) {
      onOpenMedia(["address": picture.run.address, "alt": picture.run.alt])
      return true
    }

    return false
  }

  private func openedAtRest(_ at: Int, point: CGPoint) -> Bool {
    let attributes = textView.textStorage.attributes(at: at, effectiveRange: nil)

    if attributes[.attachment] == nil, let thread = marked.first(where: { NSLocationInRange(at, $0.range) })?.id {
      onOpenMarked(["id": thread])
      return true
    }

    if let table = attributes[.attachment] as? TableAttachment, let address = table.shown?.link(at: point, from: textView) {
      onOpenLink(["address": address])
      return true
    }

    if let address = attributes[linkKey] as? String {
      onOpenLink(["address": address])
      return true
    }

    if let pill = attributes[.attachment] as? PillAttachment, let address = pillAddress(pill.pill.markdown) {
      onOpenLink(["address": address])
      return true
    }

    if let shown = attributes[.attachment] as? MediaAttachment, media.opensAtRest(shown.run.address) {
      onOpenMedia(["address": shown.run.address, "alt": shown.run.alt])
      return true
    }

    return false
  }

  func gestureRecognizer(_ gestureRecognizer: UIGestureRecognizer, shouldReceive touch: UITouch) -> Bool {
    if gestureRecognizer === restTap, typing { return false }
    var view = touch.view
    while let current = view, current !== textView {
      if current is UIControl { return false }
      view = current.superview
    }
    return true
  }

  func gestureRecognizer(
    _ gestureRecognizer: UIGestureRecognizer,
    shouldRecognizeSimultaneouslyWith other: UIGestureRecognizer
  ) -> Bool {
    true
  }

  var comment: CommentActRecord? {
    didSet { layComments() }
  }

  var blockComment: CommentActRecord? {
    didSet { followCaret() }
  }

  var commentable: Set<Int> = [] {
    didSet { followCaret() }
  }

  private var caretBlock: Int?

  private lazy var blockMenu: UIButton = {
    var configuration = UIButton.Configuration.plain()
    configuration.image = UIImage(systemName: "ellipsis", withConfiguration: UIImage.SymbolConfiguration(textStyle: .footnote))
    configuration.contentInsets = .zero
    let button = UIButton(configuration: configuration)
    button.showsMenuAsPrimaryAction = true
    button.accessibilityLabel = "Block actions"
    button.isHidden = true
    return button
  }()

  var keepClear: CGFloat? {
    didSet {
      guard keepClear != oldValue else { return }
      DispatchQueue.main.asyncAfter(deadline: .now() + DocumentSpace.offerSettle) { [weak self] in self?.keepCaretClear() }
    }
  }

  var fitsWords = false {
    didSet {
      guard fitsWords != oldValue else { return }
      textView.alwaysBounceVertical = !fitsWords
      textView.bounces = !fitsWords
      textView.showsVerticalScrollIndicator = !fitsWords
      laidWhole = false
      toldHeight = nil
      setNeedsLayout()
    }
  }

  private var toldHeight: CGFloat?

  private var laidHeight: CGFloat = 0

  private var focusWhenShown: (() -> Void)?

  private var retrying = false

  private var laidWhole = false

  var formats: FormatsRecord? {
    didSet { buildBar() }
  }

  private var bar: UIToolbar?
  private var barItems: [(act: String, item: UIBarButtonItem)] = []
  private var moveItems: (outdent: UIBarButtonItem, indent: UIBarButtonItem)?
  private var barInList = false

  private var typingMarks: (at: Int, marks: [String])?

  private var linkRange: NSRange?

  private var keyboardTop: CGFloat?

  private var linkWords: String?

  private var pendingLine: (at: Int, facts: LineFacts)?

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    textView.delegate = self
    textView.aroundCopy = { [weak self] copy in self?.copyUnmarked(copy) ?? copy() }
    textView.textDragDelegate = self
    textView.addGestureRecognizer(restTap)
    media.relay = { [weak self] address in self?.relayMedia(address) }
    media.elsewhere = { [weak self] address in self?.onMediaElsewhere(["address": address]) }
    media.failed = { [weak self] address, generation in self?.onMediaFailed(["address": address, "generation": generation]) }
    textView.textLayoutManager?.delegate = self
    textView.addSubview(endMark)
    endMark.isHidden = true
    textView.backgroundColor = .clear
    textView.contentInsetAdjustmentBehavior = .always
    textView.topEdgeEffect.style = .soft
    textView.textContainer.lineFragmentPadding = 0
    textView.allowsEditingTextAttributes = false
    textView.adjustsFontForContentSizeCategory = true
    textView.alwaysBounceVertical = true
    textView.keyboardDismissMode = .interactive
    textView.font = bodyFont()
    placeholderLabel.font = bodyFont()
    placeholderLabel.adjustsFontForContentSizeCategory = true
    placeholderLabel.isAccessibilityElement = false
    addSubview(textView)
    addSubview(placeholderLabel)

    NotificationCenter.default.addObserver(
      self,
      selector: #selector(keyboardMoved(_:)),
      name: UIResponder.keyboardWillChangeFrameNotification,
      object: nil
    )

    NotificationCenter.default.addObserver(
      self,
      selector: #selector(textEdited(_:)),
      name: NSTextStorage.didProcessEditingNotification,
      object: textView.textStorage
    )

    registerForTraitChanges([UITraitPreferredContentSizeCategory.self]) { (view: DocumentFieldView, _: UITraitCollection) in
      view.redraw(view.heldLines())
    }
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    if textView.frame.width != bounds.width { laidWhole = false }
    if textView.frame.size != bounds.size { forgetRestParagraphs() }
    textView.frame = bounds
    let resized = bounds.height != laidHeight
    laidHeight = bounds.height
    if resized, fitsWords, typing {
      DispatchQueue.main.async { [weak self] in self?.keepCaretClear() }
    }
    tellHeight()
    media.reckonNear()
    layComments()
    takeWaitingFocus()
    let line = ceil(bodyFont().lineHeight)
    placeholderLabel.frame = CGRect(
      x: textView.textContainerInset.left,
      y: textView.textContainerInset.top,
      width: bounds.width - textView.textContainerInset.left - textView.textContainerInset.right,
      height: line
    )
  }

  @objc private func textEdited(_ notification: Notification) {
    let storage = textView.textStorage
    guard !quiet, storage.editedMask.contains(.editedCharacters), storage.editedRange.location != NSNotFound,
      storage.editedRange.length > 0
    else { return }
    landed = storage.editedRange
  }

  @objc private func keyboardMoved(_ notification: Notification) {
    guard let frame = notification.userInfo?[UIResponder.keyboardFrameEndUserInfoKey] as? CGRect,
      let window
    else { return }
    let docked = window.convert(frame, from: window.screen.coordinateSpace)
    let atFoot = docked.height > 0 && docked.minY < window.bounds.maxY && docked.maxY >= window.bounds.maxY - 1
    keyboardTop = atFoot ? docked.minY : nil
    keepCaretClear()
  }

  private func keepCaretClear() {
    guard let window else { return }
    let mine = convert(bounds, to: window)
    let covered = fitsWords ? 0 : keyboardTop.map { max(0, min(mine.height, mine.maxY - $0)) } ?? 0
    textView.contentInset.bottom = covered
    textView.verticalScrollIndicatorInsets.bottom = covered
    guard typing, let end = textView.selectedTextRange?.end else { return }
    textView.scrollRangeToVisible(textView.selectedRange)
    let caret = textView.convert(textView.caretRect(for: end), to: window)
    guard let page = holdingScrollView() else { return }
    let frame = (page.superview ?? page).convert(page.frame, to: window)
    let keyboardEdge = keyboardTop.map { $0 - (keepClear ?? 0) } ?? .greatestFiniteMagnitude
    let higher = min(keyboardEdge, frame.maxY) - DocumentSpace.caretClearance
    let clear = max(higher, frame.minY + caret.height + DocumentSpace.caretClearance)
    guard caret.maxY > clear else { return }
    let line = page.convert(textView.caretRect(for: end), from: textView).maxY
    let lowest = max(0, page.contentSize.height + page.adjustedContentInset.bottom - page.bounds.height)
    let offset = min(line - (clear - frame.minY), lowest)
    guard offset > page.contentOffset.y else { return }
    page.setContentOffset(CGPoint(x: page.contentOffset.x, y: offset), animated: true)
  }

  private func tellHeight() {
    guard fitsWords, bounds.width > 0 else { return }
    let height = wordsHeight()
    if let toldHeight, abs(toldHeight - height) < 1 { return }
    toldHeight = height
    onHeight(["height": height])
  }

  private func wordsHeight() -> CGFloat {
    let insets = textView.textContainerInset.top + textView.textContainerInset.bottom
    guard let layout = textView.textLayoutManager, let content = layout.textContentManager else {
      return ceil(textView.sizeThatFits(CGSize(width: bounds.width, height: .greatestFiniteMagnitude)).height)
    }

    guard laidWhole else {
      layout.ensureLayout(for: layout.documentRange)
      laidWhole = true
      return ceil(wordsBottom(layout) + insets)
    }

    let string = textView.textStorage.string as NSString
    let caret = min(textView.selectedRange.location, string.length)
    let paragraph = string.paragraphRange(for: NSRange(location: caret, length: 0))

    if let start = content.location(content.documentRange.location, offsetBy: paragraph.location),
      let end = content.location(start, offsetBy: paragraph.length),
      let range = NSTextRange(location: start, end: end) {
      layout.ensureLayout(for: range)
    }

    return ceil(wordsBottom(layout) + insets)
  }

  private func wordsBottom(_ layout: NSTextLayoutManager) -> CGFloat {
    var last: CGFloat = 0

    layout.enumerateTextLayoutFragments(from: layout.documentRange.endLocation, options: [.reverse, .ensuresLayout]) { fragment in
      last = fragment.layoutFragmentFrame.maxY
      return false
    }

    return max(last, layout.usageBoundsForTextContainer.maxY)
  }

  private func holdingScrollView() -> UIScrollView? {
    var view = superview
    while let current = view {
      if let scroll = current as? UIScrollView { return scroll }
      view = current.superview
    }
    return nil
  }


  func take(_ lines: [DocumentLine], seen: Int) {
    guard seen >= changes else { return }
    let held = heldLines()

    if held.count == lines.count, zip(held, lines).allSatisfy({ $0.drawsAs($1) }) {
      relayFacts(lines)
      return
    }

    let looksOnly = held.count == lines.count && zip(held, lines).allSatisfy { $0.writesAs($1) }

    if textView.markedTextRange != nil, !looksOnly {
      quietly {
        textView.unmarkText()
      }
    }

    redraw(lines, keepUndo: looksOnly)
  }

  override var accessibilityElements: [Any]? {
    get {
      let standing: [UIView] = standingViews().filter { $0.window != nil }
      let placed = standing.map { (view: $0 as Any, top: convert($0.bounds, from: $0).minY) }
      guard tapsToEdit, !typing else {
        return [textView] + placed.sorted { $0.top < $1.top }.map { $0.view }
      }
      let paragraphs = restParagraphs().map { (view: $0 as Any, top: $0.accessibilityFrameInContainerSpace.minY) }
      let words = paragraphs.isEmpty ? [(view: textView as Any, top: CGFloat(0))] : paragraphs
      return (words + placed).sorted { $0.top < $1.top }.map { $0.view }
    }
    set {}
  }

  private var restKept: [UIAccessibilityElement]?

  private func restParagraphs() -> [UIAccessibilityElement] {
    if let restKept { return restKept }
    guard let layout = textView.textLayoutManager, let content = layout.textContentManager else { return [] }
    let string = textView.textStorage.string as NSString
    var elements: [UIAccessibilityElement] = []
    var location = 0

    while location < string.length {
      let paragraph = string.paragraphRange(for: NSRange(location: location, length: 0))
      location = NSMaxRange(paragraph)
      let words = heardWords(in: paragraph)
      guard !words.isEmpty,
        let start = content.location(content.documentRange.location, offsetBy: paragraph.location),
        let fragment = layout.textLayoutFragment(for: start)
      else { continue }
      let laid = fragment.layoutFragmentFrame.offsetBy(dx: textView.textContainerInset.left, dy: textView.textContainerInset.top)
      let element = RestParagraph(accessibilityContainer: self)
      element.accessibilityLabel = words
      element.accessibilityTraits = .staticText
      element.accessibilityHint = editable ? "Double-tap to edit." : nil
      let end = NSMaxRange(paragraph) - (string.substring(with: paragraph).hasSuffix("\n") ? 1 : 0)
      element.activates = { [weak self] in
        guard let self, self.editable else { return false }
        self.editAt(end)
        return true
      }
      element.accessibilityFrameInContainerSpace = textView.convert(laid, to: self)
      var offered: Set<String> = []
      element.accessibilityCustomActions = marked.compactMap { span in
        let within = NSIntersectionRange(span.range, paragraph)
        guard within.length > 0, offered.insert(span.id).inserted else { return nil }
        let words = string.substring(with: within).replacingOccurrences(of: "\u{FFFC}", with: "").trimmingCharacters(in: .whitespacesAndNewlines)
        return UIAccessibilityCustomAction(name: "Open comment on \(words)") { [weak self] _ in
          self?.onOpenMarked(["id": span.id])
          return true
        }
      }
      elements.append(element)
    }

    restKept = elements
    return elements
  }

  private func heardWords(in paragraph: NSRange) -> String {
    let storage = textView.textStorage
    var heard: [String] = []
    storage.enumerateAttribute(.attachment, in: paragraph) { attachment, range, _ in
      switch attachment {
      case is PillAttachment: break
      case let box as TaskBoxAttachment: heard.append(box.accessibilityLabel ?? "")
      case let block as BlockAttachment: if block.card != nil { heard.append(block.accessibilityLabel ?? "") }
      case is NSTextAttachment: break
      default: heard.append((storage.string as NSString).substring(with: range))
      }
    }
    return heard.joined(separator: " ").trimmingCharacters(in: .whitespacesAndNewlines)
  }

  private func forgetRestParagraphs() {
    guard restKept != nil else { return }
    restKept = nil
    UIAccessibility.post(notification: .layoutChanged, argument: nil)
  }

  override var accessibilityIdentifier: String? {
    didSet { textView.accessibilityIdentifier = accessibilityIdentifier }
  }

  private func standingViews() -> [UIView] {
    media.shownViews() + tables.allObjects + comments.shown + (tapsToEdit && !typing ? pills.allObjects : []) + (blockMenu.isHidden ? [] : [blockMenu])
  }

  func takeMedia(_ records: [MediaRecord]) {
    media.take(records)
    media.reckonNear()
  }

  private func relayMedia(_ address: String) {
    forgetRestParagraphs()
    guard let layout = textView.textLayoutManager, let content = layout.textContentManager else { return }
    let storage = textView.textStorage
    storage.enumerateAttribute(.attachment, in: NSRange(location: 0, length: storage.length)) { value, range, _ in
      guard let shown = value as? MediaAttachment, shown.run.address == address,
        let start = content.location(content.documentRange.location, offsetBy: range.location),
        let end = content.location(start, offsetBy: range.length),
        let laid = NSTextRange(location: start, end: end)
      else { return }
      layout.invalidateLayout(for: laid)
      layout.ensureLayout(for: laid)
    }
    layout.textViewportLayoutController.layoutViewport()
    tellHeight()
    media.reckonNear()
    layComments()
  }

  func takeComments(_ records: [CommentMarkRecord]) {
    let changed = comments.take(records)
    if !changed.isEmpty { restyle(changed) }
    layComments()
  }

  private func restyle(_ blocks: Set<Int>) {
    forgetRestParagraphs()
    let storage = textView.textStorage
    var touched: NSRange?
    quietly {
      storage.beginEditing()
      storage.enumerateAttribute(lineKey, in: NSRange(location: 0, length: storage.length)) { value, range, _ in
        guard let facts = value as? LineFacts, let from = facts.from, blocks.contains(from) else { return }
        storage.addAttribute(.paragraphStyle, value: paragraphStyle(facts), range: range)
        touched = touched.map { NSUnionRange($0, range) } ?? range
      }
      storage.endEditing()
    }
    guard let touched else { return }
    relay(touched)
    tellHeight()
    layComments()
  }

  private func relay(_ range: NSRange) {
    guard let layout = textView.textLayoutManager, let content = layout.textContentManager,
      let start = content.location(content.documentRange.location, offsetBy: range.location),
      let end = content.location(start, offsetBy: range.length),
      let laid = NSTextRange(location: start, end: end)
    else { return }
    layout.invalidateLayout(for: laid)
    layout.ensureLayout(for: laid)
  }

  private func followCaret() {
    DispatchQueue.main.async { [weak self] in
      guard let self else { return }
      let at = self.typing && self.blockComment != nil ? self.blockAtCaret() : nil
      let next = at.flatMap { self.commentable.contains($0) ? $0 : nil }
      guard next != self.caretBlock, self.textView.markedTextRange == nil else {
        self.layBlockMenu()
        return
      }
      let left = self.caretBlock
      self.caretBlock = next
      self.restyle(Set([left, next].compactMap { $0 }))
      self.layComments()
    }
  }

  private func blockAtCaret() -> Int? {
    let string = textView.textStorage.string as NSString
    let at = min(textView.selectedRange.location, string.length)
    return heldFacts(string.paragraphRange(for: NSRange(location: at, length: 0)))?.from
  }

  private func layBlockMenu() {
    guard let block = caretBlock, let act = blockComment, let room = blockRooms(of: [block])[block] else {
      blockMenu.isHidden = true
      return
    }
    if blockMenu.superview !== textView { textView.addSubview(blockMenu) }
    let trailing = textView.bounds.width - textView.textContainerInset.right
    blockMenu.frame = room.control(at: trailing - CommentSpace.width * 2)
    blockMenu.configuration?.baseForegroundColor = look.placeholder
    blockMenu.menu = UIMenu(children: [
      UIAction(title: act.title, image: glyphImage(act.glyph)) { [weak self] _ in
        self?.onBlockComment(["block": block])
      },
    ])
    blockMenu.isHidden = false
  }

  private func blockRooms(of blocks: Set<Int>) -> [Int: BlockRoom] {
    guard let layout = textView.textLayoutManager, let content = layout.textContentManager else { return [:] }
    var rooms: [Int: BlockRoom] = [:]
    for (block, at) in firstLines(of: blocks) {
      guard let location = content.location(content.documentRange.location, offsetBy: at),
        let fragment = layout.textLayoutFragment(for: location)
      else { continue }
      let line = fragment.textLineFragments.first?.typographicBounds.height ?? bodyFont().lineHeight
      let frame = fragment.layoutFragmentFrame.offsetBy(dx: 0, dy: textView.textContainerInset.top)
      rooms[block] = BlockRoom(middle: frame.minY + line / 2, top: frame.minY, bottom: frame.maxY)
    }
    return rooms
  }

  private func layComments() {
    layBlockMenu()
    guard !comments.marks.isEmpty else { return }
    let rooms = blockRooms(of: Set(comments.marks.keys))
    let trailing = textView.bounds.width - textView.textContainerInset.right
    let glyph = comment.flatMap { act in
      UIImage(named: act.glyph, in: nil, with: UIImage.SymbolConfiguration(textStyle: .footnote))
    }

    comments.lay(in: textView, look: look, glyph: glyph, place: { block in
      rooms[block]?.control(at: trailing - CommentSpace.width)
    }, open: { [weak self] block in self?.onCommentOpen(["block": block]) })
  }

  private func firstLines(of blocks: Set<Int>) -> [Int: Int] {
    let storage = textView.textStorage
    var found: [Int: Int] = [:]
    storage.enumerateAttribute(lineKey, in: NSRange(location: 0, length: storage.length)) { value, range, stop in
      guard let facts = value as? LineFacts, let from = facts.from, blocks.contains(from), found[from] == nil else { return }
      found[from] = range.location
      if found.count == blocks.count { stop.pointee = true }
    }
    return found
  }

  func focus() {
    guard window != nil else {
      focusWhenShown = { [weak self] in self?.focus() }
      return
    }

    takeKeyboard(again: { [weak self] in self?.focus() })
  }

  @discardableResult
  func takeKeyboard(again: @escaping () -> Void, then place: (() -> Void)? = nil) -> Bool {
    if tapsToEdit, textView.isFirstResponder, !keyboardTaken { textView.resignFirstResponder() }
    keyboardTaken = true
    textView.isEditable = editable
    standBar()
    let took = textView.becomeFirstResponder()
    guard took else {
      keyboardTaken = false
      standEditable()
      let first = !retrying
      NSLog("[Vespin] document field refused the keyboard%@: %@", first ? "" : " again, letting go", focusState())
      focusWhenShown = first ? again : nil
      retrying = first
      return false
    }

    retrying = false

    place?()
    revealCaret()
    return true
  }

  private func focusState() -> String {
    var hidden: [String] = []
    var view: UIView? = textView
    while let current = view {
      if current.isHidden || current.alpha < 0.01 || !current.isUserInteractionEnabled {
        hidden.append("\(type(of: current))(hidden \(current.isHidden), alpha \(current.alpha), touches \(current.isUserInteractionEnabled))")
      }
      view = current.superview
    }
    let first = FirstResponderFinder.current().map { "\(type(of: $0))" } ?? "none"
    let placed = window.map { "\(convert(bounds, to: $0))" } ?? "no window"
    let page = holdingScrollView().map { "\($0.contentOffset.y) of \($0.contentSize.height) in \($0.bounds.height)" } ?? "no page"
    let key = window?.isKeyWindow ?? false
    return "placed \(placed), key \(key), first \(first), editable \(textView.isEditable), can \(textView.canBecomeFirstResponder), page \(page), hidden [\(hidden.joined(separator: ", "))]"
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    pageScrolled = holdingScrollView().map { page in
      page.observe(\.contentOffset) { [weak self] _, _ in self?.media.reckonNear() }
    }
    if window == nil, retrying {
      focusWhenShown = nil
      retrying = false
    }
    guard window != nil else { return }
    toldHeight = nil
    setNeedsLayout()
    takeWaitingFocus()
  }

  private func takeWaitingFocus() {
    guard window != nil, bounds.width > 0, let focus = focusWhenShown else { return }
    focusWhenShown = nil
    if retrying, let other = FirstResponderFinder.current(), other !== textView {
      retrying = false
      return
    }
    DispatchQueue.main.async(execute: focus)
  }

  private func revealCaret() {
    guard fitsWords else { return }

    DispatchQueue.main.async { [weak self] in
      guard let self, let page = self.holdingScrollView(), let end = self.textView.selectedTextRange?.end else { return }
      let caret = self.textView.convert(self.textView.caretRect(for: end), to: page)
      page.scrollRectToVisible(caret.insetBy(dx: 0, dy: -DocumentSpace.caretReveal), animated: true)
    }
  }

  func blur() {
    focusWhenShown = nil
    retrying = false
    textView.resignFirstResponder()
  }

  func scrollViewDidScroll(_ scrollView: UIScrollView) {
    media.reckonNear()
  }

  func textView(_ textView: UITextView, shouldChangeTextIn range: NSRange, replacementText text: String) -> Bool {
    if let line = caretNestedLine() {
      let returned = text == "\n" && range.length == 0 && line.empty
      let deleted = text.isEmpty && range.length == 1 && line.atStart
      if returned || deleted {
        shiftLines(by: -1)
        return false
      }
    }

    typed = NSRange(location: range.location, length: (text as NSString).length)
    return true
  }

  func textViewDidChange(_ textView: UITextView) {
    guard !quiet else { return }
    forgetRestParagraphs()
    let edit = landed ?? typed
    if let piece = landed ?? typed {
      carryOn(to: piece)
      boxNewTask(after: piece)
    }
    typed = nil
    landed = nil
    takePendingLine()
    keepPendingLine()
    keepItemDrawn()
    refreshMarks(around: edit ?? textView.selectedRange)
    linkRange = nil
    linkWords = nil
    changes += 1
    placeholderLabel.isHidden = textView.textStorage.length > 0
    tell()
    keepCaretClear()
    tellCaret()
    tellHeight()
    layComments()
    updateBar()
  }

  func textViewDidBeginEditing(_ textView: UITextView) {
    keyboardTaken = true
    if tapsToEdit { UIAccessibility.post(notification: .layoutChanged, argument: textView) }
    focusWhenShown = nil
    retrying = false
    onFocusChange(["focused": true])
    layMarks()
    followCaret()
  }

  func textViewDidEndEditing(_ textView: UITextView) {
    keyboardTaken = false
    if tapsToEdit {
      laidWhole = false
      textView.selectedRange = NSRange(location: textView.selectedRange.location, length: 0)
      textView.isEditable = false
      standBar()
      restKept = nil
      UIAccessibility.post(notification: .layoutChanged, argument: nil)
    }
    onFocusChange(["focused": false])
    followCaret()
    layMarks()
  }

  func textViewDidChangeSelection(_ textView: UITextView) {
    if typed == nil, let typingMarks, textView.selectedRange != NSRange(location: typingMarks.at, length: 0) {
      self.typingMarks = nil
    }

    if typed == nil, let pendingLine, textView.selectedRange == NSRange(location: pendingLine.at, length: 0) {
      textView.typingAttributes = pendingAttributes(pendingLine.facts)
    } else {
      forgetTypedFacts()
    }

    updateBar()
    followCaret()
    keepCaretClear()
    guard !quiet else { return }
    tellCaret()
  }

  func textView(
    _ textView: UITextView,
    editMenuForTextIn range: NSRange,
    suggestedActions: [UIMenuElement]
  ) -> UIMenu? {
    let format: UIMenuElement? = editable && textView.isEditable ? formatMenu() : nil
    let leading: [UIMenuElement] = [commentAction(range)].compactMap { $0 }
    let trailing: [UIMenuElement] = [format].compactMap { $0 }
    guard !(leading.isEmpty && trailing.isEmpty) else { return nil }
    return UIMenu(children: leading + suggestedActions + trailing)
  }

  private func commentAction(_ range: NSRange) -> UIMenuElement? {
    guard let comment, range.length > 0 else { return nil }
    let drawn = textView.textStorage.string as NSString
    let words = drawn.substring(with: NSIntersectionRange(range, NSRange(location: 0, length: drawn.length)))
    let quotable = words.unicodeScalars.contains {
      $0 != "\u{FFFC}" && !CharacterSet.whitespacesAndNewlines.contains($0)
    }
    guard quotable else { return nil }

    return UIAction(title: comment.title, image: glyphImage(comment.glyph)) { [weak self] _ in
      guard let self else { return }
      let string = self.textView.textStorage.string as NSString
      let to = min(NSMaxRange(range), string.length)
      self.onComment(["text": string as String, "from": min(range.location, to), "to": to])
    }
  }

  private func pillAttachment(_ pill: Pill) -> PillAttachment {
    let attachment = PillAttachment(pill: pill, look: look)
    guard tapsToEdit else { return attachment }
    attachment.standing = pills
    attachment.opens = { [weak self] pill in
      guard let self, let address = pillAddress(pill.markdown) else { return false }
      self.onOpenLink(["address": address])
      return true
    }
    return attachment
  }

  private func redraw(_ lines: [DocumentLine], keepUndo: Bool = false) {
    forgetRestParagraphs()
    let selected = textView.selectedRange
    quietly {
      pendingLine = nil
      linkRange = nil
      linkWords = nil
      let next = drawn(lines)
      let storage = textView.textStorage

      let inPlace = keepUndo && next.string == storage.string
      underlined = []

      if inPlace {
        storage.beginEditing()
        next.enumerateAttributes(in: NSRange(location: 0, length: next.length)) { attributes, range, _ in
          storage.setAttributes(attributes, range: range)
        }
        storage.endEditing()
        if let layout = textView.textLayoutManager { layout.invalidateLayout(for: layout.documentRange) }
        laidWhole = false
      } else {
        textView.attributedText = next
        laidWhole = false
      }

      if !keepUndo { textView.undoManager?.removeAllActions() }
      let length = textView.textStorage.length
      if length == 0 { textView.typingAttributes = wordAttributes(.paragraph, nil, [], nil) }
      var location = min(selected.location, length)
      if selected.length == 0, location < length,
        textView.textStorage.attribute(.attachment, at: location, effectiveRange: nil) is TaskBoxAttachment {
        location = min(location + 2, length)
      }
      textView.selectedRange = NSRange(location: location, length: min(selected.length, length - location))
      if inPlace, let typing = lineLooks(at: location) { textView.typingAttributes = typing }
      forgetTypedFacts()
    }
    placeholderLabel.isHidden = textView.textStorage.length > 0
    layMarks()
    setNeedsLayout()
  }

  func takeMarked(_ record: MarkedRecord?) {
    marked = (record?.spans ?? []).map { (range: NSRange(location: $0.from, length: max(0, $0.to - $0.from)), id: $0.id) }
    if let ink = record?.ink { markedInk = ink }
    forgetRestParagraphs()
    layMarks()
  }

  private func layMarks() {
    let storage = textView.textStorage
    let length = storage.length
    let shown = tapsToEdit && !typing && !copying
      ? marked.map(\.range).filter { NSMaxRange($0) <= length && $0.length > 0 }
      : []
    let was = underlined.filter { NSMaxRange($0) <= length && $0.length > 0 }
    guard shown != was || underlinedInk != markedInk else { return }

    let undo = textView.undoManager
    undo?.disableUndoRegistration()
    quietly {
      storage.beginEditing()

      for range in was {
        storage.removeAttribute(.underlineColor, range: range)
        restyleWords(in: range)
      }

      for range in shown {
        storage.enumerateAttribute(.attachment, in: range) { attachment, piece, _ in
          guard attachment == nil else { return }
          storage.addAttribute(.underlineStyle, value: NSUnderlineStyle.single.rawValue, range: piece)
          storage.addAttribute(.underlineColor, value: self.markedInk, range: piece)
        }
      }

      storage.endEditing()
    }
    undo?.enableUndoRegistration()
    underlined = shown
    underlinedInk = markedInk
  }

  private var underlined: [NSRange] = []

  private var copying = false

  private func copyUnmarked(_ copy: () -> Void) {
    copying = true
    layMarks()
    copy()
    copying = false
    layMarks()
  }

  func textDraggableView(_ textDraggableView: UIView & UITextDraggable, itemsForDrag dragRequest: UITextDragRequest) -> [UIDragItem] {
    guard !underlined.isEmpty else { return dragRequest.suggestedItems }
    let range = dragRequest.dragRange
    let from = textView.offset(from: textView.beginningOfDocument, to: range.start)
    let to = textView.offset(from: textView.beginningOfDocument, to: range.end)
    let storage = textView.textStorage
    let picked = NSRange(location: from, length: max(0, min(to, storage.length) - from))
    guard picked.length > 0, NSMaxRange(picked) <= storage.length else { return dragRequest.suggestedItems }

    let words = NSMutableAttributedString(attributedString: storage.attributedSubstring(from: picked))
    for mark in underlined {
      let within = NSIntersectionRange(mark, picked)
      guard within.length > 0 else { continue }
      let local = NSRange(location: within.location - picked.location, length: within.length)
      words.removeAttribute(.underlineColor, range: local)
      words.enumerateAttribute(linkKey, in: local) { link, piece, _ in
        if link == nil { words.removeAttribute(.underlineStyle, range: piece) }
      }
    }

    return [UIDragItem(itemProvider: NSItemProvider(object: words))]
  }

  private var underlinedInk: UIColor?

  private func relayFacts(_ lines: [DocumentLine]) {
    let storage = textView.textStorage
    let string = storage.string as NSString
    var location = 0
    quietly {
      storage.beginEditing()

      for line in lines {
        let paragraph = string.paragraphRange(for: NSRange(location: min(location, string.length), length: 0))
        if paragraph.length > 0 { storage.addAttribute(lineKey, value: line.facts, range: paragraph) }
        location = NSMaxRange(paragraph)
        if location >= string.length { break }
      }

      storage.endEditing()
    }
    forgetTypedFacts()
  }

  private func lineLooks(at location: Int) -> [NSAttributedString.Key: Any]? {
    let storage = textView.textStorage
    let string = storage.string as NSString
    guard location <= storage.length else { return nil }
    let lineStart = location == 0 || string.character(at: location - 1) == 0x0A
    let at = lineStart ? location : location - 1
    guard at < storage.length else { return nil }
    var looks = storage.attributes(at: at, effectiveRange: nil)
    looks[.attachment] = nil
    looks[lineKey] = nil
    return looks
  }

  private func forgetTypedFacts() {
    if let pendingLine, textView.selectedRange == NSRange(location: pendingLine.at, length: 0) { return }
    textView.typingAttributes[lineKey] = nil
  }

  private func drawn(_ lines: [DocumentLine]) -> NSAttributedString {
    let built = NSMutableAttributedString()
    var nesting: ListNesting?

    for (index, line) in lines.enumerated() {
      let piece = NSMutableAttributedString()
      let kind = line.facts.itemKind

      if kind == .taskList {
        let box = TaskBoxAttachment(checked: line.facts.checked == true, look: look)
        piece.append(NSAttributedString(attachment: box))
        piece.append(NSAttributedString(string: " "))
      }

      if kind == .rule {
        piece.append(NSAttributedString(attachment: BlockAttachment(card: nil, look: look)))
      }

      for run in line.runs {
        switch run {
        case .words(let text, let marks, let link):
          piece.append(NSAttributedString(string: text, attributes: wordAttributes(kind, line.facts.level, marks, link)))
        case .pill(let pill):
          let character = NSMutableAttributedString(attributedString: NSAttributedString(attachment: pillAttachment(pill)))
          character.addAttributes(wordAttributes(kind, line.facts.level, [], nil), range: NSRange(location: 0, length: 1))
          piece.append(character)
        case .card(let card):
          piece.append(NSAttributedString(attachment: BlockAttachment(card: card, look: look)))
        case .media(let run):
          piece.append(NSAttributedString(attachment: MediaAttachment(run: run, look: look, shelf: media)))
        case .table(let table):
          piece.append(NSAttributedString(attachment: TableAttachment(table: table, look: look, standing: tables)))
        }
      }

      if index < lines.count - 1 { piece.append(NSAttributedString(string: "\n")) }

      let whole = NSRange(location: 0, length: piece.length)
      if whole.length == 0 { continue }
      piece.addAttribute(lineKey, value: line.facts, range: whole)
      piece.addAttribute(.paragraphStyle, value: paragraphStyle(line.facts), range: whole)
      if let mark = itemMark(line.facts, in: &nesting) {
        piece.addAttribute(itemMarkKey, value: ItemMarkValue(mark, color: look.placeholder), range: whole)
      }
      piece.enumerateAttribute(.font, in: whole) { value, range, _ in
        if value == nil { piece.addAttributes(wordAttributes(kind, line.facts.level, [], nil), range: range) }
      }
      built.append(piece)
    }

    return built
  }

  private func wordAttributes(
    _ kind: DocumentKind,
    _ level: Int?,
    _ marks: [String],
    _ link: String?
  ) -> [NSAttributedString.Key: Any] {
    let looks = Set(marks.compactMap(MarkStyle.init))
    var attributes: [NSAttributedString.Key: Any] = [
      .font: runFont(kind, level, looks),
      .foregroundColor: kind == .quote ? look.placeholder : look.text,
      markStylesKey: marks,
    ]

    if looks.contains(.strike) { attributes[.strikethroughStyle] = NSUnderlineStyle.single.rawValue }
    if kind == .code {
      attributes[.backgroundColor] = look.pillFill
    } else if looks.contains(.code) {
      attributes[codeFillKey] = look.pillFill
    }
    if let link {
      attributes[linkKey] = link
      attributes[.underlineStyle] = NSUnderlineStyle.single.rawValue
    }

    return attributes
  }

  private func runFont(_ kind: DocumentKind, _ level: Int?, _ looks: Set<MarkStyle>) -> UIFont {
    let heading = kind == .heading ? level ?? 1 : nil
    let base: UIFont =
      heading == 1 ? .preferredFont(forTextStyle: .title2)
      : heading == 2 ? .preferredFont(forTextStyle: .title3)
      : heading != nil ? .preferredFont(forTextStyle: .headline)
      : bodyFont()
    let bold = looks.contains(.strong) || heading == 1 || heading == 2

    if looks.contains(.code) || kind == .code {
      return .monospacedSystemFont(ofSize: base.pointSize * 0.88, weight: bold ? .semibold : .regular)
    }

    var traits = base.fontDescriptor.symbolicTraits
    if bold { traits.insert(.traitBold) }
    if looks.contains(.emphasis) { traits.insert(.traitItalic) }

    return base.fontDescriptor.withSymbolicTraits(traits).map { UIFont(descriptor: $0, size: 0) } ?? base
  }

  private func itemMark(_ facts: LineFacts, in nesting: inout ListNesting?) -> ItemMark? {
    guard facts.isListItem else {
      nesting = nil
      return nil
    }

    let same = nesting?.block == facts.block
    var runs = same ? nesting?.runs ?? [] : []
    let depth = min(facts.nesting, runs.count)
    let kind = facts.itemKind

    if depth < runs.count, runs[depth].kind == kind {
      runs.removeSubrange((depth + 1)...)
    } else {
      runs.removeSubrange(depth...)
      runs.append(ListRun(kind: kind, start: depth == 0 ? facts.start ?? 1 : 1, items: 0))
    }

    runs[depth].items += 1
    nesting = ListNesting(block: facts.block, runs: runs)

    switch kind {
    case .bulletList: return .bullet(depth: depth)
    case .orderedList: return .number(runs[depth].start + runs[depth].items - 1)
    default: return nil
    }
  }

  private func paragraphStyle(_ facts: LineFacts) -> NSParagraphStyle {
    let style = NSMutableParagraphStyle()
    style.paragraphSpacing = DocumentSpace.blockGap
    let gutter = listIndent()
    let nested = gutter * CGFloat(facts.nesting)
    let itemGap = bodyFont().pointSize * DocumentSpace.itemGapShare

    switch facts.itemKind {
    case .bulletList, .orderedList:
      style.headIndent = nested + gutter
      style.firstLineHeadIndent = nested + gutter
      style.paragraphSpacing = itemGap
    case .taskList:
      style.headIndent = nested
      style.firstLineHeadIndent = nested
      style.paragraphSpacing = itemGap
    case .quote:
      style.headIndent = DocumentSpace.quoteIndent
      style.firstLineHeadIndent = DocumentSpace.quoteIndent
    case .code:
      style.paragraphSpacing = 0
    case .heading, .paragraph, .rule, .locked:
      break
    }

    if let from = facts.from {
      if from == caretBlock {
        style.tailIndent = -(CommentSpace.tail + CommentSpace.width)
      } else if comments.marks[from] != nil {
        style.tailIndent = -CommentSpace.tail
      }
    }

    return style
  }

  private func carryOn(to piece: NSRange) {
    let storage = textView.textStorage
    let string = storage.string as NSString
    guard piece.length > 0, NSMaxRange(piece) <= storage.length else { return }
    let last = NSMaxRange(piece) - 1
    let endsLine = string.character(at: last) == 0x0A
    let startsLine = piece.location == 0 || string.character(at: piece.location - 1) == 0x0A
    let ownBreak = endsLine ? storage.attribute(lineKey, at: last, effectiveRange: nil) as? LineFacts : nil
    let after = (!endsLine || startsLine) && NSMaxRange(piece) < storage.length ? NSMaxRange(piece) : nil
    let before = piece.location > 0 ? piece.location - 1 : nil
    let blockFrom = after ?? before
    let looksFrom = before.flatMap { string.character(at: $0) == 0x0A ? nil : $0 } ?? after

    quietly {
      storage.beginEditing()

      if let facts = ownBreak ?? blockFrom.flatMap({ storage.attribute(lineKey, at: $0, effectiveRange: nil) }) {
        storage.addAttribute(lineKey, value: facts, range: piece)
      }

      storage.removeAttribute(markStylesKey, range: piece)
      storage.removeAttribute(codeFillKey, range: piece)
      storage.removeAttribute(linkKey, range: piece)

      if let looksFrom {
        if let marks = storage.attribute(markStylesKey, at: looksFrom, effectiveRange: nil) {
          storage.addAttribute(markStylesKey, value: marks, range: piece)
        }

        if let fill = storage.attribute(codeFillKey, at: looksFrom, effectiveRange: nil) {
          storage.addAttribute(codeFillKey, value: fill, range: piece)
        }

        if let link = storage.attribute(linkKey, at: looksFrom, effectiveRange: nil) {
          storage.addAttribute(linkKey, value: link, range: piece)
        }
      }

      if let pendingLine, pendingLine.at == piece.location {
        let line = NSRange(location: piece.location, length: storage.length - piece.location)
        storage.addAttribute(lineKey, value: pendingLine.facts, range: line)
        storage.addAttribute(.paragraphStyle, value: paragraphStyle(pendingLine.facts), range: line)
        self.pendingLine = nil
        restyleWords(in: line)
      }

      if let typingMarks, typingMarks.at == piece.location {
        storage.removeAttribute(markStylesKey, range: piece)
        if !typingMarks.marks.isEmpty { storage.addAttribute(markStylesKey, value: typingMarks.marks, range: piece) }
        restyleWords(in: piece)
        self.typingMarks = (NSMaxRange(piece), typingMarks.marks)
      }

      storage.endEditing()
    }
  }

  private func takePendingLine() {
    guard let pendingLine else { return }
    let storage = textView.textStorage
    let string = storage.string as NSString
    guard pendingLine.at < string.length else { return }
    let line = string.paragraphRange(for: NSRange(location: pendingLine.at, length: 0))
    guard line.location == pendingLine.at, line.length > 0,
      storage.attribute(lineKey, at: line.location, effectiveRange: nil) as? LineFacts !== pendingLine.facts
    else { return }
    quietly {
      storage.addAttribute(lineKey, value: pendingLine.facts, range: line)
    }
    self.pendingLine = nil
    let selected = textView.selectedRange
    redraw(heldLines(), keepUndo: true)
    textView.selectedRange = selected
  }

  private func keepItemDrawn() {
    let storage = textView.textStorage
    let string = storage.string as NSString
    let caret = min(textView.selectedRange.location, string.length)
    let paragraph = caretLine(caret)
    guard textView.selectedRange.length == 0, paragraph.location > 0 else { return }
    let before = string.paragraphRange(for: NSRange(location: paragraph.location - 1, length: 0))
    guard let facts = heldFacts(before),
      facts.isListItem, facts.itemKind != .taskList,
      let style = storage.attribute(.paragraphStyle, at: before.location, effectiveRange: nil) as? NSParagraphStyle,
      let mark = storage.attribute(itemMarkKey, at: before.location, effectiveRange: nil) as? ItemMarkValue
    else { return }
    let ends = NSMaxRange(paragraph) > paragraph.location && string.character(at: NSMaxRange(paragraph) - 1) == 0x0A
    let words = paragraph.length - (ends ? 1 : 0)

    if words == 0 {
      textView.typingAttributes[.paragraphStyle] = style
      textView.typingAttributes[itemMarkKey] = ItemMarkValue(mark.mark.next, color: mark.color)
      return
    }

    let own = heldFacts(paragraph)
    let drawn = storage.attribute(itemMarkKey, at: paragraph.location, effectiveRange: nil)
    guard own == nil || own?.block == facts.block, drawn == nil else { return }
    let selected = textView.selectedRange
    redraw(heldLines(), keepUndo: true)
    textView.selectedRange = selected
  }

  private func boxNewTask(after piece: NSRange) {
    let storage = textView.textStorage
    let string = storage.string as NSString
    let start = NSMaxRange(piece)
    guard piece.length > 0, start <= storage.length, string.character(at: start - 1) == 0x0A else { return }
    let factsAt = start < storage.length ? start : start - 1
    guard let facts = storage.attribute(lineKey, at: factsAt, effectiveRange: nil) as? LineFacts,
      facts.itemKind == .taskList
    else { return }
    if start < storage.length, storage.attribute(.attachment, at: start, effectiveRange: nil) is TaskBoxAttachment {
      return
    }

    let unchecked = facts.with(checked: false)
    var attributes = wordAttributes(.taskList, facts.level, [], nil)
    attributes[lineKey] = unchecked
    attributes[.paragraphStyle] = storage.attribute(.paragraphStyle, at: factsAt, effectiveRange: nil)
    let box = NSMutableAttributedString(attachment: TaskBoxAttachment(checked: false, look: look))
    box.append(NSAttributedString(string: " "))
    box.addAttributes(attributes, range: NSRange(location: 0, length: box.length))

    quietly {
      storage.insert(box, at: start)
      textView.selectedRange = NSRange(location: start + box.length, length: 0)
    }
  }

  private func glyphImage(_ name: String) -> UIImage? {
    guard !name.isEmpty else { return nil }
    let configuration = UIImage.SymbolConfiguration(font: bodyFont(), scale: .medium)
    return UIImage(named: name, in: nil, with: configuration) ?? UIImage(systemName: name, withConfiguration: configuration)
  }

  private func offeredActs() -> [FormatActRecord] {
    guard let formats else { return [] }
    return formats.marks + [formats.link].compactMap { $0 } + formats.blocks
  }

  private func menuAction(_ record: FormatActRecord) -> UIAction {
    let action = UIAction(title: record.title, image: glyphImage(record.glyph)) { [weak self] _ in
      self?.perform(record.act)
    }
    action.state = isOn(record.act) ? .on : .off
    return action
  }

  private func formatMenu() -> UIMenu? {
    guard let formats, !offeredActs().isEmpty else { return nil }
    let marks = UIMenu(options: .displayInline, children: (formats.marks + [formats.link].compactMap { $0 }).map(menuAction))
    let blocks = UIMenu(title: formats.blocksTitle, image: glyphImage(formats.blocksGlyph), children: formats.blocks.map(menuAction))
    return UIMenu(title: formats.title, children: [marks, blocks])
  }

  private func rarerMarks() -> [FormatActRecord] {
    guard let formats else { return [] }
    return Array(formats.marks.suffix(2))
  }

  private func marksAside() -> [FormatActRecord] {
    guard moveItems != nil else { return [] }
    return rarerMarks()
  }

  private func buildBar() {
    guard let formats, !offeredActs().isEmpty else {
      bar = nil
      barItems = []
      moveItems = nil
      textView.inputAccessoryView = nil
      textView.reloadInputViews()
      return
    }

    let toolbar = UIToolbar(frame: CGRect(x: 0, y: 0, width: bounds.width, height: 44))
    toolbar.autoresizingMask = .flexibleWidth
    toolbar.tintColor = look.text
    barItems = []

    let rarer = rarerMarks()
    let leading = formats.marks.filter { mark in !rarer.contains { $0.act == mark.act } }
    for record in leading + [formats.link, formats.mention].compactMap({ $0 }) + rarer {
      barItems.append((record.act, barButton(record)))
    }

    if let outdent = formats.outdent, let indent = formats.indent {
      moveItems = (barButton(outdent), barButton(indent))
    } else {
      moveItems = nil
    }

    bar = toolbar
    layBar(inList: caretInList())
    standBar()
    updateBar()
  }

  private func barButton(_ record: FormatActRecord) -> UIBarButtonItem {
    let item = UIBarButtonItem(
      title: record.title,
      image: glyphImage(record.glyph),
      primaryAction: UIAction(title: record.title, image: glyphImage(record.glyph)) { [weak self] _ in self?.perform(record.act) }
    )
    item.accessibilityLabel = record.title
    return item
  }

  private func placeEndMark() {
    guard let facts = emptyLastLineFacts(), facts.isListItem, let mark = lastLineMark(facts) else {
      endMark.isHidden = true
      return
    }

    let font = bodyFont()
    let caret = textView.caretRect(for: textView.endOfDocument)
    let textStart = textView.textContainerInset.left + paragraphStyle(facts).firstLineHeadIndent
    endMark.mark = mark
    endMark.font = font
    endMark.color = look.placeholder
    endMark.frame = CGRect(x: 0, y: caret.minY, width: textStart, height: max(caret.height, font.lineHeight))
    endMark.baseline = font.ascender
    endMark.isHidden = false
    endMark.setNeedsDisplay()
  }

  private func caretInList() -> Bool {
    moveItems != nil && caretParagraph()?.facts.isListItem == true
  }

  private func layBar(inList: Bool) {
    guard let bar, let formats else { return }
    barInList = inList
    let rarer = Set(rarerMarks().map(\.act))
    let leading = barItems.filter { !rarer.contains($0.act) }.map(\.item)
    var trailing = barItems.filter { rarer.contains($0.act) }.map(\.item)
    if inList, let moveItems { trailing = [moveItems.outdent, moveItems.indent] }

    let blocks = UIBarButtonItem(title: formats.blocksTitle, image: glyphImage(formats.blocksGlyph), primaryAction: nil, menu: nil)
    blocks.accessibilityLabel = formats.blocksTitle
    blocks.preferredMenuElementOrder = .fixed
    blocks.menu = UIMenu(children: [
      UIDeferredMenuElement.uncached { [weak self] answer in
        guard let self, let formats = self.formats else { return answer([]) }
        let aside: [UIAction] = self.barInList ? self.marksAside().map(self.menuAction) : []
        let blocks = formats.blocks.map(self.menuAction)
        answer(aside.isEmpty ? blocks : [UIMenu(options: .displayInline, children: aside)] + blocks)
      },
    ])
    bar.setItems(leading + [blocks] + trailing, animated: false)
    bar.sizeToFit()
  }

  private func updateBar() {
    placeEndMark()
    let inList = caretInList()
    if bar != nil, inList != barInList { layBar(inList: inList) }
    for (act, item) in barItems {
      item.isSelected = isOn(act)
    }
    guard inList, let moveItems else { return }
    let shifts = shiftable()
    moveItems.outdent.isEnabled = shifts.shallower
    moveItems.indent.isEnabled = shifts.deeper
  }

  private func isOn(_ act: String) -> Bool {
    guard let format = DocumentFormat(act) else { return false }
    let selected = textView.selectedRange

    switch format {
    case .mark(let mark):
      if selected.length == 0 { return caretMarks().contains(mark) }
      return wordsAll(in: selected) { ($0[markStylesKey] as? [String] ?? []).contains(mark) }
    case .link:
      return selected.length > 0 && wordsAll(in: selected) { $0[linkKey] != nil }
    case .mention, .indent, .outdent:
      return false
    case .block(let kind, let level):
      if let facts = emptyLastLineFacts() { return facts.drawnKind == kind && facts.level == level }
      let lines = touchedLines().filter { turnable.contains($0.facts.drawnKind) }
      return !lines.isEmpty && lines.allSatisfy { $0.facts.drawnKind == kind && $0.facts.level == level }
    }
  }

  private func caretMarks() -> [String] {
    let caret = textView.selectedRange.location
    if let typingMarks, typingMarks.at == caret { return typingMarks.marks }
    let string = textView.textStorage.string as NSString
    guard caret > 0, caret <= string.length, string.character(at: caret - 1) != 0x0A else { return [] }
    return textView.textStorage.attribute(markStylesKey, at: caret - 1, effectiveRange: nil) as? [String] ?? []
  }

  private func wordsAll(in range: NSRange, _ test: ([NSAttributedString.Key: Any]) -> Bool) -> Bool {
    let storage = textView.textStorage
    let string = storage.string as NSString
    var any = false
    var all = true

    storage.enumerateAttributes(in: range) { attributes, piece, stop in
      guard attributes[.attachment] == nil,
        !string.substring(with: piece).trimmingCharacters(in: .newlines).isEmpty
      else { return }
      any = true
      if !test(attributes) {
        all = false
        stop.pointee = true
      }
    }

    return any && all
  }

  private func perform(_ act: String) {
    guard editable, let format = DocumentFormat(act) else { return }

    switch format {
    case .mark(let mark): toggleMark(mark)
    case .link: askLink()
    case .mention: textView.insertText("@")
    case .indent: shiftLines(by: 1)
    case .outdent: shiftLines(by: -1)
    case .block(let kind, let level): turnLines(into: kind, level: level)
    }
  }

  private func toggleMark(_ mark: String) {
    let storage = textView.textStorage
    let selected = textView.selectedRange

    if selected.length == 0 {
      var marks = caretMarks().filter { $0 != mark }
      if !isOn(mark) { marks.append(mark) }
      typingMarks = (selected.location, marks)
      updateBar()
      return
    }

    let on = !isOn(mark)
    quietly {
      storage.beginEditing()
      storage.enumerateAttribute(markStylesKey, in: selected) { value, piece, _ in
        var marks = (value as? [String] ?? []).filter { $0 != mark }
        if on { marks.append(mark) }
        storage.addAttribute(markStylesKey, value: marks, range: piece)
      }
      restyleWords(in: selected)
      storage.endEditing()
    }
    edited()
  }

  private func restyleWords(in range: NSRange) {
    let storage = textView.textStorage
    guard NSMaxRange(range) <= storage.length else { return }

    storage.enumerateAttributes(in: range) { attributes, piece, _ in
      guard attributes[.attachment] == nil else { return }
      let facts = attributes[lineKey] as? LineFacts
      let marks = attributes[markStylesKey] as? [String] ?? []
      let link = attributes[linkKey] as? String
      storage.removeAttribute(.strikethroughStyle, range: piece)
      storage.removeAttribute(.underlineStyle, range: piece)
      storage.removeAttribute(.backgroundColor, range: piece)
      storage.removeAttribute(codeFillKey, range: piece)
      storage.removeAttribute(linkKey, range: piece)
      storage.addAttributes(wordAttributes(facts?.drawnKind ?? .paragraph, facts?.level, marks, link), range: piece)
    }
  }

  private func paragraphRanges() -> [NSRange] {
    let string = textView.textStorage.string as NSString
    var ranges: [NSRange] = []
    var location = 0

    while location < string.length {
      let paragraph = string.paragraphRange(for: NSRange(location: location, length: 0))
      ranges.append(paragraph)
      location = NSMaxRange(paragraph)
    }

    if string.length > 0, string.character(at: string.length - 1) == 0x0A {
      ranges.append(NSRange(location: string.length, length: 0))
    }

    return ranges
  }

  private func touchedIndexes() -> [Int] {
    let string = textView.textStorage.string as NSString
    let selected = textView.selectedRange
    let start = min(selected.location, string.length)
    let touched = string.paragraphRange(for: NSRange(location: start, length: min(selected.length, string.length - start)))
    let ranges = paragraphRanges()

    return ranges.indices.filter { index in
      let paragraph = ranges[index]
      return NSIntersectionRange(paragraph, touched).length > 0
        || (paragraph.length == 0 && paragraph.location == start)
    }
  }

  private func touchedLines() -> [DocumentLine] {
    let lines = heldLines()
    return touchedIndexes().compactMap { $0 < lines.count ? lines[$0] : nil }
  }

  private func emptyLastLineFacts() -> LineFacts? {
    let string = textView.textStorage.string as NSString
    let selected = textView.selectedRange
    let atEnd = selected.length == 0 && selected.location == string.length
    guard atEnd, string.length == 0 || string.character(at: string.length - 1) == 0x0A else { return nil }
    if let pendingLine, pendingLine.at == string.length { return pendingLine.facts }
    return heldLines().last?.facts ?? LineFacts(block: -1, kind: DocumentKind.paragraph.rawValue)
  }

  private func turnEmptyLastLine(into kind: DocumentKind, level: Int?, current: LineFacts) {
    let storage = textView.textStorage
    let at = storage.length
    let off = current.drawnKind == kind && current.level == level
    let target = off ? DocumentKind.paragraph : kind
    let key = (heldLines().map(\.facts.block).max() ?? 0) + 1
    let facts = LineFacts(
      block: key,
      kind: target.rawValue,
      level: target == .heading ? level : nil,
      start: target == .orderedList ? 1 : nil,
      checked: target == .taskList ? false : nil
    )
    let attributes = pendingAttributes(facts)

    guard target == .taskList else {
      pendingLine = (at, facts)
      textView.typingAttributes = attributes
      updateBar()
      return
    }

    let box = NSMutableAttributedString(attachment: TaskBoxAttachment(checked: false, look: look))
    box.append(NSAttributedString(string: " "))
    box.addAttributes(attributes, range: NSRange(location: 0, length: box.length))
    quietly {
      storage.insert(box, at: at)
      textView.selectedRange = NSRange(location: at + box.length, length: 0)
    }
    placeholderLabel.isHidden = true
    edited()
  }

  private func pendingAttributes(_ facts: LineFacts) -> [NSAttributedString.Key: Any] {
    var attributes = wordAttributes(facts.itemKind, facts.level, [], nil)
    attributes[lineKey] = facts
    attributes[.paragraphStyle] = paragraphStyle(facts)
    if let mark = lastLineMark(facts) { attributes[itemMarkKey] = ItemMarkValue(mark, color: look.placeholder) }
    return attributes
  }

  private func refreshMarks(around edit: NSRange) {
    let storage = textView.textStorage
    let string = storage.string as NSString
    guard string.length > 0 else { return }
    let end = min(NSMaxRange(edit), string.length)
    var paragraph = string.paragraphRange(for: NSRange(location: min(edit.location, string.length - 1), length: 0))
    let before = paragraph.location > 0 ? heldFacts(string.paragraphRange(for: NSRange(location: paragraph.location - 1, length: 0))) : nil
    guard let block = (heldFacts(paragraph) ?? before)?.block else { return }

    while paragraph.location > 0 {
      let previous = string.paragraphRange(for: NSRange(location: paragraph.location - 1, length: 0))
      guard heldFacts(previous)?.block == block else { break }
      paragraph = previous
    }

    var nesting: ListNesting?
    var carried: LineFacts?
    quietly {
      storage.beginEditing()

      while paragraph.length > 0 {
        guard let facts = heldFacts(paragraph) ?? carried, facts.block == block || paragraph.location < end else { break }
        carried = facts
        let mark = itemMark(facts, in: &nesting)
        var held = NSRange()
        let drawn = storage.attribute(itemMarkKey, at: paragraph.location, longestEffectiveRange: &held, in: paragraph) as? ItemMarkValue

        if let mark {
          if drawn?.mark != mark || held != paragraph {
            storage.addAttribute(itemMarkKey, value: ItemMarkValue(mark, color: look.placeholder), range: paragraph)
          }
        } else if drawn != nil {
          storage.removeAttribute(itemMarkKey, range: paragraph)
        }

        guard NSMaxRange(paragraph) < string.length else { break }
        paragraph = string.paragraphRange(for: NSRange(location: NSMaxRange(paragraph), length: 0))
      }

      storage.endEditing()
    }
  }

  private func lastLineMark(_ facts: LineFacts) -> ItemMark? {
    var nesting: ListNesting?
    for line in heldLines().dropLast() { _ = itemMark(line.facts, in: &nesting) }
    return itemMark(facts, in: &nesting)
  }

  private func keepPendingLine() {
    guard let pendingLine else { return }
    let string = textView.textStorage.string as NSString
    let stands = string.length == 0 || string.character(at: string.length - 1) == 0x0A
    self.pendingLine = stands ? (string.length, pendingLine.facts) : nil
  }

  private func linePlace(of location: Int) -> (line: Int, offset: Int) {
    let storage = textView.textStorage
    let ranges = paragraphRanges()
    let index = ranges.lastIndex { $0.location <= location } ?? 0
    guard index < ranges.count else { return (0, location) }
    let start = ranges[index].location
    let boxed = start < storage.length && storage.attribute(.attachment, at: start, effectiveRange: nil) is TaskBoxAttachment
    return (index, max(0, location - start - (boxed ? 2 : 0)))
  }

  private func location(of place: (line: Int, offset: Int)) -> Int {
    let storage = textView.textStorage
    let ranges = paragraphRanges()
    guard place.line < ranges.count else { return storage.length }
    let paragraph = ranges[place.line]
    let boxed = paragraph.location < storage.length
      && storage.attribute(.attachment, at: paragraph.location, effectiveRange: nil) is TaskBoxAttachment
    let start = paragraph.location + (boxed ? 2 : 0)
    let ends = NSMaxRange(paragraph) > paragraph.location && NSMaxRange(paragraph) <= storage.length
      && (storage.string as NSString).character(at: NSMaxRange(paragraph) - 1) == 0x0A
    return min(start + place.offset, NSMaxRange(paragraph) - (ends ? 1 : 0))
  }

  private func turnLines(into kind: DocumentKind, level: Int?) {
    if let current = emptyLastLineFacts() {
      turnEmptyLastLine(into: kind, level: level, current: current)
      return
    }

    let previous = heldLines()
    var lines = previous
    let indexes = touchedIndexes().filter { $0 < lines.count && turnable.contains(lines[$0].facts.drawnKind) }
    guard !indexes.isEmpty else { return }
    let off = indexes.allSatisfy { lines[$0].facts.drawnKind == kind && lines[$0].facts.level == level }
    let target = off ? DocumentKind.paragraph : kind
    var key = (lines.map(\.facts.block).max() ?? 0) + 1

    for index in indexes {
      let held = lines[index].facts
      let checked = target == .taskList ? (held.itemKind == .taskList ? held.checked ?? false : false) : nil
      lines[index] = DocumentLine(
        facts: LineFacts(
          block: key,
          kind: target.rawValue,
          level: target == .heading ? level : nil,
          start: target == .orderedList ? 1 : nil,
          checked: checked
        ),
        runs: lines[index].runs
      )
      if [.paragraph, .heading, .quote].contains(target) { key += 1 }
    }

    let boxesMove = indexes.contains { (previous[$0].facts.itemKind == .taskList) != (lines[$0].facts.itemKind == .taskList) }
    relay(lines, from: previous, keepUndo: !boxesMove)
  }

  private func caretParagraph() -> (facts: LineFacts, empty: Bool, atStart: Bool, before: LineFacts?)? {
    let storage = textView.textStorage
    let string = storage.string as NSString
    let caret = min(textView.selectedRange.location, string.length)
    let paragraph = caretLine(caret)
    let lineBefore = paragraph.location > 0 ? string.paragraphRange(for: NSRange(location: paragraph.location - 1, length: 0)).location : nil
    let lineBeforeRange = lineBefore.map { string.paragraphRange(for: NSRange(location: $0, length: 0)) }
    let beforeFacts = lineBeforeRange.flatMap(heldFacts)
    let pending = paragraph.length == 0 ? pendingLine.flatMap { $0.at == caret ? $0.facts : nil } : nil
    guard let facts = pending ?? (paragraph.length > 0 ? heldFacts(paragraph) : nil) ?? beforeFacts else { return nil }
    let ends = NSMaxRange(paragraph) > paragraph.location && string.character(at: NSMaxRange(paragraph) - 1) == 0x0A
    let boxed = paragraph.length > 0 && storage.attribute(.attachment, at: paragraph.location, effectiveRange: nil) is TaskBoxAttachment
    let words = paragraph.location + (boxed ? 2 : 0)
    let end = NSMaxRange(paragraph) - (ends ? 1 : 0)
    let before = beforeFacts
    let blank = end <= words || string.substring(with: NSRange(location: words, length: end - words)).trimmingCharacters(in: .whitespaces).isEmpty
    return (facts, blank, caret == words, paragraph.length > 0 ? before : facts)
  }

  private func caretLine(_ caret: Int) -> NSRange {
    let string = textView.textStorage.string as NSString
    let atEmptyEnd = caret == string.length && (string.length == 0 || string.character(at: string.length - 1) == 0x0A)
    return atEmptyEnd ? NSRange(location: caret, length: 0) : string.paragraphRange(for: NSRange(location: caret, length: 0))
  }

  private func heldFacts(_ paragraph: NSRange) -> LineFacts? {
    var held: LineFacts?
    textView.textStorage.enumerateAttribute(lineKey, in: paragraph) { value, _, stop in
      guard let value = value as? LineFacts else { return }
      held = value
      stop.pointee = true
    }
    return held
  }

  private func caretNestedLine() -> (empty: Bool, atStart: Bool)? {
    guard textView.selectedRange.length == 0, let line = caretParagraph(), line.facts.nesting > 0 else { return nil }
    return (line.empty, line.atStart)
  }

  private func deepest(_ index: Int, in lines: [DocumentLine]) -> Int {
    guard index > 0, lines[index - 1].facts.block == lines[index].facts.block, lines[index - 1].facts.isListItem
    else { return 0 }
    return lines[index - 1].facts.nesting + 1
  }

  private func shiftable() -> (deeper: Bool, shallower: Bool) {
    guard let line = caretParagraph(), line.facts.isListItem else { return (false, false) }
    let before = line.before.flatMap { $0.block == line.facts.block && $0.isListItem ? $0 : nil }
    return (before.map { line.facts.nesting <= $0.nesting } ?? false, line.facts.nesting > 0)
  }

  private func shiftLines(by step: Int) {
    let previous = heldLines()
    var lines = previous
    let touched = touchedIndexes().filter { $0 < lines.count && lines[$0].facts.isListItem }
    var moved = Set<Int>()

    for index in touched where !moved.contains(index) {
      let held = lines[index].facts
      let depth = held.nesting
      let shift = max(0, min(depth + step, deepest(index, in: lines))) - depth
      guard shift != 0 else { continue }
      var end = index + 1
      while end < lines.count, lines[end].facts.block == held.block, lines[end].facts.nesting > depth { end += 1 }

      for each in index..<end {
        lines[each] = DocumentLine(facts: lines[each].facts.at(depth: lines[each].facts.nesting + shift), runs: lines[each].runs)
        moved.insert(each)
      }
    }

    guard !moved.isEmpty else { return }

    let boxesMove = moved.contains { (previous[$0].facts.itemKind == .taskList) != (lines[$0].facts.itemKind == .taskList) }
    let last = lines.count - 1
    let emptyLastMoved = moved.contains(last) && emptyLastLineFacts() != nil && !boxesMove

    if emptyLastMoved, moved.count == 1 {
      holdLastLine(lines[last].facts)
      return
    }

    relay(lines, from: previous, keepUndo: !boxesMove)
    if emptyLastMoved { holdLastLine(lines[last].facts) }
  }

  private func holdLastLine(_ facts: LineFacts) {
    pendingLine = (textView.textStorage.length, facts)
    textView.typingAttributes = pendingAttributes(facts)
    changes += 1
    tell()
    updateBar()
  }

  private func relay(_ lines: [DocumentLine], from previous: [DocumentLine], keepUndo: Bool) {
    let selected = textView.selectedRange
    let start = linePlace(of: selected.location)
    let end = linePlace(of: NSMaxRange(selected))
    redraw(lines, keepUndo: keepUndo)
    let from = location(of: start)
    let to = max(location(of: end), from)
    textView.selectedRange = NSRange(location: from, length: to - from)

    if keepUndo {
      textView.undoManager?.registerUndo(withTarget: self) { view in
        view.relay(previous, from: view.heldLines(), keepUndo: true)
      }
    }

    edited()
  }

  private func askLink() {
    let selected = textView.selectedRange
    guard selected.length > 0 else { return }
    linkRange = selected
    linkWords = (textView.textStorage.string as NSString).substring(with: selected)
    let address = textView.textStorage.attribute(linkKey, at: selected.location, effectiveRange: nil) as? String
    onLinkAsk(["address": address ?? ""])
  }

  func setLink(_ address: String) {
    let storage = textView.textStorage
    guard let range = linkRange, NSMaxRange(range) <= storage.length else { return }
    let asked = linkWords
    linkRange = nil
    linkWords = nil
    guard (storage.string as NSString).substring(with: range) == asked else { return }
    let trimmed = address.trimmingCharacters(in: .whitespacesAndNewlines)

    quietly {
      storage.beginEditing()
      if trimmed.isEmpty {
        storage.removeAttribute(linkKey, range: range)
      } else {
        storage.addAttribute(linkKey, value: trimmed, range: range)
      }
      restyleWords(in: range)
      storage.endEditing()
    }
    edited()
  }

  private func edited() {
    refreshMarks(around: textView.selectedRange)
    changes += 1
    tell()
    tellCaret()
    updateBar()
  }

  override var keyCommands: [UIKeyCommand]? {
    guard typing, let formats else { return nil }
    let chords: [String: (String, UIKeyModifierFlags)] = [
      MarkStyle.strong.rawValue: ("b", .command),
      MarkStyle.emphasis.rawValue: ("i", .command),
      MarkStyle.strike.rawValue: ("x", [.command, .shift]),
      MarkStyle.code.rawValue: ("e", .command),
      "link": ("k", .command),
    ]

    let marks: [UIKeyCommand] = (formats.marks + [formats.link].compactMap { $0 }).compactMap { record in
      guard let chord = chords[record.act] else { return nil }
      let command = UIKeyCommand(
        title: record.title,
        action: #selector(chorded(_:)),
        input: chord.0,
        modifierFlags: chord.1,
        propertyList: record.act
      )
      command.wantsPriorityOverSystemBehavior = true
      return command
    }

    guard caretParagraph()?.facts.isListItem == true else { return marks }
    let shifts = [(formats.indent, UIKeyModifierFlags()), (formats.outdent, UIKeyModifierFlags.shift)]
      .compactMap { pair -> UIKeyCommand? in
        guard let record = pair.0 else { return nil }
        let flags = pair.1
        let command = UIKeyCommand(
          title: record.title,
          action: #selector(chorded(_:)),
          input: "\t",
          modifierFlags: flags,
          propertyList: record.act
        )
        command.wantsPriorityOverSystemBehavior = true
        return command
      }

    return marks + shifts
  }

  @objc private func chorded(_ command: UIKeyCommand) {
    guard let act = command.propertyList as? String else { return }
    perform(act)
  }

  private func tellCaret() {
    let string = textView.textStorage.string as NSString
    let selected = textView.selectedRange
    let caret = min(selected.location, string.length)
    let end = min(NSMaxRange(selected), string.length)
    let line = string.paragraphRange(for: NSRange(location: caret, length: 0))
    let lineEnd = NSMaxRange(line) > line.location && NSMaxRange(line) <= string.length
      && string.character(at: NSMaxRange(line) - 1) == 0x0A ? NSMaxRange(line) - 1 : NSMaxRange(line)
    let afterEnd = max(lineEnd, end)

    onCaret([
      "before": string.substring(with: NSRange(location: line.location, length: caret - line.location)),
      "after": string.substring(with: NSRange(location: end, length: afterEnd - end)),
      "caret": caret,
      "selected": selected.length > 0,
    ])
  }

  private func pickRange(over word: Word?) -> NSRange {
    let string = textView.textStorage.string as NSString
    let caret = textView.selectedRange
    guard let word, !word.text.isEmpty else { return caret }
    let length = (word.text as NSString).length
    let read = NSRange(location: word.start, length: length)

    if word.start >= 0, NSMaxRange(read) <= string.length, string.substring(with: read) == word.text {
      return read
    }

    let lineStart = string.lineRange(for: NSRange(location: min(caret.location, string.length), length: 0)).location
    let reach = min(NSMaxRange(caret) + length, string.length)
    let found = string.range(of: word.text, options: .backwards, range: NSRange(location: lineStart, length: reach - lineStart))

    return found.location == NSNotFound ? caret : found
  }

  private func replacePicked(_ range: NSRange, with words: String, pills: [Pill]) {
    let storage = textView.textStorage
    guard editable, NSMaxRange(range) <= storage.length,
      let start = textView.position(from: textView.beginningOfDocument, offset: range.location),
      let end = textView.position(from: start, offset: range.length),
      let replaced = textView.textRange(from: start, to: end)
    else { return }
    let factsAt = min(range.location, max(storage.length - 1, 0))
    let facts = storage.length > 0 ? storage.attribute(lineKey, at: factsAt, effectiveRange: nil) as? LineFacts : nil
    let paragraph = storage.length > 0 ? storage.attribute(.paragraphStyle, at: factsAt, effectiveRange: nil) : nil
    let laid = NSRange(location: range.location, length: (words as NSString).length)

    textView.changeApartFromKeyboard {
      quietly {
        if textView.markedTextRange != nil { textView.unmarkText() }
        textView.replace(replaced, withText: words)
        typed = nil
        storage.beginEditing()
        var attributes = wordAttributes(facts?.drawnKind ?? .paragraph, facts?.level, [], nil)
        if let facts { attributes[lineKey] = facts }
        if let paragraph { attributes[.paragraphStyle] = paragraph }
        storage.setAttributes(attributes, range: laid)
        for (index, pill) in pills.enumerated() {
          let character = NSRange(location: laid.location + index * 2, length: 1)
          storage.addAttribute(.attachment, value: pillAttachment(pill), range: character)
        }
        storage.endEditing()
      }
      textView.selectedRange = NSRange(location: NSMaxRange(laid), length: 0)
    }
    placeholderLabel.isHidden = storage.length > 0
    edited()
  }

  func insertPills(_ pills: [Pill], over word: Word?) {
    guard !pills.isEmpty else { return }
    replacePicked(pickRange(over: word), with: Array(repeating: "\u{FFFC} ", count: pills.count).joined(), pills: pills)
  }

  func rewriteWord(_ text: String, over word: Word?) {
    replacePicked(pickRange(over: word), with: text, pills: [])
  }

  private func heldLines() -> [DocumentLine] {
    let storage = textView.textStorage
    let string = storage.string as NSString
    guard string.length > 0 else { return [] }
    var lines: [DocumentLine] = []
    var location = 0

    while location < string.length {
      let paragraph = string.paragraphRange(for: NSRange(location: location, length: 0))
      let ends = NSMaxRange(paragraph) > paragraph.location
        && string.character(at: NSMaxRange(paragraph) - 1) == 0x0A
      let content = NSRange(location: paragraph.location, length: paragraph.length - (ends ? 1 : 0))
      lines.append(heldLine(content, in: paragraph, after: lines.last?.facts))
      location = NSMaxRange(paragraph)
    }

    if string.character(at: string.length - 1) == 0x0A {
      let end = NSRange(location: string.length, length: 0)
      let pending = pendingLine.flatMap { $0.at == string.length ? $0.facts : nil }
      lines.append(heldLine(end, in: end, after: pending ?? lines.last?.facts))
    }

    return lines
  }

  private func heldLine(_ content: NSRange, in paragraph: NSRange, after before: LineFacts?) -> DocumentLine {
    let storage = textView.textStorage
    let string = storage.string as NSString
    var held: LineFacts?
    storage.enumerateAttribute(lineKey, in: paragraph) { value, _, stop in
      guard let value = value as? LineFacts else { return }
      held = value
      stop.pointee = true
    }
    var facts = held ?? before ?? LineFacts(block: -1, kind: DocumentKind.paragraph.rawValue)
    if facts.itemKind == .taskList { facts = facts.with(checked: false) }
    var runs: [DocumentRun] = []

    storage.enumerateAttributes(in: content) { attributes, range, _ in
      if let box = attributes[.attachment] as? TaskBoxAttachment {
        facts = facts.with(checked: box.checked)
        return
      }

      if let pill = attributes[.attachment] as? PillAttachment {
        runs.append(.pill(pill.pill))
        return
      }

      if let block = attributes[.attachment] as? BlockAttachment {
        if let card = block.card { runs.append(.card(card)) }
        return
      }

      if let shown = attributes[.attachment] as? MediaAttachment {
        runs.append(.media(shown.run))
        return
      }

      if let shown = attributes[.attachment] as? TableAttachment {
        runs.append(.table(shown.table))
        return
      }

      var text = string.substring(with: range)
      if facts.itemKind == .taskList, range.location == content.location + 1, runs.isEmpty, text.hasPrefix(" ") {
        text.removeFirst()
      }
      if text.isEmpty { return }
      let marks = attributes[markStylesKey] as? [String] ?? []
      let link = attributes[linkKey] as? String

      if case .words(let before, let beforeMarks, let beforeLink)? = runs.last, beforeMarks == marks, beforeLink == link {
        runs[runs.count - 1] = .words(before + text, marks: marks, link: link)
      } else {
        runs.append(.words(text, marks: marks, link: link))
      }
    }

    return DocumentLine(facts: facts, runs: runs)
  }

  private func tell() {
    onLines(["lines": heldLines().map(\.told), "changes": changes])
  }
}

extension LineFacts {
  func with(checked: Bool) -> LineFacts {
    LineFacts(
      block: block,
      kind: kind,
      level: level,
      start: start,
      language: language,
      locked: locked,
      checked: checked,
      from: from,
      depth: depth,
      marker: marker
    )
  }

  func at(depth next: Int) -> LineFacts {
    let marker = next == 0 ? nil : ListMarker(itemKind)?.rawValue
    let drawn = next == 0 ? drawnKind : (marker.flatMap(ListMarker.init(rawValue:)) ?? .bullet).kind
    return LineFacts(
      block: block,
      kind: kind,
      level: level,
      start: start,
      language: language,
      locked: locked,
      checked: drawn == .taskList ? checked ?? false : nil,
      from: from,
      depth: next == 0 ? nil : next,
      marker: marker
    )
  }
}

extension DocumentFieldView: NSTextLayoutManagerDelegate {
  func textLayoutManager(
    _ textLayoutManager: NSTextLayoutManager,
    textLayoutFragmentFor location: NSTextLocation,
    in textElement: NSTextElement
  ) -> NSTextLayoutFragment {
    ItemMarkFragment(textElement: textElement, range: textElement.elementRange)
  }
}

func pillAddress(_ markdown: String) -> String? {
  guard let open = markdown.range(of: "](", options: .backwards), markdown.hasSuffix(")") else { return nil }
  let address = markdown[open.upperBound..<markdown.index(before: markdown.endIndex)]
  return address.isEmpty ? nil : String(address)
}

final class DocumentTextView: UITextView {
  var aroundCopy: ((() -> Void) -> Void)?

  override func copy(_ sender: Any?) {
    guard let aroundCopy else { return super.copy(sender) }
    aroundCopy { super.copy(sender) }
  }
}

final class RestParagraph: UIAccessibilityElement {
  var activates: (() -> Bool)?

  override func accessibilityActivate() -> Bool {
    activates?() ?? false
  }
}

private final class FirstResponderFinder: NSObject {
  static weak var found: UIResponder?

  static func current() -> UIResponder? {
    found = nil
    UIApplication.shared.sendAction(#selector(UIResponder.vespinDocumentClaimFirstResponder), to: nil, from: nil, for: nil)
    return found
  }
}

extension UIResponder {
  @objc fileprivate func vespinDocumentClaimFirstResponder() {
    FirstResponderFinder.found = self
  }
}
