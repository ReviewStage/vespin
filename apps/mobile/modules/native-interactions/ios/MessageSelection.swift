import UIKit

// Prototype only. `-inlineSelection double` or `-inlineSelection hold` at launch picks the gesture.
enum InlineSelectionGesture: String {
  case double
  case hold

  static let chosen = UserDefaults.standard.string(forKey: "inlineSelection")
    .flatMap(InlineSelectionGesture.init(rawValue:))
}

private let attachmentCharacter = "\u{FFFC}"

private let unseenCharacters: Set<Character> = ["\u{200B}", "\u{2060}"]

private let gripReach: CGFloat = 24

private let paragraphClass: AnyClass? = NSClassFromString("RCTParagraphComponentView")

@MainActor
private func paragraphText(_ view: UIView) -> NSAttributedString? {
  guard view.responds(to: NSSelectorFromString("attributedText")) else { return nil }
  return view.value(forKey: "attributedText") as? NSAttributedString
}

/// One React Native paragraph, laid out again exactly as React Native lays it out to draw it.
@MainActor
private final class Passage {
  let view: UIView
  let storage: NSTextStorage
  let manager = NSLayoutManager()
  let container: NSTextContainer
  let start: Int
  let named: [String]

  var length: Int { storage.length }
  var end: Int { start + length }

  init(view: UIView, text: NSAttributedString, start: Int) {
    self.view = view
    self.start = start
    storage = NSTextStorage(attributedString: text)
    container = NSTextContainer(size: view.bounds.size)
    container.lineFragmentPadding = 0
    container.lineBreakMode = .byClipping
    manager.usesFontLeading = false
    manager.addTextContainer(container)
    storage.addLayoutManager(manager)
    named = Passage.names(under: view)
  }

  private static func names(under view: UIView) -> [String] {
    paragraphs(under: view, nested: true).map { paragraphText($0)?.string ?? "" }
  }

  static func paragraphs(under view: UIView, nested: Bool) -> [UIView] {
    guard let paragraphClass else { return [] }
    return view.subviews.flatMap { child -> [UIView] in
      if child.isHidden || child.alpha < 0.01 { return [] }
      if child.isKind(of: paragraphClass) { return [child] }
      if !nested, child is ContextMenuView { return [] }
      return paragraphs(under: child, nested: nested)
    }
  }

  func holds(_ point: CGPoint) -> Bool {
    guard length > 0 else { return false }
    let glyphs = manager.glyphRange(for: container)
    var held = false
    manager.enumerateLineFragments(forGlyphRange: glyphs) { _, used, _, _, stop in
      if used.insetBy(dx: -4, dy: -2).contains(point) {
        held = true
        stop.pointee = true
      }
    }
    return held
  }

  func offset(at point: CGPoint) -> Int {
    guard length > 0 else { return 0 }
    var fraction: CGFloat = 0
    let index = manager.characterIndex(
      for: point, in: container, fractionOfDistanceBetweenInsertionPoints: &fraction)
    let whole = (storage.string as NSString).rangeOfComposedCharacterSequence(at: min(index, length - 1))
    return fraction > 0.5 ? NSMaxRange(whole) : whole.location
  }

  func word(at point: CGPoint, chips: Bool = false) -> NSRange? {
    guard length > 0 else { return nil }
    let index = min(manager.characterIndex(
      for: point, in: container, fractionOfDistanceBetweenInsertionPoints: nil), length - 1)
    let words = storage.string as NSString
    if words.substring(with: NSRange(location: index, length: 1)) == attachmentCharacter {
      return chips ? NSRange(location: index, length: 1) : nil
    }
    let line = words.lineRange(for: NSRange(location: index, length: 0))
    var nearest: NSRange?
    var distance = Int.max
    words.enumerateSubstrings(in: line, options: .byWords) { _, range, _, stop in
      let away = index < range.location ? range.location - index : max(0, index - NSMaxRange(range) + 1)
      if away < distance {
        distance = away
        nearest = range
      }
      if away == 0 { stop.pointee = true }
    }
    return nearest ?? words.rangeOfComposedCharacterSequence(at: index)
  }

  func rects(for range: NSRange) -> [CGRect] {
    let glyphs = manager.glyphRange(forCharacterRange: range, actualCharacterRange: nil)
    var rects: [CGRect] = []
    manager.enumerateEnclosingRects(
      forGlyphRange: glyphs, withinSelectedGlyphRange: glyphs, in: container
    ) { rect, _ in
      if rect.width > 0 { rects.append(rect) }
    }
    return rects
  }

  func caret(at offset: Int) -> CGRect {
    guard length > 0 else { return CGRect(x: 0, y: 0, width: 2, height: view.bounds.height) }
    let atEnd = offset >= length
    let glyph = manager.glyphIndexForCharacter(at: atEnd ? length - 1 : offset)
    let box = manager.boundingRect(forGlyphRange: NSRange(location: glyph, length: 1), in: container)
    return CGRect(x: (atEnd ? box.maxX : box.minX) - 1, y: box.minY, width: 2, height: box.height)
  }

  func copied(_ range: NSRange) -> String {
    let words = storage.string as NSString
    var next = words.substring(to: range.location).components(separatedBy: attachmentCharacter).count - 1
    var copied = ""
    for character in words.substring(with: range) {
      if String(character) == attachmentCharacter {
        copied += next < named.count ? named[next] : ""
        next += 1
      } else if !unseenCharacters.contains(character) {
        copied.append(character == "\u{00A0}" ? " " : character)
      }
    }
    return copied
  }
}

private final class TextPlace: UITextPosition {
  let offset: Int

  init(_ offset: Int) {
    self.offset = offset
  }
}

private final class TextSpan: UITextRange {
  let range: NSRange

  init(_ range: NSRange) {
    self.range = range
  }

  override var start: UITextPosition { TextPlace(range.location) }
  override var end: UITextPosition { TextPlace(NSMaxRange(range)) }
  override var isEmpty: Bool { range.length == 0 }
}

private final class SpanRect: UITextSelectionRect {
  private let box: CGRect
  private let first: Bool
  private let last: Bool

  init(_ box: CGRect, first: Bool, last: Bool) {
    self.box = box
    self.first = first
    self.last = last
  }

  override var rect: CGRect { box }
  override var writingDirection: NSWritingDirection { .leftToRight }
  override var containsStart: Bool { first }
  override var containsEnd: Bool { last }
  override var isVertical: Bool { false }
}

/// Selects words in the text React Native already drew in `host`. Nothing of the message is redrawn:
/// this lies over it, holds the system's highlight and handles, and takes only the touches on them.
@MainActor
final class MessageSelectionView: UIView, UITextInput, UIEditMenuInteractionDelegate,
  UITextSelectionDisplayInteractionDelegate,
  UIGestureRecognizerDelegate
{
  private static weak var standing: MessageSelectionView?

  private weak var host: UIView?
  private var passages: [Passage] = []
  private var picked = NSRange(location: 0, length: 0)
  private var display: UITextSelectionDisplayInteraction?
  private lazy var editMenu = UIEditMenuInteraction(delegate: self)
  private let handlePress = UILongPressGestureRecognizer()
  private var outsideTap: UITapGestureRecognizer?
  private var loupe: UITextLoupeSession?
  private var anchor = 0
  private var reach = CGVector.zero
  private let startGrip = UIView()
  private let endGrip = UIView()

  private(set) var dragging = false

  static func word(at point: CGPoint, in host: UIView) -> Bool {
    Passage.paragraphs(under: host, nested: false).contains { view in
      guard let text = paragraphText(view), text.length > 0 else { return false }
      let local = view.convert(point, from: host)
      guard view.bounds.insetBy(dx: -4, dy: -2).contains(local) else { return false }
      let passage = Passage(view: view, text: text, start: 0)
      return passage.holds(local) && passage.word(at: local) != nil
    }
  }

  init(over host: UIView) {
    self.host = host
    super.init(frame: host.bounds)
    autoresizingMask = [.flexibleWidth, .flexibleHeight]
    backgroundColor = .clear
    isAccessibilityElement = false

    var start = 0
    for view in Passage.paragraphs(under: host, nested: false) {
      guard let text = paragraphText(view), text.length > 0 else { continue }
      let passage = Passage(view: view, text: text, start: start)
      passages.append(passage)
      start = passage.end + 1
    }

    for (grip, id) in [(startGrip, "selection-start"), (endGrip, "selection-end")] {
      grip.isUserInteractionEnabled = false
      grip.isAccessibilityElement = true
      grip.accessibilityIdentifier = id
      grip.accessibilityLabel = id
      addSubview(grip)
    }

    addInteraction(editMenu)
    handlePress.minimumPressDuration = 0
    handlePress.delegate = self
    handlePress.addTarget(self, action: #selector(draggedHandle(_:)))
    addGestureRecognizer(handlePress)
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) {
    fatalError("init(coder:) is not used")
  }

  // MARK: Beginning and ending

  func begin(nearest point: CGPoint) -> Bool {
    guard let host, let window = host.window, let passage = self.passage(nearest: point),
      let word = passage.word(at: passage.view.convert(point, from: host), chips: true)
    else { return false }

    if MessageSelectionView.standing !== self { MessageSelectionView.standing?.end() }
    MessageSelectionView.standing = self
    host.addSubview(self)

    let display = UITextSelectionDisplayInteraction(textInput: self, delegate: self)
    addInteraction(display)
    display.isActivated = true
    self.display = display

    let tap = UITapGestureRecognizer(target: self, action: #selector(tappedWindow(_:)))
    tap.cancelsTouchesInView = false
    tap.delegate = self
    window.addGestureRecognizer(tap)
    outsideTap = tap

    anchor = passage.start + word.location
    wordSpan = NSRange(location: anchor, length: word.length)
    pick(wordSpan)
    UISelectionFeedbackGenerator().selectionChanged()
    return true
  }

  func end() {
    if MessageSelectionView.standing === self { MessageSelectionView.standing = nil }
    loupe?.invalidate()
    loupe = nil
    editMenu.dismissMenu()
    if let outsideTap { outsideTap.view?.removeGestureRecognizer(outsideTap) }
    outsideTap = nil
    display?.isActivated = false
    removeFromSuperview()
    onEnd?()
  }

  var onEnd: (() -> Void)?

  var stillDrawn: Bool {
    guard let host else { return false }
    return passages.allSatisfy { passage in
      passage.view.isDescendant(of: host) && passage.view.bounds.size == passage.container.size
        && paragraphText(passage.view)?.string == passage.storage.string
    }
  }

  // MARK: Holding a word, then sliding

  private var wordSpan = NSRange(location: 0, length: 0)

  func slide(to point: CGPoint) {
    guard let host, let passage = self.passage(nearest: point),
      let word = passage.word(at: passage.view.convert(point, from: host), chips: true)
    else { return }
    let there = NSRange(location: passage.start + word.location, length: word.length)
    pick(NSUnionRange(wordSpan, there))
  }

  func raiseMenu() {
    let box = pickedBox()
    guard !box.isNull else { return }
    editMenu.presentEditMenu(
      with: UIEditMenuConfiguration(identifier: nil, sourcePoint: CGPoint(x: box.midX, y: box.minY)))
  }

  private func pick(_ range: NSRange) {
    guard range.length > 0, range != picked else { return }
    picked = range
    display?.setNeedsSelectionUpdate()
    placeGrips()
  }

  private func placeGrips() {
    let side = gripReach
    let start = caret(at: picked.location)
    let end = caret(at: NSMaxRange(picked))
    startGrip.frame = CGRect(x: start.midX - side / 2, y: start.minY - side / 2, width: side, height: side)
    endGrip.frame = CGRect(x: end.midX - side / 2, y: end.maxY - side / 2, width: side, height: side)
  }

  // MARK: Dragging a handle

  private func handle(at point: CGPoint) -> UIView? {
    guard picked.length > 0 else { return nil }
    let near = [startGrip, endGrip].map { grip -> (UIView, CGFloat) in
      let caret = self.caret(at: grip === startGrip ? picked.location : NSMaxRange(picked))
      let across = max(caret.minX - point.x, 0, point.x - caret.maxX)
      let down = max(caret.minY - point.y, 0, point.y - caret.maxY)
      return (grip, hypot(across, down))
    }
    guard let nearest = near.min(by: { $0.1 < $1.1 }), nearest.1 < gripReach else { return nil }
    return nearest.0
  }

  override func hitTest(_ point: CGPoint, with event: UIEvent?) -> UIView? {
    handle(at: point) == nil ? nil : self
  }

  @objc private func draggedHandle(_ press: UILongPressGestureRecognizer) {
    let point = press.location(in: self)
    switch press.state {
    case .began:
      guard let grip = handle(at: point) else { return }
      dragging = true
      cancelReactPresses(above: self)
      editMenu.dismissMenu()
      let isStart = grip === startGrip
      let moving = caret(at: isStart ? picked.location : NSMaxRange(picked))
      anchor = isStart ? NSMaxRange(picked) : picked.location
      reach = CGVector(dx: moving.midX - point.x, dy: moving.midY - point.y)
      loupe = UITextLoupeSession.begin(
        at: CGPoint(x: moving.midX, y: moving.midY), fromSelectionWidgetView: nil, in: self)
    case .changed:
      guard dragging else { return }
      let aimed = CGPoint(x: point.x + reach.dx, y: point.y + reach.dy)
      guard let offset = self.offset(nearest: aimed) else { return }
      let range = NSRange(location: min(anchor, offset), length: abs(anchor - offset))
      if range.length > 0, range != picked {
        pick(range)
        UISelectionFeedbackGenerator().selectionChanged()
      }
      loupe?.move(to: aimed, withCaretRect: caret(at: offset), trackingCaret: true)
    case .ended, .cancelled, .failed:
      guard dragging else { return }
      dragging = false
      loupe?.invalidate()
      loupe = nil
      raiseMenu()
    default:
      break
    }
  }

  @objc private func tappedWindow(_ tap: UITapGestureRecognizer) {
    let point = tap.location(in: self)
    if handle(at: point) != nil { return }
    let onPicked = boxes(for: picked).contains { $0.contains(point) }
    DispatchQueue.main.async { [weak self] in
      if onPicked { self?.raiseMenu() } else { self?.end() }
    }
  }

  func gestureRecognizer(
    _ gestureRecognizer: UIGestureRecognizer,
    shouldRecognizeSimultaneouslyWith otherGestureRecognizer: UIGestureRecognizer
  ) -> Bool {
    gestureRecognizer === outsideTap
  }

  // MARK: The edit menu

  func editMenuInteraction(
    _ interaction: UIEditMenuInteraction,
    menuFor configuration: UIEditMenuConfiguration,
    suggestedActions: [UIMenuElement]
  ) -> UIMenu? {
    let words = copied(picked)
    let copy = UIAction(title: "Copy") { _ in UIPasteboard.general.string = words }
    let whole = wholeRange()
    guard picked != whole else { return UIMenu(children: [copy]) }
    let all = UIAction(title: "Select All") { [weak self] _ in
      self?.pick(whole)
      DispatchQueue.main.asyncAfter(deadline: .now() + 0.35) { self?.raiseMenu() }
    }
    return UIMenu(children: [copy, all])
  }

  func editMenuInteraction(
    _ interaction: UIEditMenuInteraction,
    targetRectFor configuration: UIEditMenuConfiguration
  ) -> CGRect {
    let box = pickedBox()
    return box.isNull ? bounds : box.insetBy(dx: 0, dy: -8)
  }

  // MARK: Where words are

  private func wholeRange() -> NSRange {
    NSRange(location: 0, length: passages.last?.end ?? 0)
  }

  private func passage(nearest point: CGPoint) -> Passage? {
    guard let host else { return nil }
    return passages.min { distance(from: point, to: $0, in: host) < distance(from: point, to: $1, in: host) }
  }

  private func distance(from point: CGPoint, to passage: Passage, in host: UIView) -> CGFloat {
    let box = passage.view.convert(passage.view.bounds, to: host)
    let across = max(box.minX - point.x, 0, point.x - box.maxX)
    let down = max(box.minY - point.y, 0, point.y - box.maxY)
    return down * 1000 + across
  }

  private func passage(holding offset: Int) -> Passage? {
    passages.last { $0.start <= offset } ?? passages.first
  }

  private func offset(nearest point: CGPoint) -> Int? {
    guard let passage = self.passage(nearest: point) else { return nil }
    return passage.start + passage.offset(at: passage.view.convert(point, from: self))
  }

  private func caret(at offset: Int) -> CGRect {
    guard let passage = self.passage(holding: offset) else { return .zero }
    return convert(passage.caret(at: min(offset - passage.start, passage.length)), from: passage.view)
  }

  private func boxes(for range: NSRange) -> [CGRect] {
    passages.flatMap { passage -> [CGRect] in
      let part = NSIntersectionRange(range, NSRange(location: passage.start, length: passage.length))
      guard part.length > 0 else { return [] }
      return passage.rects(for: NSRange(location: part.location - passage.start, length: part.length))
        .map { convert($0, from: passage.view) }
    }
  }

  private func pickedBox() -> CGRect {
    let whole = boxes(for: picked).reduce(CGRect.null) { $0.union($1) }
    guard let window, !whole.isNull else { return whole }
    let seen = whole.intersection(convert(window.bounds, from: window))
    return seen.isNull || seen.isEmpty ? whole : seen
  }

  private func copied(_ range: NSRange) -> String {
    var copied = ""
    var above: CGRect?
    for passage in passages {
      let part = NSIntersectionRange(range, NSRange(location: passage.start, length: passage.length))
      guard part.length > 0 else { continue }
      let box = convert(passage.view.bounds, from: passage.view)
      if let above { copied += box.minY < above.midY ? " " : "\n\n" }
      copied += passage.copied(NSRange(location: part.location - passage.start, length: part.length))
      above = box
    }
    return copied
  }

  // MARK: UITextInput, which the system's highlight and handles read

  var inputDelegate: (any UITextInputDelegate)?
  lazy var tokenizer: any UITextInputTokenizer = UITextInputStringTokenizer(textInput: self)
  var markedTextStyle: [NSAttributedString.Key: Any]?
  var markedTextRange: UITextRange? { nil }
  var hasText: Bool { !passages.isEmpty }

  var selectedTextRange: UITextRange? {
    get { picked.length > 0 ? TextSpan(picked) : nil }
    set {
      if let span = newValue as? TextSpan { pick(span.range) }
    }
  }

  var beginningOfDocument: UITextPosition { TextPlace(0) }
  var endOfDocument: UITextPosition { TextPlace(NSMaxRange(wholeRange())) }

  func insertText(_ text: String) {}
  func deleteBackward() {}
  func replace(_ range: UITextRange, withText text: String) {}
  func setMarkedText(_ markedText: String?, selectedRange: NSRange) {}
  func unmarkText() {}

  func text(in range: UITextRange) -> String? {
    (range as? TextSpan).map { copied($0.range) }
  }

  func textRange(from fromPosition: UITextPosition, to toPosition: UITextPosition) -> UITextRange? {
    guard let from = fromPosition as? TextPlace, let to = toPosition as? TextPlace else { return nil }
    return TextSpan(
      NSRange(location: min(from.offset, to.offset), length: abs(to.offset - from.offset)))
  }

  func position(from position: UITextPosition, offset: Int) -> UITextPosition? {
    guard let place = position as? TextPlace else { return nil }
    let moved = place.offset + offset
    return moved < 0 || moved > NSMaxRange(wholeRange()) ? nil : TextPlace(moved)
  }

  func position(
    from position: UITextPosition, in direction: UITextLayoutDirection, offset: Int
  ) -> UITextPosition? {
    self.position(from: position, offset: direction == .left || direction == .up ? -offset : offset)
  }

  func compare(_ position: UITextPosition, to other: UITextPosition) -> ComparisonResult {
    guard let one = position as? TextPlace, let two = other as? TextPlace, one.offset != two.offset
    else { return .orderedSame }
    return one.offset < two.offset ? .orderedAscending : .orderedDescending
  }

  func offset(from: UITextPosition, to toPosition: UITextPosition) -> Int {
    guard let from = from as? TextPlace, let to = toPosition as? TextPlace else { return 0 }
    return to.offset - from.offset
  }

  func position(within range: UITextRange, farthestIn direction: UITextLayoutDirection) -> UITextPosition? {
    direction == .left || direction == .up ? range.start : range.end
  }

  func characterRange(
    byExtending position: UITextPosition, in direction: UITextLayoutDirection
  ) -> UITextRange? {
    guard let other = self.position(from: position, in: direction, offset: 1) else { return nil }
    return textRange(from: position, to: other)
  }

  func baseWritingDirection(
    for position: UITextPosition, in direction: UITextStorageDirection
  ) -> NSWritingDirection {
    .leftToRight
  }

  func setBaseWritingDirection(_ writingDirection: NSWritingDirection, for range: UITextRange) {}

  func firstRect(for range: UITextRange) -> CGRect {
    guard let span = range as? TextSpan else { return .null }
    return boxes(for: span.range).first ?? .null
  }

  func caretRect(for position: UITextPosition) -> CGRect {
    (position as? TextPlace).map { caret(at: $0.offset) } ?? .zero
  }

  func selectionRects(for range: UITextRange) -> [UITextSelectionRect] {
    guard let span = range as? TextSpan else { return [] }
    let boxes = self.boxes(for: span.range)
    return boxes.enumerated().map { index, box in
      SpanRect(box, first: index == 0, last: index == boxes.count - 1)
    }
  }

  func closestPosition(to point: CGPoint) -> UITextPosition? {
    offset(nearest: point).map(TextPlace.init)
  }

  func closestPosition(to point: CGPoint, within range: UITextRange) -> UITextPosition? {
    guard let span = range as? TextSpan, let offset = self.offset(nearest: point) else { return nil }
    return TextPlace(min(max(offset, span.range.location), NSMaxRange(span.range)))
  }

  func characterRange(at point: CGPoint) -> UITextRange? {
    guard let offset = self.offset(nearest: point), offset < NSMaxRange(wholeRange()) else { return nil }
    return TextSpan(NSRange(location: offset, length: 1))
  }
}
