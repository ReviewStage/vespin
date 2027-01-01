import UIKit

private let attachmentCharacter = "\u{FFFC}"

private let unseenCharacters: Set<Character> = ["\u{200B}", "\u{2060}"]

private let wordsId = "selectable-words"

private let cellId = "selectable-cell"

private let cardId = "selectable-card"

private let cardKeyId = "selectable-card-key"

private let wordJoiner = "\u{2060}"

private let wordsEnd = "\u{2063}"

private let gripReach: CGFloat = 24

private let edgeReach: CGFloat = 70

private let edgeSpeed: CGFloat = 900

private let edgeSlack: CGFloat = 12

private let tightGap: CGFloat = 5

private let paragraphClass: AnyClass? = NSClassFromString("RCTParagraphComponentView")

@MainActor
func listScroll(above view: UIView) -> UIScrollView? {
  var ancestor = view.superview
  while let current = ancestor {
    if let scroll = current as? UIScrollView { return scroll }
    ancestor = current.superview
  }
  return nil
}

@MainActor
func listContent(of scroll: UIScrollView, above view: UIView) -> UIView? {
  var ancestor: UIView? = view
  while let current = ancestor, current.superview !== scroll { ancestor = current.superview }
  return ancestor
}

@MainActor
func visibleBand(of scroll: UIScrollView) -> ClosedRange<CGFloat> {
  let top = scroll.contentOffset.y + max(scroll.safeAreaInsets.top, scroll.adjustedContentInset.top)
  let bottom = scroll.contentOffset.y + scroll.bounds.height
    - max(scroll.safeAreaInsets.bottom, scroll.adjustedContentInset.bottom)
  return top...max(top, bottom)
}

@MainActor
private func property(_ key: String, of view: UIView) -> Any? {
  view.responds(to: NSSelectorFromString(key)) ? view.value(forKey: key) : nil
}

@MainActor
private func paragraphText(_ view: UIView) -> NSAttributedString? {
  property("attributedText", of: view) as? NSAttributedString
}

@MainActor
private func paragraphId(_ view: UIView) -> String? {
  property("nativeId", of: view) as? String
}

private func beforeWordsEnd(_ text: String) -> String {
  let end = (text as NSString).range(of: wordsEnd).location
  return end == NSNotFound ? text : (text as NSString).substring(to: end)
}

@MainActor
private func wordsFrame(in view: UIView) -> CGRect {
  guard let drawn = property("contentView", of: view) as? UIView,
    let frame = property("drawingFrame", of: drawn) as? CGRect
  else { return view.bounds }
  return frame.offsetBy(dx: drawn.frame.minX, dy: drawn.frame.minY)
}

@MainActor
private final class Passage {
  let row: String
  let place: Int
  let part: Int
  let markdown: String
  weak var view: UIView?
  let storage: NSTextStorage
  let manager = NSLayoutManager()
  let container: NSTextContainer
  let joint: String
  let length: Int
  let frame: CGRect
  let cardKey: String?
  weak var sideways: UIScrollView?
  var start = 0
  private var named: [Int: String] = [:]

  var end: Int { start + length }

  init(
    row: String, place: Int, part: Int = 0, markdown: String = "", view: UIView, text: NSAttributedString,
    joint: String
  ) {
    self.row = row
    self.place = place
    self.part = part
    self.markdown = markdown
    self.view = view
    self.joint = joint
    frame = wordsFrame(in: view)
    cardKey = paragraphId(view) == cardId ? Passage.key(besides: view) : nil
    storage = NSTextStorage(attributedString: text)
    length = (beforeWordsEnd(text.string) as NSString).length
    container = NSTextContainer(size: frame.size)
    container.lineFragmentPadding = 0
    container.lineBreakMode = .byClipping
    manager.usesFontLeading = false
    manager.addTextContainer(container)
    storage.addLayoutManager(manager)
    nameChips(in: view)
  }

  private static func key(besides title: UIView) -> String {
    guard let card = title.superview,
      let view = paragraphs(under: card, ids: [cardKeyId]).first, let key = paragraphText(view)
    else { return "" }
    return beforeWordsEnd(key.string) + " "
  }

  func nameChips(in view: UIView) {
    var names = Passage.paragraphs(under: view, ids: [wordsId], opening: true)
      .map { paragraphText($0)?.string ?? "" }[...]
    storage.enumerateAttribute(.attachment, in: NSRange(location: 0, length: storage.length)) { value, range, _ in
      guard value != nil else { return }
      for place in range.location..<NSMaxRange(range) { named[place] = names.popFirst() }
    }
  }

  static func paragraphs(
    under view: UIView, ids: Set<String> = [wordsId, cellId], opening: Bool = false
  ) -> [UIView] {
    guard let paragraphClass else { return [] }
    return view.subviews.flatMap { child -> [UIView] in
      if child.isHidden || child.alpha < 0.01 { return [] }
      if child.isKind(of: paragraphClass) {
        return paragraphId(child).map { ids.contains($0) } == true ? [child] : []
      }
      if !opening, child is ContextMenuView || !child.accessibilityTraits.isDisjoint(with: [.button, .link]) {
        return paragraphs(under: child, ids: ids.contains(wordsId) ? [cardId] : ids, opening: true)
      }
      return paragraphs(under: child, ids: ids, opening: opening)
    }
  }

  static func joint(from above: CGRect?, to box: CGRect, cells: Bool) -> String {
    guard let above else { return "\n\n" }
    if box.minY < above.midY { return cells ? "\t" : " " }
    return cells || box.minY - above.maxY < UIFontMetrics.default.scaledValue(for: tightGap) ? "\n" : "\n\n"
  }

  private func inWords(_ point: CGPoint) -> CGPoint {
    CGPoint(x: point.x - frame.minX, y: point.y - frame.minY)
  }

  func holds(_ viewPoint: CGPoint) -> Bool {
    guard length > 0 else { return false }
    let point = inWords(viewPoint)
    let index = manager.characterIndex(
      for: point, in: container, fractionOfDistanceBetweenInsertionPoints: nil)
    guard index < length else { return false }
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

  func offset(at viewPoint: CGPoint) -> Int {
    guard length > 0 else { return 0 }
    let point = inWords(viewPoint)
    var fraction: CGFloat = 0
    let index = manager.characterIndex(
      for: point, in: container, fractionOfDistanceBetweenInsertionPoints: &fraction)
    if cardKey != nil { return index < length / 2 ? 0 : length }
    let whole = (storage.string as NSString).rangeOfComposedCharacterSequence(at: min(index, length - 1))
    return min(fraction > 0.5 ? NSMaxRange(whole) : whole.location, length)
  }

  func word(at viewPoint: CGPoint, chips: Bool = false) -> NSRange? {
    guard length > 0 else { return nil }
    if cardKey != nil { return chips ? NSRange(location: 0, length: length) : nil }
    let point = inWords(viewPoint)
    let index = min(manager.characterIndex(
      for: point, in: container, fractionOfDistanceBetweenInsertionPoints: nil), length - 1)
    let words = storage.string as NSString
    if words.substring(with: NSRange(location: index, length: 1)) == attachmentCharacter {
      return chips ? NSRange(location: index, length: 1) : nil
    }
    let line = NSIntersectionRange(
      words.lineRange(for: NSRange(location: index, length: 0)), NSRange(location: 0, length: length))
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
      if rect.width > 0 { rects.append(rect.offsetBy(dx: self.frame.minX, dy: self.frame.minY)) }
    }
    return rects
  }

  func caret(at offset: Int) -> CGRect {
    guard length > 0 else { return CGRect(x: 0, y: 0, width: 2, height: frame.maxY) }
    let atEnd = offset >= length
    let glyph = manager.glyphIndexForCharacter(at: atEnd ? length - 1 : offset)
    let box = manager.boundingRect(forGlyphRange: NSRange(location: glyph, length: 1), in: container)
    return CGRect(
      x: frame.minX + (atEnd ? box.maxX : box.minX) - 1, y: frame.minY + box.minY, width: 2, height: box.height)
  }

  func copied(_ range: NSRange, chipMark: String = "") -> String {
    guard range.length > 0 else { return "" }
    let words = storage.string as NSString
    if let cardKey { return chipMark + cardKey + words.substring(to: length) + chipMark }
    var copied = ""
    words.enumerateSubstrings(
      in: range, options: .byComposedCharacterSequences
    ) { character, place, _, _ in
      guard let character else { return }
      if character == attachmentCharacter {
        copied += chipMark + (self.named[place.location] ?? "") + chipMark
      } else if character == "\u{00A0}" {
        let first = max(0, place.location - 1)
        let beside = NSRange(location: first, length: min(words.length, NSMaxRange(place) + 1) - first)
        if !words.substring(with: beside).contains(wordJoiner) { copied += " " }
      } else {
        copied += character.filter { !unseenCharacters.contains($0) }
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

private final class PickedWordsView: UITextView {
  init() {
    super.init(frame: .zero, textContainer: nil)
    isEditable = false
    isScrollEnabled = false
    backgroundColor = .clear
    textColor = .clear
    alpha = 0.02
    textContainerInset = .zero
    accessibilityElementsHidden = true
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) {
    fatalError("init(coder:) is not used")
  }

  func hold(_ words: String, over box: CGRect) {
    frame = box
    if text != words { text = words }
    if !isFirstResponder { becomeFirstResponder() }
    selectedRange = NSRange(location: 0, length: (words as NSString).length)
  }
}

@MainActor
final class MessageSelectionView: UIView, UITextInput, @MainActor UIEditMenuInteractionDelegate,
  UITextSelectionDisplayInteractionDelegate,
  UIGestureRecognizerDelegate
{
  private struct Spot {
    let passage: Passage
    let offset: Int

    @MainActor var whole: Int { passage.start + min(offset, passage.length) }
  }

  private(set) static weak var standing: MessageSelectionView?

  private weak var scroll: UIScrollView?
  private var passages: [Passage] = []
  private var from: Spot?
  private var to: Spot?
  private var anchor: Spot?
  private var wordStart: Spot?
  private var wordEnd: Spot?
  private var display: UITextSelectionDisplayInteraction?
  private let pickedWords = PickedWordsView()
  private lazy var editMenu = UIEditMenuInteraction(delegate: self)
  private var menuStands = false
  private var raisesMenuAgain = false
  private let handlePress = UILongPressGestureRecognizer()
  private var outsideTap: UITapGestureRecognizer?
  private var loupe: UITextLoupeSession?
  private var reach = CGVector.zero
  private let startGrip = UIView()
  private let endGrip = UIView()
  private var watches: [NSKeyValueObservation] = []
  private var sideways: [ObjectIdentifier: NSKeyValueObservation] = [:]
  private var drawn: [CGRect] = []
  private var stale = false
  private var edgeLink: CADisplayLink?
  private var finger: CGPoint?
  private var fingerFrom: CGPoint?
  private var follow: ((CGPoint) -> Void)?

  private(set) var dragging = false

  private var picked: NSRange {
    guard let from, let to else { return NSRange(location: 0, length: 0) }
    let start = from.whole
    return NSRange(location: start, length: max(0, to.whole - start))
  }

  static func word(at point: CGPoint, in host: UIView) -> Bool {
    Passage.paragraphs(under: host).contains { view in
      guard let text = paragraphText(view), text.length > 0 else { return false }
      let local = view.convert(point, from: host)
      guard view.bounds.insetBy(dx: -4, dy: -2).contains(local) else { return false }
      let passage = Passage(row: "", place: 0, view: view, text: text, joint: "")
      return passage.holds(local) && passage.word(at: local) != nil
    }
  }

  init(over scroll: UIScrollView) {
    self.scroll = scroll
    super.init(frame: CGRect(origin: .zero, size: scroll.contentSize))
    backgroundColor = .clear
    isAccessibilityElement = false
    layer.zPosition = 1

    for (grip, id) in [(startGrip, "selection-start"), (endGrip, "selection-end")] {
      grip.isUserInteractionEnabled = false
      grip.isAccessibilityElement = true
      grip.accessibilityIdentifier = id
      grip.accessibilityLabel = id == "selection-start" ? "Selection start" : "Selection end"
      addSubview(grip)
    }

    addSubview(pickedWords)
    pickedWords.addInteraction(editMenu)
    handlePress.minimumPressDuration = 0
    handlePress.delegate = self
    handlePress.addTarget(self, action: #selector(draggedHandle(_:)))
    addGestureRecognizer(handlePress)
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) {
    fatalError("init(coder:) is not used")
  }

  @discardableResult
  static func begin(at point: CGPoint, in host: MessageWordsView) -> MessageSelectionView? {
    standing?.end()
    MessageBarView.dismissBar()
    guard let scroll = listScroll(above: host), let window = scroll.window,
      let content = listContent(of: scroll, above: host)
    else { return nil }
    let view = MessageSelectionView(over: scroll)
    content.addSubview(view)
    guard view.start(at: view.convert(point, from: host), window: window) else {
      view.removeFromSuperview()
      return nil
    }
    standing = view
    return view
  }

  private func start(at point: CGPoint, window: UIWindow) -> Bool {
    gather()
    guard let word = self.word(nearest: point) else { return false }

    let display = UITextSelectionDisplayInteraction(textInput: self, delegate: self)
    addInteraction(display)
    display.isActivated = true
    self.display = display

    let tap = UITapGestureRecognizer(target: self, action: #selector(tappedWindow(_:)))
    tap.cancelsTouchesInView = false
    tap.delegate = self
    window.addGestureRecognizer(tap)
    outsideTap = tap

    if let scroll {
      watches = [
        scroll.observe(\.contentOffset) { [weak self] _, _ in
          MainActor.assumeIsolated { self?.followRows() }
        },
        scroll.observe(\.contentSize) { [weak self] _, _ in
          MainActor.assumeIsolated { self?.changed() }
        },
      ]
    }

    wordStart = word.0
    wordEnd = word.1
    pick(word.0, word.1)
    UISelectionFeedbackGenerator().selectionChanged()
    return true
  }

  func end() {
    if MessageSelectionView.standing === self { MessageSelectionView.standing = nil }
    letGo()
    watches = []
    sideways = [:]
    loupe?.invalidate()
    loupe = nil
    editMenu.dismissMenu()
    if let outsideTap { outsideTap.view?.removeGestureRecognizer(outsideTap) }
    outsideTap = nil
    display?.isActivated = false
    removeFromSuperview()
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    guard window == nil, MessageSelectionView.standing === self else { return }
    DispatchQueue.main.async { self.end() }
  }

  func changed() {
    guard !stale else { return }
    stale = true
    DispatchQueue.main.async { [weak self] in
      guard let self, self.superview != nil else { return }
      self.reread()
    }
  }

  private func followRows() {
    guard let scroll else { return }
    if drawn != frames(of: MessageWordsView.standing(in: scroll)) { reread() } else { moveMenu() }
  }

  private func reread() {
    stale = false
    guard let scroll else { return }
    frame = CGRect(origin: .zero, size: scroll.contentSize)
    gather()
    redraw()
  }

  private func redraw() {
    display?.setNeedsSelectionUpdate()
    placeGrips()
    moveMenu()
  }

  private func moveMenu() {
    if menuStands { editMenu.updateVisibleMenuPosition(animated: false) }
  }

  private func watchSideways(_ passages: [Passage]) {
    var kept: [ObjectIdentifier: NSKeyValueObservation] = [:]
    for scroll in passages.compactMap(\.sideways) where kept[ObjectIdentifier(scroll)] == nil {
      kept[ObjectIdentifier(scroll)] =
        sideways[ObjectIdentifier(scroll)]
        ?? scroll.observe(\.contentOffset) { [weak self] _, _ in
          MainActor.assumeIsolated { self?.redraw() }
        }
    }
    sideways = kept
  }

  private func frames(of hosts: [MessageWordsView]) -> [CGRect] {
    hosts.map { $0.convert($0.bounds, to: self) }
  }

  private func gather() {
    guard let scroll else { return }
    let hosts = MessageWordsView.standing(in: scroll)
    drawn = frames(of: hosts)

    var mounted: [Passage] = []
    var places: [String: Int] = [:]
    var parts: [String: Int] = [:]
    for host in hosts {
      let part = parts[host.row, default: 0]
      parts[host.row] = part + 1
      var above: CGRect?
      var aboveIsCell = false
      var emptyCells = ""
      for view in Passage.paragraphs(under: host) {
        let box = convert(view.bounds, from: view)
        let isCell = paragraphId(view) == cellId
        let joint = emptyCells + Passage.joint(from: above, to: box, cells: isCell && aboveIsCell)
        guard let text = paragraphText(view), text.length > 0 else {
          if isCell { (above, aboveIsCell, emptyCells) = (box, true, joint) }
          continue
        }
        let place = places[host.row, default: 0]
        places[host.row] = place + 1
        (above, aboveIsCell, emptyCells) = (box, isCell, "")

        let read = passages.first { $0.row == host.row && $0.place == place }
        if let read, read.view === view, read.frame == wordsFrame(in: view),
          read.storage.string == text.string, read.markdown == host.markdown
        {
          read.nameChips(in: view)
          mounted.append(read)
        } else {
          let passage = Passage(
            row: host.row, place: place, part: part, markdown: host.markdown, view: view, text: text, joint: joint)
          if let inner = listScroll(above: view), inner !== scroll { passage.sideways = inner }
          mounted.append(passage)
          if let read { swap(read, for: passage) }
        }
      }
    }

    watchSideways(mounted)
    let known = Set(passages.map(ObjectIdentifier.init))
    if passages.isEmpty {
      passages = mounted
    } else if let first = mounted.first(where: { known.contains(ObjectIdentifier($0)) }) {
      var at = passages.firstIndex { $0 === first } ?? 0
      for passage in mounted {
        if let index = passages.firstIndex(where: { $0 === passage }) {
          at = index + 1
        } else {
          passages.insert(passage, at: at)
          at += 1
        }
      }
    }

    let shown = Set(mounted.map(ObjectIdentifier.init))
    var start = 0
    for passage in passages {
      if !shown.contains(ObjectIdentifier(passage)) { passage.view = nil }
      passage.start = start
      start = passage.end + 1
    }
  }

  private func swap(_ old: Passage, for new: Passage) {
    guard let index = passages.firstIndex(where: { $0 === old }) else { return }
    passages[index] = new
    let moved = { (spot: Spot?) -> Spot? in
      guard let spot, spot.passage === old else { return spot }
      return Spot(passage: new, offset: min(spot.offset, new.length))
    }
    from = moved(from)
    to = moved(to)
    anchor = moved(anchor)
    wordStart = moved(wordStart)
    wordEnd = moved(wordEnd)
  }

  private func word(nearest point: CGPoint) -> (Spot, Spot)? {
    guard let passage = self.passage(nearest: point), let view = passage.view,
      let word = passage.word(at: view.convert(point, from: self), chips: true)
    else { return nil }
    return (Spot(passage: passage, offset: word.location), Spot(passage: passage, offset: NSMaxRange(word)))
  }

  func slide(to finger: CGPoint) {
    track(finger) { [weak self] point in
      guard let self, let word = self.word(nearest: point), let wordStart = self.wordStart,
        let wordEnd = self.wordEnd
      else { return }
      self.pick(
        word.0.whole < wordStart.whole ? word.0 : wordStart,
        word.1.whole > wordEnd.whole ? word.1 : wordEnd)
    }
  }

  func settle() {
    letGo()
    raiseMenu()
  }

  private func raiseMenu() {
    let box = pickedBox()
    guard !box.isNull else { return }
    pickedWords.hold(copied(picked), over: box)
    let menu = UIEditMenuConfiguration(identifier: nil, sourcePoint: CGPoint(x: box.width / 2, y: 0))
    menu.preferredArrowDirection = .down
    editMenu.presentEditMenu(with: menu)
  }

  private func pick(_ from: Spot, _ to: Spot) {
    let before = picked
    guard to.whole > from.whole else { return }
    self.from = from
    self.to = to
    guard picked != before else { return }
    redraw()
  }

  private func track(_ finger: CGPoint, _ follow: @escaping (CGPoint) -> Void) {
    if fingerFrom == nil { fingerFrom = finger }
    self.finger = finger
    self.follow = follow
    follow(convert(finger, from: nil))
    guard edgeLink == nil else { return }
    let link = CADisplayLink(target: self, selector: #selector(scrollAtEdge(_:)))
    link.add(to: .main, forMode: .common)
    edgeLink = link
  }

  private func letGo() {
    edgeLink?.invalidate()
    edgeLink = nil
    finger = nil
    fingerFrom = nil
    follow = nil
  }

  @objc private func scrollAtEdge(_ link: CADisplayLink) {
    guard let scroll, let finger, let fingerFrom, let follow,
      hypot(finger.x - fingerFrom.x, finger.y - fingerFrom.y) > edgeSlack
    else { return }
    let seen = visibleBand(of: scroll)
    let at = scroll.convert(finger, from: nil).y
    let past = at < seen.lowerBound + edgeReach
      ? at - seen.lowerBound - edgeReach
      : max(0, at - seen.upperBound + edgeReach)
    guard past != 0 else { return }
    let share = max(-1, min(1, past / edgeReach))
    let step = share * edgeSpeed * CGFloat(link.targetTimestamp - link.timestamp)
    let least = -scroll.adjustedContentInset.top
    let most = max(least, scroll.contentSize.height - scroll.bounds.height + scroll.adjustedContentInset.bottom)
    let next = max(least, min(most, scroll.contentOffset.y + step))
    guard next != scroll.contentOffset.y else { return }
    scroll.contentOffset.y = next
    follow(convert(finger, from: nil))
  }

  private func placeGrips() {
    let side = gripReach
    let start = caret(at: picked.location)
    let end = caret(at: NSMaxRange(picked))
    startGrip.frame = CGRect(x: start.midX - side / 2, y: start.minY - side / 2, width: side, height: side)
    endGrip.frame = CGRect(x: end.midX - side / 2, y: end.maxY - side / 2, width: side, height: side)
  }

  private func handle(at point: CGPoint) -> UIView? {
    guard picked.length > 0 else { return nil }
    let ends = [(startGrip, from), (endGrip, to)].filter { $0.1?.passage.view != nil }.map { $0.0 }
    let near = ends.map { grip -> (UIView, CGFloat) in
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
      anchor = isStart ? to : from
      reach = CGVector(dx: moving.midX - point.x, dy: moving.midY - point.y)
      loupe = UITextLoupeSession.begin(
        at: CGPoint(x: moving.midX, y: moving.midY), fromSelectionWidgetView: nil, in: self)
    case .changed:
      guard dragging else { return }
      track(press.location(in: nil)) { [weak self] point in self?.drag(to: point) }
    case .ended, .failed, .cancelled:
      guard dragging else { return }
      dragging = false
      letGo()
      loupe?.invalidate()
      loupe = nil
      raiseMenu()
    default:
      break
    }
  }

  private func drag(to point: CGPoint) {
    let aimed = CGPoint(x: point.x + reach.dx, y: point.y + reach.dy)
    guard let anchor, let spot = self.spot(nearest: aimed) else { return }
    let before = picked
    if spot.whole < anchor.whole { pick(spot, anchor) } else { pick(anchor, spot) }
    if picked != before { UISelectionFeedbackGenerator().selectionChanged() }
    loupe?.move(to: aimed, withCaretRect: caret(at: spot.whole), trackingCaret: true)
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

  func gestureRecognizer(_ gestureRecognizer: UIGestureRecognizer, shouldReceive touch: UITouch) -> Bool {
    guard gestureRecognizer === outsideTap, let window, let touched = touch.view else { return true }
    guard let layer = window.subviews.first(where: { self.isDescendant(of: $0) }) else { return true }
    return touched === window || touched.isDescendant(of: layer)
  }

  func editMenuInteraction(
    _ interaction: UIEditMenuInteraction,
    menuFor configuration: UIEditMenuConfiguration,
    suggestedActions: [UIMenuElement]
  ) -> UIMenu? {
    let copy = UIAction(title: "Copy") { [weak self] _ in
      guard let self else { return }
      self.gather()
      UIPasteboard.general.string = self.copied(self.picked)
    }
    let copyMarkdown = UIAction(title: "Copy as Markdown") { [weak self] _ in self?.copyMarkdown() }
    var own: [UIMenuElement] = [copy, copyMarkdown]
    if let whole = wholeMessages(),
      NSRange(location: whole.0.whole, length: whole.1.whole - whole.0.whole) != picked
    {
      own.append(
        UIAction(title: "Select All") { [weak self] _ in
          guard let self, let whole = self.wholeMessages() else { return }
          self.pick(whole.0, whole.1)
          self.raiseMenuAgain()
        })
    }
    return UIMenu(children: own + systemActions(suggestedActions))
  }

  private func systemActions(_ suggested: [UIMenuElement]) -> [UIMenuElement] {
    let own = [#selector(copy(_:)), #selector(selectAll(_:)), #selector(select(_:))]
    return suggested.compactMap { element in
      if let command = element as? UICommand { return own.contains(command.action) ? nil : command }
      guard let menu = element as? UIMenu else { return element }
      let children = systemActions(menu.children)
      return children.isEmpty && !menu.children.isEmpty ? nil : menu.replacingChildren(children)
    }
  }

  func editMenuInteraction(
    _ interaction: UIEditMenuInteraction,
    targetRectFor configuration: UIEditMenuConfiguration
  ) -> CGRect {
    let box = pickedBox()
    return box.isNull ? pickedWords.bounds : pickedWords.convert(box.insetBy(dx: 0, dy: -8), from: self)
  }

  func editMenuInteraction(
    _ interaction: UIEditMenuInteraction,
    willPresentMenuFor configuration: UIEditMenuConfiguration,
    animator: any UIEditMenuInteractionAnimating
  ) {
    menuStands = true
  }

  func editMenuInteraction(
    _ interaction: UIEditMenuInteraction,
    willDismissMenuFor configuration: UIEditMenuConfiguration,
    animator: any UIEditMenuInteractionAnimating
  ) {
    animator.addCompletion { [weak self] in
      guard let self else { return }
      self.menuStands = false
      if self.raisesMenuAgain { self.raiseMenuAgain() }
    }
  }

  private func raiseMenuAgain() {
    raisesMenuAgain = menuStands
    if !menuStands, superview != nil { raiseMenu() }
  }

  private func copyMarkdown() {
    gather()
    guard let scroll, let host = MessageWordsView.standing(in: scroll).first else { return }
    var messages: [[Passage]] = []
    for passage in passages {
      if let last = messages.last?.last, last.row == passage.row, last.part == passage.part {
        messages[messages.count - 1].append(passage)
      } else {
        messages.append([passage])
      }
    }
    let parts = messages.compactMap { message -> [String: Any]? in
      guard let first = message.first, let last = message.last else { return nil }
      let part = NSIntersectionRange(
        picked, NSRange(location: first.start, length: last.end - first.start))
      guard part.length > 0 else { return nil }
      return [
        "markdown": first.markdown,
        "shown": shown(message, to: last.end),
        "from": (shown(message, to: part.location) as NSString).length,
        "to": (shown(message, to: NSMaxRange(part)) as NSString).length,
      ]
    }
    host.onCopyMarkdown(["parts": parts])
  }

  private func shown(_ message: [Passage], to offset: Int) -> String {
    message.filter { $0.start < offset }
      .map {
        $0.copied(
          NSRange(location: 0, length: min($0.length, offset - $0.start)), chipMark: attachmentCharacter)
      }
      .joined(separator: "\n")
  }

  private func wholeRange() -> NSRange {
    NSRange(location: 0, length: passages.last?.end ?? 0)
  }

  private func wholeMessages() -> (Spot, Spot)? {
    guard let from, let to, let first = passages.first(where: { $0.row == from.passage.row }),
      let last = passages.last(where: { $0.row == to.passage.row })
    else { return nil }
    return (Spot(passage: first, offset: 0), Spot(passage: last, offset: last.length))
  }

  private func passage(nearest point: CGPoint) -> Passage? {
    var nearest: Passage?
    var least = CGFloat.infinity
    for passage in passages {
      guard let view = passage.view else { continue }
      let box = convert(view.bounds, from: view)
      let across = max(box.minX - point.x, 0, point.x - box.maxX)
      let down = max(box.minY - point.y, 0, point.y - box.maxY)
      let away = down * 1000 + across
      if away < least {
        least = away
        nearest = passage
      }
    }
    return nearest
  }

  private func passage(holding offset: Int) -> Passage? {
    passages.last { $0.start <= offset } ?? passages.first
  }

  private func spot(nearest point: CGPoint) -> Spot? {
    guard let passage = self.passage(nearest: point), let view = passage.view else { return nil }
    return Spot(passage: passage, offset: passage.offset(at: view.convert(point, from: self)))
  }

  private func offset(nearest point: CGPoint) -> Int? {
    spot(nearest: point)?.whole
  }

  private func caret(at offset: Int) -> CGRect {
    guard let passage = self.passage(holding: offset) else { return .zero }
    if let view = passage.view {
      return convert(passage.caret(at: min(offset - passage.start, passage.length)), from: view)
    }
    let mounted = passages.first { $0.view != nil }
    let above = passage.start < (mounted?.start ?? 0)
    return CGRect(x: 0, y: above ? -10_000 : bounds.maxY + 10_000, width: 2, height: 20)
  }

  private func boxes(for range: NSRange) -> [CGRect] {
    passages.flatMap { passage -> [CGRect] in
      guard let view = passage.view else { return [] }
      let part = NSIntersectionRange(range, NSRange(location: passage.start, length: passage.length))
      guard part.length > 0 else { return [] }
      let edges = passage.sideways.map { convert($0.bounds, from: $0) }
      return passage.rects(for: NSRange(location: part.location - passage.start, length: part.length))
        .map { convert($0, from: view) }
        .compactMap { box in
          guard let edges else { return box }
          let seen = box.intersection(edges)
          return seen.isNull || seen.isEmpty ? nil : seen
        }
    }
  }

  private func pickedBox() -> CGRect {
    let whole = boxes(for: picked).reduce(CGRect.null) { $0.union($1) }
    guard let scroll, !whole.isNull else { return whole }
    let band = visibleBand(of: scroll)
    let seen = whole.intersection(
      CGRect(x: 0, y: band.lowerBound, width: bounds.width, height: band.upperBound - band.lowerBound))
    return seen.isNull || seen.isEmpty ? whole : seen
  }

  private func copied(_ range: NSRange) -> String {
    var copied = ""
    var above: Passage?
    for passage in passages {
      let part = NSIntersectionRange(range, NSRange(location: passage.start, length: passage.length))
      guard part.length > 0 else { continue }
      if let above { copied += above.row == passage.row ? passage.joint : "\n\n" }
      copied += passage.copied(NSRange(location: part.location - passage.start, length: part.length))
      above = passage
    }
    return copied
  }

  var inputDelegate: (any UITextInputDelegate)?
  lazy var tokenizer: any UITextInputTokenizer = UITextInputStringTokenizer(textInput: self)
  var markedTextStyle: [NSAttributedString.Key: Any]?
  var markedTextRange: UITextRange? { nil }
  var hasText: Bool { !passages.isEmpty }

  var selectedTextRange: UITextRange? {
    get { picked.length > 0 ? TextSpan(picked) : nil }
    set {
      guard let span = newValue as? TextSpan, let first = self.passage(holding: span.range.location),
        let last = self.passage(holding: NSMaxRange(span.range))
      else { return }
      pick(
        Spot(passage: first, offset: span.range.location - first.start),
        Spot(passage: last, offset: NSMaxRange(span.range) - last.start))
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
    let starts = self.passage(holding: span.range.location)?.view != nil
    let ends = self.passage(holding: NSMaxRange(span.range))?.view != nil
    return boxes.enumerated().map { index, box in
      SpanRect(box, first: starts && index == 0, last: ends && index == boxes.count - 1)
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
