import ExpoModulesCore
import os
import UIKit

public final class DiffViewModule: Module {
  public func definition() -> ModuleDefinition {
    Name("DiffView")

    AsyncFunction("colorRuns") { (code: String, language: String) -> [[Int]] in
      guard let language = DiffLanguage(rawValue: language) else { return [] }

      return DiffView.highlighter.runs(for: code, in: language).map { run in
        [run.start, run.length, Int(run.style.rawValue)]
      }
    }.runOnQueue(DiffView.coloring)

    View(DiffView.self) {
      Events("onThreadPress", "onLineComment")

      Prop("rows") { (view: DiffView, rows: RowsRecord) in
        view.take(DiffRows(rows))
      }

      Prop("look") { (view: DiffView, look: LookRecord) in
        view.look = DiffLook(look)
      }

      Prop("path") { (view: DiffView, path: String) in
        view.language = DiffLanguage(path: path)
        view.path = path
      }

      Prop("words") { (view: DiffView, words: WordsRecord) in
        view.words = words
      }
    }
  }
}

struct RowsRecord: Record {
  @Field var kinds: String = ""
  @Field var oldLines: [Int] = []
  @Field var newLines: [Int] = []
  @Field var text: String = ""
}

struct LookRecord: Record {
  @Field var fontSize: Double = 13
  @Field var wrap: Bool = true
  @Field var split: Bool = false
  @Field var splitWidth: Double = 640
  @Field var text: UIColor? = nil
  @Field var muted: UIColor? = nil
  @Field var ground: UIColor? = nil
  @Field var added: UIColor? = nil
  @Field var removed: UIColor? = nil
  @Field var hunk: UIColor? = nil
  @Field var syntax: [UIColor] = []
  @Field var card: UIColor? = nil
  @Field var cardEdge: UIColor? = nil
}

struct WordsRecord: Record {
  @Field var comment: String = ""
  @Field var copy: String = ""
  @Field var added: String = ""
  @Field var removed: String = ""
}

enum RowKind: UInt8 {
  case hunk = 104
  case context = 99
  case added = 97
  case removed = 114
  case note = 110
  case thread = 116
}

let threadParts: Character = "\u{1F}"

struct DiffRows {
  static let tabColumns = 4

  let kinds: [RowKind]
  let oldLines: [Int]
  let newLines: [Int]
  let source: [Substring]
  let lines: [Substring]
  let columns: [Int]
  let widest: Int
  let digits: Int

  static let empty = DiffRows(RowsRecord())

  init(_ record: RowsRecord) {
    let lines = record.text.split(separator: "\n", omittingEmptySubsequences: false)
    let kinds = record.kinds.utf8.map { RowKind(rawValue: $0) ?? .context }
    let count = min(kinds.count, lines.count, record.oldLines.count, record.newLines.count)
    let source = Array(lines.prefix(count))
    let drawn = source.map(DiffRows.expandingTabs)
    let columns = drawn.map { $0.count }
    let highest = max(record.oldLines.prefix(count).max() ?? 0, record.newLines.prefix(count).max() ?? 0)

    self.kinds = Array(kinds.prefix(count))
    self.oldLines = Array(record.oldLines.prefix(count))
    self.newLines = Array(record.newLines.prefix(count))
    self.source = source
    self.lines = drawn
    self.columns = columns
    self.widest = columns.max() ?? 0
    self.digits = max(String(highest).count, 1)
  }

  var count: Int { kinds.count }

  static func expandingTabs(_ line: Substring) -> Substring {
    guard line.contains("\t") else { return line }

    var drawn = ""
    var column = 0

    for character in line {
      if character == "\t" {
        let spaces = tabColumns - column % tabColumns
        drawn += String(repeating: " ", count: spaces)
        column += spaces
      } else {
        drawn.append(character)
        column += 1
      }
    }

    return Substring(drawn)
  }
}

struct DiffLook {
  let font: UIFont
  let wrap: Bool
  let split: Bool
  let splitWidth: CGFloat
  let text: UIColor
  let muted: UIColor
  let ground: UIColor
  let added: UIColor
  let removed: UIColor
  let hunk: UIColor
  let syntax: [UIColor]
  let card: UIColor
  let cardEdge: UIColor

  static let standard = DiffLook(LookRecord())

  init(_ record: LookRecord) {
    font = UIFont.monospacedSystemFont(ofSize: CGFloat(record.fontSize), weight: .regular)
    wrap = record.wrap
    split = record.split
    splitWidth = CGFloat(record.splitWidth)
    text = record.text ?? .label
    muted = record.muted ?? .secondaryLabel
    ground = record.ground ?? .systemBackground
    added = record.added ?? .systemGreen
    removed = record.removed ?? .systemRed
    hunk = record.hunk ?? .systemBlue
    syntax = record.syntax
    card = record.card ?? .secondarySystemBackground
    cardEdge = record.cardEdge ?? .separator
  }

  func colored(_ words: String, runs: [ColorRun]) -> NSAttributedString {
    let text = NSMutableAttributedString(string: words, attributes: [.font: font, .foregroundColor: self.text])
    let length = (words as NSString).length

    for run in runs where Int(run.style.rawValue) < syntax.count && run.start + run.length <= length {
      text.addAttribute(
        .foregroundColor,
        value: syntax[Int(run.style.rawValue)],
        range: NSRange(location: run.start, length: run.length)
      )
    }

    return text
  }

  func ground(of kind: RowKind) -> UIColor {
    switch kind {
    case .added: return added.withAlphaComponent(0.14)
    case .removed: return removed.withAlphaComponent(0.14)
    case .hunk: return hunk.withAlphaComponent(0.10)
    case .context, .note, .thread: return ground
    }
  }

  func gutter(of kind: RowKind) -> UIColor {
    switch kind {
    case .added: return added.withAlphaComponent(0.24)
    case .removed: return removed.withAlphaComponent(0.24)
    case .hunk: return hunk.withAlphaComponent(0.10)
    case .context, .note, .thread: return ground
    }
  }
}

struct DiffGeometry {
  static let inset: CGFloat = 8
  static let gutterGap: CGFloat = 6
  static let cardPadding: CGFloat = 6
  static let cardGap: CGFloat = 4
  let advance: CGFloat
  let lineHeight: CGFloat
  let gutterWidth: CGFloat
  let halfGutterWidth: CGFloat
  let contentWidth: CGFloat
  let tops: [CGFloat]

  static let none = DiffGeometry(
    advance: 0,
    lineHeight: 0,
    gutterWidth: 0,
    halfGutterWidth: 0,
    contentWidth: 0,
    tops: [0]
  )

  init(
    advance: CGFloat,
    lineHeight: CGFloat,
    gutterWidth: CGFloat,
    halfGutterWidth: CGFloat,
    contentWidth: CGFloat,
    tops: [CGFloat]
  ) {
    self.advance = advance
    self.lineHeight = lineHeight
    self.gutterWidth = gutterWidth
    self.halfGutterWidth = halfGutterWidth
    self.contentWidth = contentWidth
    self.tops = tops
  }

  init(rows: DiffRows, display: [DisplayRow], look: DiffLook, width: CGFloat) {
    let advance = ceil(("0" as NSString).size(withAttributes: [.font: look.font]).width)
    let lineHeight = ceil(look.font.lineHeight) + 2
    let gutterWidth = CGFloat(rows.digits * 2 + 2) * advance + DiffGeometry.gutterGap * 3
    let halfGutterWidth = CGFloat(rows.digits) * advance + DiffGeometry.gutterGap * 2
    let perLine = max(Int(max(width - gutterWidth - DiffGeometry.inset * 2, advance) / advance), 1)
    let perHalf = max(Int(max(width / 2 - halfGutterWidth - DiffGeometry.inset * 2, advance) / advance), 1)
    let lines = { (row: Int, per: Int) -> Int in
      look.wrap && rows.kinds[row] != .hunk ? max((rows.columns[row] + per - 1) / per, 1) : 1
    }
    var tops = [CGFloat]()
    tops.reserveCapacity(display.count + 1)
    var top: CGFloat = 0
    var split = false

    for shown in display {
      tops.append(top)

      switch shown {
      case .single(let row) where rows.kinds[row] == .thread:
        top += lineHeight * 2 + DiffGeometry.cardPadding * 2 + DiffGeometry.cardGap * 2
      case .single(let row):
        top += CGFloat(lines(row, perLine)) * lineHeight
      case .pair(let old, let new):
        split = true
        let tallest = max(old.map { lines($0, perHalf) } ?? 1, new.map { lines($0, perHalf) } ?? 1)
        top += CGFloat(tallest) * lineHeight
      }
    }

    tops.append(top)
    let unwrapped =
      split
      ? (halfGutterWidth + CGFloat(rows.widest) * advance + DiffGeometry.inset * 2) * 2
      : gutterWidth + CGFloat(rows.widest) * advance + DiffGeometry.inset * 2
    self.init(
      advance: advance,
      lineHeight: lineHeight,
      gutterWidth: gutterWidth,
      halfGutterWidth: halfGutterWidth,
      contentWidth: look.wrap ? width : max(width, unwrapped),
      tops: tops
    )
  }

  func firstRow(below y: CGFloat) -> Int {
    var low = 0
    var high = tops.count - 1

    while low < high {
      let middle = (low + high) / 2
      if tops[middle + 1] <= y { low = middle + 1 } else { high = middle }
    }

    return low
  }
}

final class DiffLayout: UICollectionViewLayout {
  var geometry = DiffGeometry.none

  override var collectionViewContentSize: CGSize {
    CGSize(width: geometry.contentWidth, height: geometry.tops.last ?? 0)
  }

  override func layoutAttributesForElements(in rect: CGRect) -> [UICollectionViewLayoutAttributes]? {
    let rows = geometry.tops.count - 1
    guard rows > 0 else { return [] }
    var shown = [UICollectionViewLayoutAttributes]()
    var row = geometry.firstRow(below: rect.minY)

    while row < rows, geometry.tops[row] < rect.maxY {
      if let attributes = layoutAttributesForItem(at: IndexPath(item: row, section: 0)) { shown.append(attributes) }
      row += 1
    }

    return shown
  }

  override func layoutAttributesForItem(at indexPath: IndexPath) -> UICollectionViewLayoutAttributes? {
    let row = indexPath.item
    guard row < geometry.tops.count - 1 else { return nil }
    let attributes = UICollectionViewLayoutAttributes(forCellWith: indexPath)
    attributes.frame = CGRect(
      x: 0,
      y: geometry.tops[row],
      width: geometry.contentWidth,
      height: geometry.tops[row + 1] - geometry.tops[row]
    )

    return attributes
  }

  override func shouldInvalidateLayout(forBoundsChange newBounds: CGRect) -> Bool {
    newBounds.width != collectionView?.bounds.width
  }
}

final class DiffLineCell: UICollectionViewCell {
  static let reuse = "DiffLine"

  fileprivate var runsRevision = -1
  private let gutter = UILabel()
  private let words = UILabel()
  private let leftGround = UIView()
  private let rightGround = UIView()
  private let rightGutter = UILabel()
  private let rightWords = UILabel()
  private var isPair = false
  private var halfGutterWidth: CGFloat = 0
  private let card = UIView()
  private let title = UILabel()
  private let detail = UILabel()
  private var gutterWidth: CGFloat = 0
  private var isThread = false

  override init(frame: CGRect) {
    super.init(frame: frame)
    gutter.textAlignment = .right
    gutter.numberOfLines = 1
    words.numberOfLines = 0
    words.lineBreakMode = .byCharWrapping
    contentView.clipsToBounds = true
    card.layer.cornerRadius = 8
    card.layer.borderWidth = 1 / UIScreen.main.scale
    title.numberOfLines = 1
    detail.numberOfLines = 1
    rightGutter.textAlignment = .right
    rightGutter.numberOfLines = 1
    rightWords.numberOfLines = 0
    contentView.addSubview(leftGround)
    contentView.addSubview(rightGround)
    contentView.addSubview(gutter)
    contentView.addSubview(words)
    contentView.addSubview(rightGutter)
    contentView.addSubview(rightWords)
    contentView.addSubview(card)
    card.addSubview(title)
    card.addSubview(detail)
  }

  required init?(coder: NSCoder) { nil }

  func show(
    display: DisplayRow,
    rows: DiffRows,
    look: DiffLook,
    geometry: DiffGeometry,
    runs: [[ColorRun]],
    wording: WordsRecord
  ) {
    switch display {
    case .single(let row):
      show(row: row, rows: rows, look: look, geometry: geometry, runs: row < runs.count ? runs[row] : [], wording: wording)
    case .pair(let old, let new):
      showPair(old: old, new: new, rows: rows, look: look, geometry: geometry, runs: runs, wording: wording)
    }
  }

  private static func heard(_ row: Int, rows: DiffRows, wording: WordsRecord) -> String {
    let line = rows.lines[row]

    switch rows.kinds[row] {
    case .added: return "\(wording.added), \(rows.newLines[row]) \(line)"
    case .removed: return "\(wording.removed), \(rows.oldLines[row]) \(line)"
    case .context: return "\(rows.oldLines[row]) \(rows.newLines[row]) \(line)"
    case .hunk, .note, .thread: return String(line)
    }
  }

  private func showPair(
    old: Int?,
    new: Int?,
    rows: DiffRows,
    look: DiffLook,
    geometry: DiffGeometry,
    runs: [[ColorRun]],
    wording: WordsRecord
  ) {
    isPair = true
    isThread = false
    halfGutterWidth = geometry.halfGutterWidth
    card.isHidden = true
    for view in [gutter, words, rightGutter, rightWords, leftGround, rightGround] as [UIView] { view.isHidden = false }
    contentView.backgroundColor = look.ground

    let half = { (row: Int?, numbers: [Int], ground: UIView, number: UILabel, text: UILabel) in
      guard let row else {
        ground.backgroundColor = look.muted.withAlphaComponent(0.06)
        number.text = nil
        number.backgroundColor = .clear
        text.text = nil
        return
      }

      let kind = rows.kinds[row]
      let line = String(rows.lines[row])
      ground.backgroundColor = look.ground(of: kind)
      number.font = look.font
      number.textColor = look.muted
      number.backgroundColor = look.gutter(of: kind)
      number.text = numbers[row] == 0 ? nil : String(numbers[row])
      text.font = look.font
      text.textColor = kind == .note ? look.muted : look.text
      text.numberOfLines = 0
      text.lineBreakMode = look.wrap ? .byCharWrapping : .byClipping
      let colored = row < runs.count ? runs[row] : []

      if colored.isEmpty { text.text = line } else { text.attributedText = look.colored(line, runs: colored) }
    }

    half(old, rows.oldLines, leftGround, gutter, words)
    half(new, rows.newLines, rightGround, rightGutter, rightWords)

    let sides = old == new ? [old] : [old, new]
    isAccessibilityElement = true
    accessibilityTraits = .staticText
    accessibilityLabel = sides.compactMap { $0 }.map { DiffLineCell.heard($0, rows: rows, wording: wording) }.joined(separator: ", ")
    setNeedsLayout()
  }

  func show(row: Int, rows: DiffRows, look: DiffLook, geometry: DiffGeometry, runs: [ColorRun], wording: WordsRecord) {
    let kind = rows.kinds[row]
    isPair = false
    isThread = kind == .thread
    gutterWidth = geometry.gutterWidth
    gutter.isHidden = isThread
    words.isHidden = isThread
    card.isHidden = !isThread
    for view in [rightGutter, rightWords, leftGround, rightGround] as [UIView] { view.isHidden = true }
    gutter.backgroundColor = .clear

    if isThread {
      showThread(String(rows.lines[row]), look: look)
      return
    }

    accessibilityTraits = .staticText
    let old = rows.oldLines[row]
    let new = rows.newLines[row]
    let pad = { (line: Int) -> String in
      let digits = line == 0 ? "" : String(line)
      return String(repeating: " ", count: max(rows.digits - digits.count, 0)) + digits
    }
    let numbers = kind == .hunk ? "" : "\(pad(old))  \(pad(new))"

    contentView.backgroundColor = look.ground(of: kind)
    gutter.backgroundColor = look.gutter(of: kind)
    gutter.font = look.font
    gutter.textColor = look.muted
    gutter.text = numbers
    let line = String(rows.lines[row])
    words.font = look.font
    words.textColor = kind == .hunk ? look.muted : look.text
    words.numberOfLines = kind == .hunk ? 1 : 0
    words.lineBreakMode = look.wrap && kind != .hunk ? .byCharWrapping : .byClipping

    if runs.isEmpty || kind == .hunk { words.text = line } else { words.attributedText = look.colored(line, runs: runs) }
    gutterWidth = geometry.gutterWidth
    isAccessibilityElement = true
    accessibilityLabel = DiffLineCell.heard(row, rows: rows, wording: wording)
    setNeedsLayout()
  }

  private func showThread(_ line: String, look: DiffLook) {
    let parts = line.split(separator: threadParts, maxSplits: 1, omittingEmptySubsequences: false)
    let font = UIFont.preferredFont(forTextStyle: .footnote)

    contentView.backgroundColor = look.ground
    card.backgroundColor = look.card
    card.layer.borderColor = look.cardEdge.cgColor
    title.font = UIFont(descriptor: font.fontDescriptor.withSymbolicTraits(.traitBold) ?? font.fontDescriptor, size: font.pointSize)
    title.textColor = look.text
    title.text = parts.first.map { String($0) }
    detail.font = font
    detail.textColor = look.muted
    detail.text = parts.count > 1 ? String(parts[1]) : nil
    isAccessibilityElement = true
    accessibilityLabel = [title.text, detail.text].compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: ", ")
    accessibilityTraits = .button
    setNeedsLayout()
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    let bounds = contentView.bounds

    if isPair {
      let half = bounds.width / 2
      let textHeight = bounds.height - 2
      let numberHeight = min(textHeight, (gutter.font?.lineHeight ?? 0) + 2)

      for (side, ground, number, text) in [(0, leftGround, gutter, words), (1, rightGround, rightGutter, rightWords)] {
        let x = half * CGFloat(side)
        ground.frame = CGRect(x: x, y: 0, width: half, height: bounds.height)
        number.frame = CGRect(x: x, y: 1, width: halfGutterWidth - DiffGeometry.gutterGap, height: numberHeight)
        let width = max(half - halfGutterWidth - DiffGeometry.inset * 2, 0)
        let wrapped = ceil(text.sizeThatFits(CGSize(width: width, height: .greatestFiniteMagnitude)).height)
        text.frame = CGRect(x: x + halfGutterWidth + DiffGeometry.inset, y: 1, width: width, height: min(wrapped, textHeight))
      }

      return
    }

    if isThread {
      let x = gutterWidth + DiffGeometry.inset
      card.frame = CGRect(
        x: x,
        y: DiffGeometry.cardGap,
        width: max(bounds.width - x - DiffGeometry.inset, 0),
        height: bounds.height - DiffGeometry.cardGap * 2
      )
      let inner = card.bounds.insetBy(dx: DiffGeometry.cardPadding + 2, dy: DiffGeometry.cardPadding)
      let half = inner.height / 2
      title.frame = CGRect(x: inner.minX, y: inner.minY, width: inner.width, height: half)
      detail.frame = CGRect(x: inner.minX, y: inner.minY + half, width: inner.width, height: half)
      return
    }

    gutter.frame = CGRect(x: 0, y: 1, width: gutterWidth - DiffGeometry.gutterGap, height: bounds.height - 2)
    gutter.frame.size.height = min(gutter.frame.height, gutter.font.lineHeight + 2)
    words.frame = CGRect(
      x: gutterWidth + DiffGeometry.inset,
      y: 1,
      width: bounds.width - gutterWidth - DiffGeometry.inset * 2,
      height: bounds.height - 2
    )
  }
}

final class DiffView: ExpoView, UICollectionViewDataSource, UICollectionViewDelegate {
  let onThreadPress = EventDispatcher()
  let onLineComment = EventDispatcher()
  var words = WordsRecord()
  private static let signposter = OSSignposter(subsystem: "dev.vespin.ios", category: "DiffView")

  private let layout = DiffLayout()
  private lazy var list = UICollectionView(frame: .zero, collectionViewLayout: layout)
  fileprivate static let highlighter = DiffHighlighter(queryText: DiffView.queryText)
  fileprivate static let coloring = DispatchQueue(label: "dev.vespin.ios.diff-coloring", qos: .userInitiated)

  private static func queryText(_ name: String) -> String? {
    let bundle = Bundle(for: DiffView.self)
      .url(forResource: "VespinDiffViewQueries", withExtension: "bundle")
      .flatMap(Bundle.init(url:))

    return bundle?.url(forResource: name, withExtension: "scm")
      .flatMap { try? String(contentsOf: $0, encoding: .utf8) }
  }

  private var rows = DiffRows.empty
  private var display: [DisplayRow] = []
  private var runs: [[ColorRun]] = []
  private var runsRevision = 0
  private var handed = 0
  private var laidWidth: CGFloat = -1
  private var pending: (at: CFTimeInterval, interval: OSSignpostIntervalState)?

  var look = DiffLook.standard {
    didSet { relayout() }
  }

  var language: DiffLanguage? {
    didSet {
      if language != oldValue { color() }
    }
  }

  var path = "" {
    didSet {
      if path != oldValue {
        opensAtTop = true
        relayout()
      }
    }
  }

  private var opensAtTop = false

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    list.dataSource = self
    list.delegate = self
    list.register(DiffLineCell.self, forCellWithReuseIdentifier: DiffLineCell.reuse)
    list.isDirectionalLockEnabled = true
    list.alwaysBounceVertical = true
    list.contentInsetAdjustmentBehavior = .automatic
    list.topEdgeEffect.style = .soft
    addSubview(list)
  }

  func take(_ next: DiffRows) {
    let interval = DiffView.signposter.beginInterval("FirstFrame", "\(next.count) rows")
    pending = (CACurrentMediaTime(), interval)
    rows = next
    laidWidth = -1
    lay()
    setNeedsLayout()
    color()
  }

  private func color() {
    handed += 1
    runs = []
    runsRevision += 1
    let turn = handed

    guard let language, rows.count > 0 else { return }
    let lines = (0..<rows.count).map { row in
      DiffLine(text: String(rows.lines[row]), side: DiffView.side(of: rows.kinds[row]))
    }

    DiffView.coloring.async { [weak self] in
      let started = CACurrentMediaTime()
      let colored = DiffView.highlighter.runs(for: lines, in: language)
      let took = (CACurrentMediaTime() - started) * 1000

      DispatchQueue.main.async {
        guard let self, self.handed == turn else { return }
        self.runs = colored
        self.runsRevision += 1
        NSLog("DiffView colored: %.1f ms, %ld rows, %@", took, colored.count, language.rawValue as NSString)
        guard self.laidWidth == self.bounds.width else { return }
        for indexPath in self.list.indexPathsForVisibleItems {
          guard let cell = self.list.cellForItem(at: indexPath) as? DiffLineCell else { continue }
          self.show(cell, at: indexPath)
        }
      }
    }
  }

  private static func side(of kind: RowKind) -> DiffLine.Side {
    switch kind {
    case .removed: return .old
    case .added: return .new
    case .context: return .both
    case .hunk, .note, .thread: return .neither
    }
  }

  private func lay() {
    guard bounds.width != laidWidth, bounds.width > 0 else { return }
    laidWidth = bounds.width
    let split = look.split && bounds.width >= look.splitWidth
    display = displayRows(
      sides: rows.kinds.map(DiffView.side(of:)),
      notes: Set(rows.kinds.indices.filter { rows.kinds[$0] == .note }),
      split: split
    )
    layout.geometry = DiffGeometry(rows: rows, display: display, look: look, width: bounds.width)
    layout.invalidateLayout()
    list.reloadData()

    guard opensAtTop else { return }
    opensAtTop = false
    list.setContentOffset(
      CGPoint(x: -list.adjustedContentInset.left, y: -list.adjustedContentInset.top),
      animated: false
    )
  }

  func collectionView(_ collectionView: UICollectionView, shouldSelectItemAt indexPath: IndexPath) -> Bool {
    threadRow(at: indexPath) != nil
  }

  private func threadRow(at indexPath: IndexPath) -> Int? {
    guard indexPath.item < display.count, case .single(let row) = display[indexPath.item] else { return nil }

    return rows.kinds[row] == .thread ? row : nil
  }

  enum LineSide: String {
    case left, right
  }

  private func pressedLine(at indexPath: IndexPath, point: CGPoint) -> (row: Int, side: LineSide)? {
    guard indexPath.item < display.count else { return nil }

    switch display[indexPath.item] {
    case .single(let row):
      return (row, row < rows.count && rows.kinds[row] == .removed ? .left : .right)
    case .pair(let old, let new):
      let onLeft = list.layoutAttributesForItem(at: indexPath).map { point.x - $0.frame.minX < $0.frame.width / 2 } ?? (new == nil)

      return onLeft ? old.map { (row: $0, side: LineSide.left) } : new.map { (row: $0, side: LineSide.right) }
    }
  }

  func collectionView(
    _ collectionView: UICollectionView,
    contextMenuConfigurationForItemsAt indexPaths: [IndexPath],
    point: CGPoint
  ) -> UIContextMenuConfiguration? {
    guard let indexPath = indexPaths.first, let pressed = pressedLine(at: indexPath, point: point), pressed.row < rows.count else {
      return nil
    }
    let (row, side) = pressed
    let kind = rows.kinds[row]

    guard kind == .added || kind == .removed || kind == .context else { return nil }
    let line = side == .left ? rows.oldLines[row] : rows.newLines[row]
    let text = String(rows.source[row])
    let comment = words.comment
    let copy = words.copy

    return UIContextMenuConfiguration(identifier: nil, previewProvider: nil) { [weak self] _ in
      UIMenu(children: [
        UIAction(title: "\(comment) \(line)", image: UIImage(named: "MessageSquare")) { _ in
          self?.onLineComment(["row": row, "side": side.rawValue])
        },
        UIAction(title: copy, image: UIImage(named: "Copy")) { _ in
          UIPasteboard.general.string = text
        },
      ])
    }
  }

  func collectionView(_ collectionView: UICollectionView, didSelectItemAt indexPath: IndexPath) {
    collectionView.deselectItem(at: indexPath, animated: true)

    if let row = threadRow(at: indexPath) { onThreadPress(["row": row]) }
  }

  private func relayout() {
    laidWidth = -1
    setNeedsLayout()
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    list.frame = bounds
    list.backgroundColor = look.ground
    lay()

    guard let held = pending, bounds.width > 0 else { return }
    pending = nil
    DispatchQueue.main.async { [rows] in
      DiffView.signposter.endInterval("FirstFrame", held.interval)
      NSLog("DiffView first frame: %.1f ms, %ld rows", (CACurrentMediaTime() - held.at) * 1000, rows.count)
    }
  }

  func collectionView(_ collectionView: UICollectionView, numberOfItemsInSection section: Int) -> Int {
    layout.geometry.tops.count - 1
  }

  func collectionView(_ collectionView: UICollectionView, cellForItemAt indexPath: IndexPath) -> UICollectionViewCell {
    let cell = collectionView.dequeueReusableCell(withReuseIdentifier: DiffLineCell.reuse, for: indexPath)
    if let line = cell as? DiffLineCell { show(line, at: indexPath) }

    return cell
  }

  func collectionView(_ collectionView: UICollectionView, willDisplay cell: UICollectionViewCell, forItemAt indexPath: IndexPath) {
    guard let line = cell as? DiffLineCell, line.runsRevision != runsRevision else { return }
    show(line, at: indexPath)
  }

  private func show(_ cell: DiffLineCell, at indexPath: IndexPath) {
    guard indexPath.item < display.count else { return }
    cell.show(
      display: display[indexPath.item],
      rows: rows,
      look: look,
      geometry: layout.geometry,
      runs: runs,
      wording: words
    )

    cell.runsRevision = runsRevision
  }
}
