import AVFoundation
import ExpoModulesCore
import SDWebImage
import UIKit

public final class PillFieldModule: Module {
  public func definition() -> ModuleDefinition {
    Name("PillField")

    View(PillFieldView.self) {
      Events("onWords", "onHeight", "onFocusChange", "onPillPress", "onOffer", "onBareOffer", "onPastePictures")

      Prop("value") { (view: PillFieldView, value: ValueRecord) in
        view.take(joinedRuns(value.runs), seen: value.seen)
      }

      Prop("look") { (view: PillFieldView, look: LookRecord) in
        view.look = Look(look)
      }

      Prop("placeholder") { (view: PillFieldView, placeholder: String?) in
        view.placeholder = placeholder ?? ""
      }

      Prop("placeholderInReplay") { (view: PillFieldView, shown: Bool?) in
        view.placeholderInReplay = shown ?? false
      }

      Prop("maxLines") { (view: PillFieldView, lines: Int?) in
        view.maxLines = max(lines ?? defaultMaxLines, 1)
      }

      Prop("editable") { (view: PillFieldView, editable: Bool?) in
        view.editable = editable ?? true
      }

      Prop("pastesPictures") { (view: PillFieldView, pastes: Bool?) in
        view.pastesPictures = pastes ?? false
      }

      Prop("offer") { (view: PillFieldView, json: String?) in
        view.takeOffer(json)
      }

      Prop("offerBare") { (view: PillFieldView, json: String?) in
        view.takeOfferBare(json)
      }

      Prop("bareHighlight") { (view: PillFieldView, highlight: BareHighlightRecord?) in
        view.setBareHighlight(highlight.map { NSRange(location: $0.start, length: $0.length) })
      }

      Prop("bareOffer") { (view: PillFieldView, json: String?) in
        view.takeBareOffer(json)
      }

      AsyncFunction("insertPills") { (view: PillFieldView, pills: [PillRecord], word: WordRecord?) in
        view.insertPills(pills.map(Pill.init), over: word.map(Word.init))
      }

      AsyncFunction("rewriteWord") { (view: PillFieldView, text: String, word: WordRecord?) in
        view.rewriteWord(text, over: word.map(Word.init))
      }

      AsyncFunction("take") { (view: PillFieldView) -> [String: Any] in
        view.takeWords()
      }

      AsyncFunction("putBack") { (view: PillFieldView, runs: [RunRecord]) in
        view.putBack(joinedRuns(runs))
      }

      AsyncFunction("focus") { (view: PillFieldView) in
        view.focus()
      }

      AsyncFunction("blur") { (view: PillFieldView) in
        view.blur()
      }

      AsyncFunction("pastedPictures") { (view: PillFieldView, paste: Int) async -> [String] in
        await view.pastedPictures(paste)
      }
    }

    View(DocumentFieldView.self) {
      Events("onLines", "onHeight", "onFocusChange", "onLinkAsk", "onCaret", "onCommentOpen", "onComment", "onBlockComment", "onOpenLink", "onOpenMedia", "onMediaElsewhere", "onMediaFailed", "onOpenMarked")

      Prop("value") { (view: DocumentFieldView, value: DocumentValue) in
        view.take(value.lines, seen: value.seen)
      }

      Prop("media") { (view: DocumentFieldView, media: [MediaRecord]?) in
        view.takeMedia(media ?? [])
      }

      Prop("comments") { (view: DocumentFieldView, comments: [CommentMarkRecord]?) in
        view.takeComments(comments ?? [])
      }

      Prop("look") { (view: DocumentFieldView, look: LookRecord) in
        view.look = Look(look)
      }

      Prop("placeholder") { (view: DocumentFieldView, placeholder: String?) in
        view.placeholder = placeholder ?? ""
      }

      Prop("editable") { (view: DocumentFieldView, editable: Bool?) in
        view.editable = editable ?? true
      }

      Prop("formats") { (view: DocumentFieldView, formats: FormatsRecord?) in
        view.formats = formats
      }

      Prop("tapsToEdit") { (view: DocumentFieldView, taps: Bool?) in
        view.tapsToEdit = taps ?? false
      }

      Prop("comment") { (view: DocumentFieldView, comment: CommentActRecord?) in
        view.comment = comment
      }

      Prop("marked") { (view: DocumentFieldView, marked: MarkedRecord?) in
        view.takeMarked(marked)
      }

      Prop("blockComment") { (view: DocumentFieldView, comment: CommentActRecord?) in
        view.blockComment = comment
      }

      Prop("commentableBlocks") { (view: DocumentFieldView, blocks: [Int]?) in
        view.commentable = Set(blocks ?? [])
      }

      Prop("fitsWords") { (view: DocumentFieldView, fits: Bool?) in
        view.fitsWords = fits ?? false
      }

      Prop("keepClear") { (view: DocumentFieldView, clear: Double?) in
        view.keepClear = clear.map { CGFloat($0) }
      }

      AsyncFunction("setLink") { (view: DocumentFieldView, address: String) in
        view.setLink(address)
      }

      AsyncFunction("insertPills") { (view: DocumentFieldView, pills: [PillRecord], word: WordRecord?) in
        view.insertPills(pills.map(Pill.init), over: word.map(Word.init))
      }

      AsyncFunction("rewriteWord") { (view: DocumentFieldView, text: String, word: WordRecord?) in
        view.rewriteWord(text, over: word.map(Word.init))
      }

      AsyncFunction("focus") { (view: DocumentFieldView) in
        view.focus()
      }

      AsyncFunction("blur") { (view: DocumentFieldView) in
        view.blur()
      }
    }
  }
}

private let defaultMaxLines = 6

private let space: unichar = 0x20
private let lineBreak: unichar = 0x0A

private let heightStep: CGFloat = 0.5

private enum PillSpace {
  static let leading: CGFloat = 4
  static let gap: CGFloat = 4
  static let trailing: CGFloat = 6
  static let radius: CGFloat = 6
  static let rise: CGFloat = 1
}

struct PillRecord: Record {
  @Field var markdown: String = ""
  @Field var words: String = ""
  @Field var glyph: String = ""
  @Field var heard: String = ""
  @Field var thumbnail: String? = nil
  @Field var video: String? = nil
  @Field var emoji: String? = nil
  @Field var emojiFill: UIColor? = nil
  @Field var emojiFillDark: UIColor? = nil
  @Field var emojiEdge: UIColor? = nil
  @Field var faceLetter: String? = nil
  @Field var faceHue: UIColor? = nil
  @Field var faceHueDark: UIColor? = nil
  @Field var faceInk: UIColor? = nil
  @Field var facePicture: String? = nil
  @Field var faceRound: Bool? = nil
  @Field var tint: UIColor? = nil
  @Field var dot: UIColor? = nil
}

struct RunRecord: Record {
  @Field var text: String? = nil
  @Field var pill: PillRecord? = nil
}

struct WordRecord: Record {
  @Field var start: Int = 0
  @Field var text: String = ""
}

struct BareHighlightRecord: Record {
  @Field var start: Int = 0
  @Field var length: Int = 0
}

struct Word {
  let start: Int
  let text: String

  init(_ record: WordRecord) {
    start = record.start
    text = record.text
  }
}

struct ValueRecord: Record {
  @Field var runs: [RunRecord] = []
  @Field var seen: Int = 0
}

struct MarkedSpanRecord: Record {
  @Field var from: Int = 0
  @Field var to: Int = 0
  @Field var id: String = ""
}

struct MarkedRecord: Record {
  @Field var ink: UIColor? = nil
  @Field var spans: [MarkedSpanRecord] = []
}

struct LookRecord: Record {
  @Field var text: UIColor? = nil
  @Field var placeholder: UIColor? = nil
  @Field var tint: UIColor? = nil
  @Field var pillFill: UIColor? = nil
  @Field var pillWords: UIColor? = nil
  @Field var pillGlyph: UIColor? = nil
  @Field var well: UIColor? = nil
  @Field var edge: UIColor? = nil
}

struct Pill: Equatable {
  let markdown: String
  let words: String
  let glyph: String
  let heard: String
  let thumbnail: String?
  let video: String?
  let tint: UIColor?
  let dot: UIColor?
  let emoji: EmojiFace?
  let face: LetterFace?

  struct EmojiFace: Equatable {
    let emoji: String
    let fill: UIColor
    let fillDark: UIColor
    let edge: UIColor?
  }

  struct LetterFace: Equatable {
    let letter: String
    let hue: UIColor
    let hueDark: UIColor
    let ink: UIColor
    let picture: String?
    let round: Bool
  }

  init(
    markdown: String,
    words: String,
    glyph: String,
    heard: String,
    thumbnail: String? = nil,
    video: String? = nil,
    emoji: EmojiFace? = nil,
    face: LetterFace? = nil,
    tint: UIColor? = nil,
    dot: UIColor? = nil
  ) {
    self.markdown = markdown
    self.words = words
    self.glyph = glyph
    self.heard = heard
    self.thumbnail = thumbnail
    self.video = video
    self.emoji = emoji
    self.face = face
    self.tint = tint
    self.dot = dot
  }

  init(_ record: PillRecord) {
    markdown = record.markdown
    words = record.words
    glyph = record.glyph
    heard = record.heard
    thumbnail = record.thumbnail
    video = record.video
    if let emoji = record.emoji, !emoji.isEmpty, let fill = record.emojiFill {
      self.emoji = EmojiFace(emoji: emoji, fill: fill, fillDark: record.emojiFillDark ?? fill, edge: record.emojiEdge)
    } else {
      self.emoji = nil
    }
    if let letter = record.faceLetter, !letter.isEmpty, let hue = record.faceHue {
      self.face = LetterFace(
        letter: letter,
        hue: hue,
        hueDark: record.faceHueDark ?? hue,
        ink: record.faceInk ?? .white,
        picture: record.facePicture,
        round: record.faceRound ?? true
      )
    } else {
      self.face = nil
    }
    tint = record.tint
    dot = record.dot
  }
}

enum Run: Equatable {
  case words(String)
  case pill(Pill)

  init?(_ record: RunRecord) {
    if let pill = record.pill {
      self = .pill(Pill(pill))
    } else if let text = record.text {
      self = .words(text)
    } else {
      return nil
    }
  }

  var drawnLength: Int {
    switch self {
    case .words(let text): return (text as NSString).length
    case .pill: return 1
    }
  }

  var markdown: String {
    switch self {
    case .words(let text): return text
    case .pill(let pill): return pill.markdown
    }
  }

  var told: [String: Any] {
    switch self {
    case .words(let text): return ["text": text]
    case .pill(let pill): return ["pill": ["markdown": pill.markdown]]
    }
  }
}

enum MarkStyle: String {
  case strong
  case emphasis
  case strike
  case code
}

let markStylesKey = NSAttributedString.Key("VespinMarkStyles")

func joinedRuns(_ records: [RunRecord]) -> [Run] {
  var runs: [Run] = []

  for record in records {
    guard let run = Run(record) else { continue }

    if case .words(let text) = run, case .words(let before)? = runs.last {
      runs[runs.count - 1] = .words(before + text)
    } else {
      runs.append(run)
    }
  }

  return runs
}

struct Look: Equatable {
  var text: UIColor = .label
  var placeholder: UIColor = .placeholderText
  var tint: UIColor? = nil
  var pillFill: UIColor = .tertiarySystemFill
  var pillWords: UIColor = .label
  var pillGlyph: UIColor = .secondaryLabel
  var well: UIColor = .secondarySystemBackground
  var edge: UIColor = .separator

  init() {}

  init(_ record: LookRecord) {
    text = record.text ?? text
    placeholder = record.placeholder ?? placeholder
    tint = record.tint
    pillFill = record.pillFill ?? pillFill
    pillWords = record.pillWords ?? pillWords
    pillGlyph = record.pillGlyph ?? pillGlyph
    well = record.well ?? well
    edge = record.edge ?? edge
  }
}

func bodyFont() -> UIFont {
  UIFont.preferredFont(forTextStyle: .body)
}

func pillFont() -> UIFont {
  UIFont.systemFont(ofSize: UIFont.preferredFont(forTextStyle: .subheadline).pointSize, weight: .medium)
}

final class PillAttachment: NSTextAttachment {
  let pill: Pill
  let look: Look
  let onPress: ((Pill) -> Void)?
  weak var standing: NSHashTable<UIView>?
  var opens: ((Pill) -> Bool)?

  init(pill: Pill, look: Look, onPress: ((Pill) -> Void)? = nil) {
    self.pill = pill
    self.look = look
    self.onPress = onPress
    super.init(data: nil, ofType: nil)
    accessibilityLabel = pill.heard
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) {
    fatalError("A pill is never decoded.")
  }

  override func viewProvider(
    for parentView: UIView?,
    location: any NSTextLocation,
    textContainer: NSTextContainer?
  ) -> NSTextAttachmentViewProvider? {
    let provider = PillViewProvider(
      textAttachment: self,
      parentView: parentView,
      textLayoutManager: textContainer?.textLayoutManager,
      location: location
    )
    provider.tracksTextAttachmentViewBounds = true
    return provider
  }
}

final class PillViewProvider: NSTextAttachmentViewProvider {
  override func loadView() {
    guard let attachment = textAttachment as? PillAttachment else { return }
    let shown = PillView(pill: attachment.pill, look: attachment.look, onPress: attachment.onPress)
    if let standing = attachment.standing {
      shown.isAccessibilityElement = true
      shown.accessibilityLabel = attachment.pill.heard
      shown.accessibilityTraits = .link
      let pill = attachment.pill
      shown.activates = { [weak attachment] in attachment?.opens?(pill) ?? false }
      standing.add(shown)
    }
    view = shown
  }

  override func attachmentBounds(
    for attributes: [NSAttributedString.Key: Any],
    location: any NSTextLocation,
    textContainer: NSTextContainer?,
    proposedLineFragment: CGRect,
    position: CGPoint
  ) -> CGRect {
    guard let attachment = textAttachment as? PillAttachment else { return .zero }
    let font = attributes[.font] as? UIFont ?? bodyFont()
    let size = PillView.size(of: attachment.pill, within: proposedLineFragment.width)

    return CGRect(x: 0, y: (font.capHeight - size.height) / 2, width: size.width, height: size.height)
  }
}

private let thumbnailCorner: CGFloat = 4

private let stillBoxShare: CGFloat = 3

private let playMarkShare: CGFloat = 0.6

private let playGlyphShare: CGFloat = 0.4

private let playVeil = UIColor.black.withAlphaComponent(0.56)

private let videoStills = NSCache<NSURL, UIImage>()

private let smallSymbolShare: CGFloat = 0.8

private let emojiFaceScale: CGFloat = 0.62

private let faceLetterScale: CGFloat = 0.56

private let emojiFaceEdgeWidth: CGFloat = 0.5

let statusDotShare: CGFloat = 6 / 16

let statusDotGap: CGFloat = 1.5

func dataURIImage(_ address: String) -> UIImage? {
  guard address.hasPrefix("data:image/"),
    let comma = address.firstIndex(of: ","),
    address[..<comma].contains(";base64")
  else { return nil }
  let encoded = String(address[address.index(after: comma)...])
  guard let data = Data(base64Encoded: encoded) else { return nil }
  return UIImage(data: data)
}

final class PillView: UIView {
  private let glyph = UIImageView()
  private let face = UILabel()
  private let label = UILabel()
  private let dot = UIView()
  private var playMark: UIImageView?
  private let pill: Pill
  private let onPress: ((Pill) -> Void)?
  var activates: (() -> Bool)?

  override func accessibilityActivate() -> Bool {
    activates?() ?? false
  }

  init(pill: Pill, look: Look, onPress: ((Pill) -> Void)? = nil) {
    self.pill = pill
    self.onPress = onPress
    super.init(frame: .zero)
    backgroundColor = look.pillFill
    layer.cornerRadius = PillSpace.radius
    layer.cornerCurve = .continuous
    isUserInteractionEnabled = pill.thumbnail != nil && onPress != nil
    isAccessibilityElement = false
    glyph.image = Self.image(named: pill.glyph)
    glyph.tintColor = pill.tint ?? look.pillGlyph
    glyph.contentMode = glyph.image?.isSymbolImage == false ? .scaleAspectFit : .center
    label.text = pill.words
    label.font = pillFont()
    label.textColor = look.pillWords
    label.lineBreakMode = .byTruncatingTail
    addSubview(glyph)
    addSubview(label)
    if let ink = pill.dot {
      dot.backgroundColor = ink
      addSubview(dot)
    }
    showThumbnail()
    showVideo()
    showEmojiFace()
    showLetterFace()

    if onPress != nil {
      addGestureRecognizer(UITapGestureRecognizer(target: self, action: #selector(pressed)))
    }
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) {
    fatalError("A pill is never decoded.")
  }

  private func showThumbnail() {
    guard let address = pill.thumbnail else { return }
    clipThumbnail()
    if let decoded = dataURIImage(address) {
      glyph.image = decoded
      glyph.contentMode = .scaleAspectFit
      return
    }
    guard let url = URL(string: address) else { return }
    let side = (ceil(pillFont().pointSize) + PillSpace.rise * 2) * UITraitCollection.current.displayScale

    glyph.sd_setImage(
      with: url,
      placeholderImage: glyph.image,
      options: [],
      context: [.imageThumbnailPixelSize: CGSize(width: side, height: side)],
      progress: nil
    ) { [weak self] image, _, _, _ in
      guard let self, image != nil else { return }
      self.glyph.contentMode = .scaleAspectFill
      self.setNeedsLayout()
    }
  }

  private func clipThumbnail() {
    glyph.layer.cornerRadius = thumbnailCorner
    glyph.layer.cornerCurve = .continuous
    glyph.clipsToBounds = true
  }

  private func showVideo() {
    guard let address = pill.video, let url = URL(string: address) else { return }
    if let still = videoStills.object(forKey: url as NSURL) {
      showStill(still)
      return
    }
    let side = ceil(pillFont().pointSize) * UITraitCollection.current.displayScale
    let generator = AVAssetImageGenerator(asset: AVURLAsset(url: url))
    generator.appliesPreferredTrackTransform = true
    generator.maximumSize = CGSize(width: side * stillBoxShare, height: side * stillBoxShare)
    generator.generateCGImageAsynchronously(for: .zero) { [weak self] image, _, _ in
      guard let image else { return }
      let still = UIImage(cgImage: image)
      videoStills.setObject(still, forKey: url as NSURL)
      DispatchQueue.main.async { self?.showStill(still) }
    }
  }

  private func showStill(_ still: UIImage) {
    clipThumbnail()
    glyph.image = still
    glyph.contentMode = .scaleAspectFill
    let size = UIImage.SymbolConfiguration(pointSize: ceil(pillFont().pointSize) * playGlyphShare)
    let mark = UIImageView(image: UIImage(systemName: "play.fill", withConfiguration: size))
    mark.tintColor = .white
    mark.backgroundColor = playVeil
    mark.contentMode = .center
    mark.clipsToBounds = true
    addSubview(mark)
    playMark = mark
    isUserInteractionEnabled = onPress != nil
    setNeedsLayout()
  }

  private func showEmojiFace() {
    guard let emoji = pill.emoji else { return }
    glyph.isHidden = true
    face.text = emoji.emoji
    face.textAlignment = .center
    face.backgroundColor = UIColor { traits in
      traits.userInterfaceStyle == .dark ? emoji.fillDark : emoji.fill
    }
    face.clipsToBounds = true
    addSubview(face)
    edgeEmojiFace()
    registerForTraitChanges([UITraitUserInterfaceStyle.self]) { (view: PillView, _: UITraitCollection) in
      view.edgeEmojiFace()
    }
  }

  private func showLetterFace() {
    guard pill.emoji == nil, let letterFace = pill.face else { return }
    face.text = letterFace.letter
    face.textAlignment = .center
    face.textColor = letterFace.ink
    face.backgroundColor = UIColor { traits in
      traits.userInterfaceStyle == .dark ? letterFace.hueDark : letterFace.hue
    }
    face.layer.cornerCurve = .continuous
    face.clipsToBounds = true
    insertSubview(face, belowSubview: glyph)
    glyph.isHidden = true
    guard let address = letterFace.picture else { return }
    glyph.layer.cornerCurve = .continuous
    glyph.clipsToBounds = true
    glyph.contentMode = .scaleAspectFill
    if let decoded = dataURIImage(address) {
      glyph.image = decoded
      glyph.isHidden = false
      return
    }
    guard let url = URL(string: address) else { return }
    let side = (ceil(pillFont().pointSize) + PillSpace.rise * 2) * UITraitCollection.current.displayScale
    glyph.sd_setImage(
      with: url,
      placeholderImage: nil,
      options: [],
      context: [.imageThumbnailPixelSize: CGSize(width: side, height: side)],
      progress: nil
    ) { [weak self] image, _, _, _ in
      guard let self, image != nil else { return }
      self.glyph.isHidden = false
      self.setNeedsLayout()
    }
  }

  private func edgeEmojiFace() {
    guard let edge = pill.emoji?.edge, traitCollection.userInterfaceStyle != .dark else {
      face.layer.borderWidth = 0
      return
    }
    face.layer.borderWidth = emojiFaceEdgeWidth
    face.layer.borderColor = edge.cgColor
  }

  private func layDot(in square: CGRect) {
    let side = square.width * statusDotShare
    dot.frame = CGRect(x: square.maxX - side, y: square.maxY - side, width: side, height: side)
    dot.layer.cornerRadius = side / 2
    let path = UIBezierPath(rect: glyph.bounds)
    path.append(UIBezierPath(ovalIn: convert(dot.frame, to: glyph).insetBy(dx: -statusDotGap, dy: -statusDotGap)))
    let hole = CAShapeLayer()
    hole.path = path.cgPath
    hole.fillRule = .evenOdd
    glyph.layer.mask = hole
  }

  @objc private func pressed() {
    onPress?(pill)
  }

  static func image(named name: String) -> UIImage? {
    let font = pillFont()
    let configuration = UIImage.SymbolConfiguration(font: font, scale: .small)
    let mediumAsSmall = UIImage.SymbolConfiguration(
      pointSize: font.pointSize * smallSymbolShare,
      weight: .medium,
      scale: .medium
    )
    return UIImage(named: name, in: nil, with: configuration)
      ?? UIImage(named: name, in: nil, with: mediumAsSmall)
      ?? UIImage(systemName: name, withConfiguration: configuration)
  }

  static func size(of pill: Pill, within width: CGFloat) -> CGSize {
    let font = pillFont()
    let words = ceil((pill.words as NSString).size(withAttributes: [.font: font]).width)
    let glyphSide = ceil(font.pointSize)
    let natural = PillSpace.leading + glyphSide + PillSpace.gap + words + PillSpace.trailing
    let widest = width > 0 ? width : natural
    return CGSize(width: min(natural, widest), height: ceil(font.lineHeight) + PillSpace.rise * 2)
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    let glyphSide = ceil(label.font.pointSize)
    let square = CGRect(x: PillSpace.leading, y: (bounds.height - glyphSide) / 2, width: glyphSide, height: glyphSide)
    glyph.frame =
      pill.thumbnail == nil && pill.face == nil && playMark == nil
      ? CGRect(x: PillSpace.leading, y: 0, width: glyphSide, height: bounds.height)
      : square
    if pill.emoji != nil {
      face.frame = square
      face.layer.cornerRadius = glyphSide / 2
      face.font = UIFont.systemFont(ofSize: glyphSide * emojiFaceScale)
    } else if let letterFace = pill.face {
      let radius = letterFace.round ? glyphSide / 2 : thumbnailCorner
      face.frame = square
      face.layer.cornerRadius = radius
      face.font = UIFont.systemFont(ofSize: glyphSide * faceLetterScale, weight: .semibold)
      glyph.layer.cornerRadius = radius
    }
    if pill.dot != nil { layDot(in: square) }
    if let playMark {
      let inset = glyphSide * (1 - playMarkShare) / 2
      playMark.frame = square.insetBy(dx: inset, dy: inset)
      playMark.layer.cornerRadius = playMark.bounds.width / 2
    }
    let wordsStart = glyph.frame.maxX + PillSpace.gap
    label.frame = CGRect(
      x: wordsStart,
      y: 0,
      width: max(bounds.width - wordsStart - PillSpace.trailing, 0),
      height: bounds.height
    )
  }
}

final class PillTextView: UITextView {
  weak var field: PillFieldView?
  private(set) var beginning = false

  override func becomeFirstResponder() -> Bool {
    beginning = true
    defer { beginning = false }
    let became = super.becomeFirstResponder()
    if !became { field?.editingRefused() }

    return became
  }

  override var contentOffset: CGPoint {
    get { super.contentOffset }
    set { super.contentOffset = isScrollEnabled ? newValue : .zero }
  }

  override func setContentOffset(_ contentOffset: CGPoint, animated: Bool) {
    super.setContentOffset(
      isScrollEnabled ? contentOffset : .zero,
      animated: isScrollEnabled && animated
    )
  }

  override func copy(_ sender: Any?) {
    guard let field else { return super.copy(sender) }
    field.copySelection()
  }

  override func paste(_ sender: Any?) {
    guard let field, isEditable, field.pasted(from: UIPasteboard.general) else { return super.paste(sender) }
  }

  override func canPerformAction(_ action: Selector, withSender sender: Any?) -> Bool {
    let picture = action == #selector(paste(_:)) && isEditable && field?.pastesPictures == true
    return (picture && UIPasteboard.general.hasImages) || super.canPerformAction(action, withSender: sender)
  }

  override func cut(_ sender: Any?) {
    guard let field, selectedRange.length > 0, isEditable else { return super.cut(sender) }
    field.copySelection()
    deleteBackward()
  }

  override var accessibilityValue: String? {
    get { field?.heardWords() ?? super.accessibilityValue }
    set { super.accessibilityValue = newValue }
  }

  override var keyCommands: [UIKeyCommand]? {
    guard let field, field.offerShown else { return super.keyCommands }
    var commands = [
      offerCommand(UIKeyCommand.inputUpArrow, key: "up"),
      offerCommand(UIKeyCommand.inputDownArrow, key: "down"),
    ]
    if field.offerChosen { commands.append(offerCommand("\r", key: "pick")) }

    return commands + (super.keyCommands ?? [])
  }

  private func offerCommand(_ input: String, key: String) -> UIKeyCommand {
    let command = UIKeyCommand(
      title: "", action: #selector(offerKey(_:)), input: input, modifierFlags: [], propertyList: key)
    command.wantsPriorityOverSystemBehavior = true

    return command
  }

  @objc private func offerKey(_ command: UIKeyCommand) {
    guard let key = command.propertyList as? String else { return }
    field?.offerKey(key)
  }
}

final class PillFieldView: ExpoView, UITextViewDelegate {
  let onWords = EventDispatcher()
  let onHeight = EventDispatcher()
  let onFocusChange = EventDispatcher()
  let onPillPress = EventDispatcher()
  let onOffer = EventDispatcher()
  let onBareOffer = EventDispatcher()
  let onPastePictures = EventDispatcher()
  private var newestPaste = 0
  private var pastes: [Int: Task<[String], Never>] = [:]

  var pastesPictures = false

  private lazy var offerList: OfferController = {
    let list = OfferController()
    list.model.onPick = { [weak self] group, row in self?.offerPress(group: group, row: row) }
    list.model.onBack = { [weak self] in self?.offerPressBack() }
    list.onLetGo = { [weak self] in
      self?.offerLetGo = true
      self?.offerHeld = nil
    }
    return list
  }()

  private var offerBares: OfferBaresData?

  private var offerNewest: OfferTreeData?

  private var offerWord: OfferWord?

  private var offerLetGo = false

  private var offerFoundNothing = false

  private struct OfferWord: Equatable {
    let sigil: String
    let query: String
    var leads = true
  }

  private enum OfferAct {
    case pick(String)
    case back
  }

  private var offerHeld: (act: OfferAct, word: OfferWord)?

  private var keying = false

  private var keyTimed = false

  var offerShown: Bool { offerBares != nil && offerList.shown }

  var offerChosen: Bool { offerList.model.chosen != nil }

  private let textView = PillTextView(usingTextLayoutManager: true)
  private let placeholderLabel = UILabel()

  private var changes = 0

  private lazy var heightMotion = HeightMotion(
    step: { [weak self] height in self?.setViewSize(CGSize(width: CGFloat.nan, height: height)) },
    settle: { [weak self] height in self?.onHeight(["height": height]) },
    seen: { [weak self] in self?.frame.height ?? 0 }
  )

  private var toldWidth: CGFloat?

  private var measured: (minLength: Int, width: CGFloat)?

  private var needsReveal = false

  private var atMaxHeight: Bool {
    guard textView.isScrollEnabled, let measured else { return false }
    let width = bounds.width
    return width > 0 && measured.width == width && textView.textStorage.length >= measured.minLength
  }

  private var quiet = false

  private var bareHighlightRange: NSRange?

  private var bareOfferData: BareOfferData?

  private lazy var bareOfferBar: BareOfferController = {
    let controller = BareOfferController()
    controller.model.onPick = { [weak self] id in self?.onBareOffer(["id": id]) }
    return controller
  }()

  private var reportedFocused = false

  var look = Look() {
    didSet {
      guard look != oldValue else { return }
      drawLook()
      redraw(heldRuns(), force: true)
    }
  }

  var placeholder = "" {
    didSet {
      placeholderLabel.text = placeholder
      textView.accessibilityLabel = placeholder
    }
  }

  var placeholderInReplay = false {
    didSet {
      placeholderLabel.accessibilityIdentifier = placeholderInReplay ? ReplayMark.noMask : nil
    }
  }

  var maxLines = defaultMaxLines {
    didSet {
      if maxLines != oldValue { measured = nil }
      setNeedsLayout()
    }
  }

  private var focusAwaitsEditable = false

  var editable = true {
    didSet {
      textView.isEditable = editable
      guard editable, focusAwaitsEditable else { return }
      DispatchQueue.main.async { [weak self] in
        guard let self, self.focusAwaitsEditable else { return }
        self.focus()
      }
    }
  }

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    _ = KeyboardWatch.shared
    textView.field = self
    textView.delegate = self
    textView.backgroundColor = .clear
    textView.textContainerInset = .zero
    textView.textContainer.lineFragmentPadding = 0
    textView.isScrollEnabled = false
    textView.allowsEditingTextAttributes = false
    textView.adjustsFontForContentSizeCategory = true
    textView.font = bodyFont()
    placeholderLabel.font = bodyFont()
    placeholderLabel.adjustsFontForContentSizeCategory = true
    placeholderLabel.isAccessibilityElement = false
    addSubview(textView)
    addSubview(placeholderLabel)
    drawLook()

    registerForTraitChanges([UITraitPreferredContentSizeCategory.self]) { (view: PillFieldView, _: UITraitCollection) in
      view.redraw(view.heldRuns(), force: true)
    }
  }

  func take(_ runs: [Run], seen: Int) {
    guard seen >= changes, runs != heldRuns() else { return }

    if textView.markedTextRange != nil {
      quiet = true
      textView.unmarkText()
      quiet = false
    }

    redraw(runs, force: false)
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

  func insertPills(_ pills: [Pill], over word: Word?) {
    clearBareHighlight()
    let storage = textView.textStorage
    let range = pickRange(over: word)
    guard editable, !pills.isEmpty, NSMaxRange(range) <= storage.length else { return }
    guard let start = textView.position(from: textView.beginningOfDocument, offset: range.location),
      let end = textView.position(from: start, offset: range.length),
      let replaced = textView.textRange(from: start, to: end)
    else { return }
    let string = storage.string as NSString
    let next = NSMaxRange(range) < string.length ? string.character(at: NSMaxRange(range)) : nil
    let spaced = next == space || next == lineBreak
    let words = Array(repeating: "\u{FFFC} ", count: pills.count).joined()
    let typed = spaced ? String(words.dropLast()) : words

    textView.changeApartFromKeyboard {
      quiet = true
      if textView.markedTextRange != nil { textView.unmarkText() }
      textView.replace(replaced, withText: typed)
      for (index, pill) in pills.enumerated() {
        let character = NSRange(location: range.location + index * 2, length: 1)
        storage.setAttributes(baseAttributes(), range: character)
        storage.addAttribute(.attachment, value: attachment(of: pill), range: character)
      }
      quiet = false
      let after = range.location + (typed as NSString).length + (next == space ? 1 : 0)
      textView.selectedRange = NSRange(location: after, length: 0)
    }
    textView.typingAttributes = baseAttributes()
    changed()
  }

  func rewriteWord(_ text: String, over word: Word?) {
    clearBareHighlight()
    let range = pickRange(over: word)
    guard editable, NSMaxRange(range) <= textView.textStorage.length,
      let start = textView.position(from: textView.beginningOfDocument, offset: range.location),
      let end = textView.position(from: start, offset: range.length),
      let replaced = textView.textRange(from: start, to: end)
    else { return }

    textView.changeApartFromKeyboard {
      quiet = true
      if textView.markedTextRange != nil { textView.unmarkText() }
      textView.replace(replaced, withText: text)
      quiet = false
      textView.selectedRange = NSRange(location: range.location + (text as NSString).length, length: 0)
    }
    textView.typingAttributes = baseAttributes()
    changed()
  }

  func takeWords() -> [String: Any] {
    quiet = true

    if textView.markedTextRange != nil { textView.unmarkText() }

    let held = heldRuns()

    if !held.isEmpty {
      redraw([], force: false)
      changes += 1
    }

    quiet = false
    followOffer(before: "", selected: false)
    return ["runs": held.map(\.told), "changes": changes]
  }

  func putBack(_ runs: [Run]) {
    guard editable, !runs.isEmpty else { return }

    if textView.markedTextRange != nil {
      quiet = true
      textView.unmarkText()
      quiet = false
    }

    let held = heldRuns()
    redraw(held.isEmpty ? runs : runs + [.words("\n")] + held, force: false)
    textView.selectedRange = NSRange(location: textView.textStorage.length, length: 0)
    needsReveal = true
    setNeedsLayout()
    changed()
  }

  func focus() {
    focusAwaitsEditable = !editable
    guard editable else { return }
    textView.becomeFirstResponder()
  }

  func blur() {
    focusAwaitsEditable = false
    textView.resignFirstResponder()
  }

  func textView(_ textView: UITextView, shouldChangeTextIn range: NSRange, replacementText text: String) -> Bool {
    keying = !quiet && (range.length > 0 || !text.isEmpty)
    keyTimed = false
    return true
  }

  func textViewDidChange(_ textView: UITextView) {
    defer {
      keying = false
      keyTimed = false
    }
    guard !quiet else { return }
    changed(typedAt: ProcessInfo.processInfo.systemUptime)
  }

  func textViewDidChangeSelection(_ textView: UITextView) {
    guard !quiet, !keying else { return }
    tell(textChanged: false)
  }

  func editingRefused() {
    guard reportedFocused, !textView.isFirstResponder else { return }
    reportedFocused = false
    onFocusChange(["focused": false])
  }

  func textViewShouldBeginEditing(_ textView: UITextView) -> Bool {
    guard editable else { return false }
    if self.textView.beginning, textView.window != nil, !reportedFocused {
      reportedFocused = true
      onFocusChange(["focused": true])
    }
    return true
  }

  func textViewDidBeginEditing(_ textView: UITextView) {
    if !reportedFocused {
      reportedFocused = true
      onFocusChange(["focused": true])
    }
  }

  func textViewDidEndEditing(_ textView: UITextView) {
    clearBareHighlight()
    bareOfferBar.hide()
    if reportedFocused {
      reportedFocused = false
      onFocusChange(["focused": false])
    }
    if offerBares != nil { offerList.hide() }
    offerList.cancelOpening()
  }

  override func willMove(toWindow newWindow: UIWindow?) {
    super.willMove(toWindow: newWindow)
    if newWindow == nil { bareOfferBar.hide() }
  }

  func scrollViewDidScroll(_ scrollView: UIScrollView) {
    updateBareOfferBar()
  }

  func takeBareOffer(_ json: String?) {
    bareOfferData = readBareOffer(json)
    updateBareOfferBar()
  }

  private func updateBareOfferBar() {
    guard let offer = bareOfferData,
      !offer.items.isEmpty,
      textView.isFirstResponder,
      !offerShown,
      let window,
      let rect = bareAnchorRect(in: window)
    else {
      bareOfferBar.hide()
      return
    }
    bareOfferBar.show(offer, above: rect, in: window)
  }

  private func bareAnchorRect(in window: UIWindow) -> CGRect? {
    if let range = bareHighlightRange {
      return wordStartRect(range).map { textView.convert($0, to: window) }
    }
    if let selected = textView.selectedTextRange {
      let rect = textView.caretRect(for: selected.end)
      if !rect.isNull && !rect.isEmpty {
        return textView.convert(rect, to: window)
      }
    }
    return textView.convert(textView.bounds, to: window)
  }

  private func wordStartRect(_ range: NSRange) -> CGRect? {
    let length = textView.textStorage.length
    let location = min(max(range.location, 0), length)
    let end = min(NSMaxRange(range), length)
    guard let start = textView.position(from: textView.beginningOfDocument, offset: location) else { return nil }
    if end > location,
      let stop = textView.position(from: start, offset: end - location),
      let textRange = textView.textRange(from: start, to: stop)
    {
      let rect = textView.firstRect(for: textRange)
      if !rect.isNull && !rect.isEmpty { return rect }
    }
    let rect = textView.caretRect(for: start)
    return rect.isNull || rect.isInfinite ? nil : rect
  }

  func setBareHighlight(_ range: NSRange?) {
    let storage = textView.textStorage
    let next: NSRange? = {
      guard let range,
        textView.isFirstResponder,
        range.location >= 0,
        range.length > 0,
        range.location < storage.length
      else { return nil }
      return NSRange(location: range.location, length: min(range.length, storage.length - range.location))
    }()
    guard next != bareHighlightRange else {
      updateBareOfferBar()
      return
    }
    quiet = true
    storage.beginEditing()
    if let previous = bareHighlightRange {
      applyForeground(look.text, in: previous, storage: storage)
    }
    if let next {
      applyForeground(look.placeholder, in: next, storage: storage)
    }
    storage.endEditing()
    quiet = false
    bareHighlightRange = next
    textView.typingAttributes = baseAttributes()
    updateBareOfferBar()
  }

  private func clearBareHighlight() {
    guard let previous = bareHighlightRange else { return }
    bareHighlightRange = nil
    let storage = textView.textStorage
    quiet = true
    storage.beginEditing()
    applyForeground(look.text, in: previous, storage: storage)
    storage.endEditing()
    quiet = false
    textView.typingAttributes = baseAttributes()
  }

  private func applyForeground(_ color: UIColor, in range: NSRange, storage: NSTextStorage) {
    let clampedLocation = min(max(range.location, 0), storage.length)
    let clampedLength = min(range.length, storage.length - clampedLocation)
    guard clampedLength > 0 else { return }
    let clamped = NSRange(location: clampedLocation, length: clampedLength)
    storage.enumerateAttribute(.attachment, in: clamped) { value, piece, _ in
      if value == nil {
        storage.addAttribute(.foregroundColor, value: color, range: piece)
      }
    }
  }

  private func baseAttributes() -> [NSAttributedString.Key: Any] {
    [.font: bodyFont(), .foregroundColor: look.text]
  }

  private func drawn(_ runs: [Run]) -> NSAttributedString {
    let built = NSMutableAttributedString()

    for run in runs {
      switch run {
      case .words(let text):
        built.append(NSAttributedString(string: text, attributes: baseAttributes()))
      case .pill(let pill):
        let piece = NSMutableAttributedString(
          attributedString: NSAttributedString(attachment: attachment(of: pill))
        )
        piece.addAttributes(baseAttributes(), range: NSRange(location: 0, length: piece.length))
        built.append(piece)
      }
    }

    return built
  }

  private func attachment(of pill: Pill) -> PillAttachment {
    PillAttachment(pill: pill, look: look) { [weak self] pressed in
      self?.onPillPress(["markdown": pressed.markdown])
    }
  }

  private func heldRuns(in range: NSRange? = nil) -> [Run] {
    let storage = textView.textStorage
    let string = storage.string as NSString
    let whole = range ?? NSRange(location: 0, length: storage.length)
    var runs: [Run] = []
    var words = ""

    storage.enumerateAttribute(.attachment, in: whole) { value, piece, _ in
      guard let attachment = value as? PillAttachment else {
        words += string.substring(with: piece)
        return
      }

      if !words.isEmpty { runs.append(.words(words)) }
      words = ""
      runs.append(contentsOf: Array(repeating: Run.pill(attachment.pill), count: piece.length))
    }

    if !words.isEmpty { runs.append(.words(words)) }
    return runs
  }

  private func markdown(of runs: [Run]) -> String {
    runs.map(\.markdown).joined()
  }

  private func markdownOffset(of drawnAt: Int, in runs: [Run]) -> Int {
    var drawn = 0
    var written = 0

    for run in runs {
      let length = run.drawnLength
      if drawnAt < drawn + length {
        if case .words = run { return written + (drawnAt - drawn) }
        return written
      }
      drawn += length
      written += (run.markdown as NSString).length
    }

    return written
  }

  private func drawnOffset(of writtenAt: Int, in runs: [Run]) -> Int {
    var drawn = 0
    var written = 0

    for run in runs {
      let length = (run.markdown as NSString).length
      if writtenAt < written + length {
        if case .words = run { return drawn + (writtenAt - written) }
        return writtenAt == written ? drawn : drawn + 1
      }
      drawn += run.drawnLength
      written += length
    }

    return drawn
  }

  private func redraw(_ runs: [Run], force: Bool) {
    let held = heldRuns()
    guard force || runs != held else { return }
    bareHighlightRange = nil
    let selected = textView.selectedRange
    let atEnd = selected.length == 0 && selected.location == textView.textStorage.length
    let selectionStart = markdownOffset(of: selected.location, in: held)
    let selectionEnd = markdownOffset(of: NSMaxRange(selected), in: held)
    textView.attributedText = drawn(runs)
    textView.undoManager?.removeAllActions()

    if atEnd {
      textView.selectedRange = NSRange(location: textView.textStorage.length, length: 0)
    } else {
      let start = drawnOffset(of: selectionStart, in: runs)
      let end = max(drawnOffset(of: selectionEnd, in: runs), start)
      textView.selectedRange = NSRange(location: start, length: end - start)
    }
    textView.typingAttributes = baseAttributes()
    showHeld()
    setNeedsLayout()
  }

  private func changed(typedAt: TimeInterval? = nil) {
    changes += 1
    textView.typingAttributes = baseAttributes()
    showHeld()
    if !atMaxHeight {
      setNeedsLayout()
    }
    tell(typedAt: typedAt, textChanged: true)
  }

  private func showHeld() {
    let hasText = textView.textStorage.length > 0
    if placeholderLabel.isHidden != hasText {
      placeholderLabel.isHidden = hasText
    }
    let replayMark = hasText ? ReplayMark.noCapture : nil
    if textView.accessibilityIdentifier != replayMark {
      textView.accessibilityIdentifier = replayMark
    }
  }

  private func tell(typedAt: TimeInterval? = nil, textChanged: Bool = true) {
    let line = caretLine()
    let selected = textView.selectedRange
    let hasSelection = selected.length > 0
    let mention = hasSelection ? (before: "", after: "") : mentionSlice(before: line.before, after: line.after)
    let bare = hasSelection ? (before: "", after: "") : bareSlice(before: line.before, after: line.after)
    var words: [String: Any] = [
      "before": mention.before,
      "after": mention.after,
      "bareBefore": bare.before,
      "bareAfter": bare.after,
      "caret": line.caret,
      "selected": hasSelection,
      "changes": changes,
    ]
    if textChanged {
      words["runs"] = heldRuns().map(\.told)
    }
    if let typedAt { words["typedAt"] = typedAt * 1000 }
    onWords(words)
    followOffer(before: line.before, selected: hasSelection, typed: typedAt != nil)
  }

  private func mentionSlice(before: String, after: String) -> (before: String, after: String) {
    guard let lastAt = before.lastIndex(of: "@") else { return ("", "") }
    let start = lastAt == before.startIndex ? lastAt : before.index(before: lastAt)
    let beforeTail = start == before.startIndex ? before : String(before[start...])
    let afterHead: String
    if let stop = after.firstIndex(where: { $0.isWhitespace }) {
      afterHead = String(after[..<stop])
    } else {
      afterHead = after
    }
    return (beforeTail, afterHead)
  }

  private func bareSlice(before: String, after: String) -> (before: String, after: String) {
    guard !before.isEmpty, before.last?.isWhitespace != true else { return ("", "") }
    let string = textView.textStorage.string as NSString
    let caret = min(textView.selectedRange.location, string.length)
    if insideCode(string as String, at: max(caret - 1, 0)) { return ("", "") }
    let afterHead = after.first.map(String.init) ?? ""
    var spaces = 0
    var index = before.endIndex
    while index > before.startIndex {
      let prev = before.index(before: index)
      if before[prev].isWhitespace {
        spaces += 1
        if spaces == 2 {
          return (String(before[prev...]), afterHead)
        }
      }
      index = prev
    }
    return (before, afterHead)
  }

  private func caretLine() -> (before: String, after: String, caret: Int) {
    let string = textView.textStorage.string as NSString
    let selected = textView.selectedRange
    let caret = min(selected.location, string.length)
    let selectionEnd = min(NSMaxRange(selected), string.length)
    let lineBreak = string.range(of: "\n", options: .backwards, range: NSRange(location: 0, length: caret))
    let lineStart = lineBreak.location == NSNotFound ? 0 : NSMaxRange(lineBreak)
    let rest = NSRange(location: selectionEnd, length: string.length - selectionEnd)
    let nextBreak = string.range(of: "\n", options: [], range: rest)
    let lineEnd = nextBreak.location == NSNotFound ? string.length : nextBreak.location

    return (
      string.substring(with: NSRange(location: lineStart, length: caret - lineStart)),
      string.substring(with: NSRange(location: selectionEnd, length: lineEnd - selectionEnd)),
      caret
    )
  }

  private static let atWord = try? NSRegularExpression(
    pattern: "(^|\\s)@((?:[^\\s@\\[\\]()]+(?: [^\\s@\\[\\]()]+){0,4} ?|[^\\s@\\[\\]()]+(?: [^\\s@\\[\\]()]+){5})?)$"
  )

  private static let slashWord = try? NSRegularExpression(pattern: "(^|\\s)/([A-Za-z0-9-]*)$")

  private func wordQuery(_ pattern: NSRegularExpression?, sigil: Character, in before: String) -> String? {
    guard let last = before.lastIndex(of: sigil) else { return nil }
    let start = last == before.startIndex ? last : before.index(before: last)
    let slice = start == before.startIndex ? before : String(before[start...])
    let range = NSRange(location: 0, length: (slice as NSString).length)
    guard let match = pattern?.firstMatch(in: slice, options: [], range: range) else { return nil }
    let query = match.range(at: 2)
    return query.location == NSNotFound ? "" : (slice as NSString).substring(with: query)
  }

  private func activeWord(_ before: String) -> OfferWord? {
    let slash = slashWord(before)
    if let query = wordQuery(Self.atWord, sigil: "@", in: before) {
      let string = textView.textStorage.string as NSString
      let caret = min(textView.selectedRange.location, string.length)
      let mark = max(caret - (query as NSString).length - 1, 0)
      if !insideCode(string as String, at: mark) {
        if let slash, query.contains(" "), offerNewest?.sigil == OfferSigil.skill { return slash }
        return OfferWord(sigil: OfferSigil.mention, query: query)
      }
    }
    return slash
  }

  private func slashWord(_ before: String) -> OfferWord? {
    let atEnd = textView.selectedRange.location == textView.textStorage.length
    guard atEnd, let query = wordQuery(Self.slashWord, sigil: "/", in: before) else { return nil }
    let string = textView.textStorage.string as NSString
    let mark = max(string.length - (query as NSString).length - 1, 0)
    let ahead = string.substring(to: mark)
    guard !insideCode(string as String, at: mark) else { return nil }
    return OfferWord(sigil: OfferSigil.skill, query: query, leads: ahead.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
  }

  private static let fenceLine = try? NSRegularExpression(pattern: "^ {0,3}(`{3,}|~{3,})([^\\r\\n]*)\\r?$")

  private static let ticks = try? NSRegularExpression(pattern: "`+")

  private func fenceAfter(_ open: String?, _ line: String) -> String? {
    let words = line as NSString
    let range = NSRange(location: 0, length: words.length)
    guard let match = Self.fenceLine?.firstMatch(in: line, options: [], range: range) else { return open }
    let run = words.substring(with: match.range(at: 1))
    let tail = words.substring(with: match.range(at: 2))
    guard let open else { return run.hasPrefix("`") && tail.contains("`") ? nil : run }
    let closes = run.hasPrefix(open) && tail.allSatisfy { $0 == " " || $0 == "\t" }
    return closes ? nil : open
  }

  private func insideSpan(_ line: String, at offset: Int) -> Bool {
    let range = NSRange(location: 0, length: (line as NSString).length)
    var runs = (Self.ticks?.matches(in: line, options: [], range: range) ?? []).map(\.range)[...]
    while let opening = runs.popFirst() {
      guard let closing = runs.firstIndex(where: { $0.length == opening.length }) else { continue }
      if offset >= NSMaxRange(opening), offset < runs[closing].location { return true }
      runs = runs[(closing + 1)...]
    }
    return false
  }

  private func insideCode(_ text: String, at offset: Int) -> Bool {
    var open: String?
    var start = 0
    for line in text.components(separatedBy: "\n") {
      let end = start + (line as NSString).length
      if offset <= end {
        return open != nil || fenceAfter(nil, line) != nil || insideSpan(line, at: offset - start)
      }
      open = fenceAfter(open, line)
      start = end + 1
    }
    return false
  }

  private func treeFor(_ word: OfferWord) -> OfferTreeData? {
    let tree: OfferTreeData?
    if let newest = offerNewest, newest.sigil == word.sigil {
      tree = shown(newest, for: word)
    } else {
      tree = offerBares?.tree(for: word.sigil).map { shown($0, for: word) }
    }
    return tree?.blank == true ? nil : tree
  }

  private func shown(_ tree: OfferTreeData, for word: OfferWord) -> OfferTreeData {
    word.leads ? tree : tree.pastFirstWord()
  }

  private func followOffer(before: String, selected: Bool, typed: Bool = false) {
    let typedWord = selected ? nil : activeWord(before)
    if typed || keying, !keyTimed, typedWord?.sigil == OfferSigil.mention, typedWord?.query == "" {
      keyTimed = true
      offerList.beginOpening()
    } else if typedWord?.sigil != OfferSigil.mention {
      offerList.cancelOpening()
    }
    guard offerBares != nil else { return }
    let was = offerWord
    let word = typedWord.flatMap { offerBares?.tree(for: $0.sigil) == nil ? nil : $0 }
    offerWord = word
    if let held = offerHeld, held.word != word { offerHeld = nil }
    guard let word else {
      offerLetGo = false
      offerFoundNothing = false
      offerHeld = nil
      offerList.hide()
      return
    }
    if let was, was.sigil != word.sigil {
      offerLetGo = false
      offerFoundNothing = false
      if offerList.shown {
        if let tree = treeFor(word) {
          offerList.model.tree = tree
          offerList.model.chosen = nil
        } else {
          offerList.hide()
        }
      }
    }
    guard textView.isFirstResponder, !offerLetGo, !offerFoundNothing, !offerList.shown, let tree = treeFor(word) else { return }
    offerList.model.tree = tree
    offerList.model.chosen = nil
    offerList.show(over: self)
  }

  func takeOffer(_ json: String?) {
    let tree = readOfferTree(json)
    offerNewest = tree
    guard offerBares != nil else { return }
    guard let tree else {
      if offerWord != nil { offerFoundNothing = true }
      offerHeld = nil
      offerList.hide()
      return
    }
    if let word = offerWord, word.sigil != tree.sigil, let again = activeWord(caretLine().before), again.sigil == tree.sigil {
      offerWord = again
      offerLetGo = false
      offerFoundNothing = false
      offerHeld = nil
    }
    guard let word = offerWord, word.sigil == tree.sigil else { return }
    let standing = shown(tree, for: word)
    if standing.blank {
      offerFoundNothing = true
      offerHeld = nil
      offerList.hide()
      return
    }
    if offerList.model.tree != standing {
      offerList.model.tree = standing
      offerList.model.chosen = nil
    }
    offerFoundNothing = false
    if textView.isFirstResponder, !offerList.shown, !offerLetGo { offerList.show(over: self) }
    releaseHeld()
  }

  func takeOfferBare(_ json: String?) {
    let bares = readOfferBares(json)
    let first = offerBares == nil && bares != nil
    let arrived = bares.map { now in
      (offerBares?.mention == nil && now.mention != nil) || (offerBares?.skill == nil && now.skill != nil)
    } ?? false
    offerBares = bares
    if let bares, arrived, textView.isFirstResponder {
      if first { offerList.prepare() }
      let sigil = activeWord(caretLine().before)?.sigil ?? OfferSigil.mention
      if offerList.model.tree == nil { offerList.model.tree = bares.tree(for: sigil) ?? bares.mention ?? bares.skill }
      followOffer(before: caretLine().before, selected: textView.selectedRange.length > 0)
    } else if bares == nil {
      offerList.hide()
    }
  }

  private var offerCurrent: OfferTreeData? {
    guard let tree = offerNewest, let word = offerWord, tree.sigil == word.sigil, tree.query == word.query else { return nil }
    return tree
  }

  private func offerPress(group: Int, row: Int) {
    guard let shown = offerList.model.tree, group < shown.groups.count, row < shown.groups[group].rows.count else { return }
    let id = shown.groups[group].rows[row].id
    guard let current = offerCurrent, let place = current.find(id) else {
      offerHeld = offerWord.map { (.pick(id), $0) }
      return
    }
    onOffer(["kind": "pick", "sigil": current.sigil, "query": current.query, "group": place.group, "id": id])
  }

  private func offerPressBack() {
    guard let current = offerCurrent else {
      offerHeld = offerWord.map { (.back, $0) }
      return
    }
    onOffer(["kind": "back", "sigil": current.sigil, "query": current.query])
  }

  private func releaseHeld() {
    guard let held = offerHeld, let current = offerCurrent, held.word == offerWord else { return }
    offerHeld = nil
    switch held.act {
    case .pick(let id):
      guard let place = current.find(id) else { return }
      onOffer(["kind": "pick", "sigil": current.sigil, "query": current.query, "group": place.group, "id": id])
    case .back:
      onOffer(["kind": "back", "sigil": current.sigil, "query": current.query])
    }
  }

  func offerKey(_ key: String) {
    let model = offerList.model
    guard let tree = model.tree else { return }
    let count = tree.rowCount
    guard count > 0 else { return }
    switch key {
    case "down":
      model.chosen = model.chosen.map { ($0 + 1) % count } ?? 0
    case "up":
      model.chosen = model.chosen.map { ($0 + count - 1) % count } ?? count - 1
    case "pick":
      guard let chosen = model.chosen, let place = tree.place(chosen) else { return }
      offerPress(group: place.group, row: place.row)
    default:
      return
    }
  }

  func pasted(from board: UIPasteboard) -> Bool {
    guard let plan = pastePlan(pastedItems(board)) else { return false }

    if !plan.words.isEmpty { textView.insertText(plan.words) }
    guard pastesPictures else { return true }

    newestPaste += 1
    pastes[newestPaste] = keepingPictures(pastedProviders(plan, from: board))
    onPastePictures(["paste": newestPaste, "pasted": plan.pictures.count + plan.paths])
    return true
  }

  func pastedPictures(_ paste: Int) async -> [String] {
    await pastes.removeValue(forKey: paste)?.value ?? []
  }

  func copySelection() {
    let selected = textView.selectedRange
    guard selected.length > 0 else { return }
    UIPasteboard.general.string = markdown(of: heldRuns(in: selected))
  }

  func heardWords() -> String {
    heldRuns().map { run in
      switch run {
      case .words(let text): return text
      case .pill(let pill): return pill.heard
      }
    }.joined()
  }

  private func drawLook() {
    textView.textColor = look.text
    textView.tintColor = look.tint
    placeholderLabel.textColor = look.placeholder
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    let width = bounds.width
    guard width > 0 else { return }
    let line = ceil(bodyFont().lineHeight)
    let most = line * CGFloat(maxLines)
    let length = textView.textStorage.length

    if textView.isScrollEnabled, let measured, measured.width == width, length >= measured.minLength {
      if textView.frame != bounds { textView.frame = bounds }
      let placeholderFrame = CGRect(x: 0, y: 0, width: width, height: line)
      if placeholderLabel.frame != placeholderFrame { placeholderLabel.frame = placeholderFrame }
      if needsReveal {
        needsReveal = false
        if textView.isFirstResponder { textView.scrollRangeToVisible(textView.selectedRange) }
      }
      return
    }

    let natural = ceil(textView.sizeThatFits(CGSize(width: width, height: .greatestFiniteMagnitude)).height)
    let height = max(line, min(natural, most))
    let scrolls = natural > most
    if scrolls {
      let excessLines = Int(floor((natural - most) / max(line, 1)))
      let safeMin = max(1, length - excessLines)
      let kept = measured?.width == width ? min(measured!.minLength, safeMin) : safeMin
      measured = (kept, width)
    } else {
      measured = nil
    }
    if textView.frame != bounds { textView.frame = bounds }
    let placeholderFrame = CGRect(x: 0, y: 0, width: width, height: line)
    if placeholderLabel.frame != placeholderFrame { placeholderLabel.frame = placeholderFrame }

    if textView.isScrollEnabled != scrolls {
      textView.isScrollEnabled = scrolls
    }

    if !scrolls, textView.contentOffset != .zero {
      textView.contentOffset = .zero
    }

    if scrolls, textView.isFirstResponder {
      needsReveal = false
      textView.scrollRangeToVisible(textView.selectedRange)
    } else {
      needsReveal = false
    }

    let widthMoved = toldWidth.map { abs($0 - width) >= heightStep } ?? true
    toldWidth = width
    if let target = heightMotion.target, abs(target - height) < heightStep, !widthMoved || !heightMotion.moving {
      updateBareOfferBar()
      return
    }
    if widthMoved || window == nil {
      heightMotion.jump(to: height)
    } else {
      heightMotion.move(to: height)
    }
    updateBareOfferBar()
  }
}

private enum ReplayMark {
  static let noCapture = "ph-no-capture"
  static let noMask = "ph-no-mask"
}
