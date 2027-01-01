import AVFoundation
import AVKit
import ExpoModulesCore
import ImageIO
import SDWebImage
import UIKit
import VespinPlaybackAudio

struct MediaRecord: Record {
  @Field var address: String = ""
  @Field var kind: String = MediaKind.reading.rawValue
  @Field var file: String? = nil
  @Field var headers: [String: String]? = nil
  @Field var generation: Int = 0
  @Field var label: String = ""
  @Field var detail: String? = nil
  @Field var width: Double? = nil
  @Field var height: Double? = nil
  @Field var elsewhere: Bool = false
}

enum MediaKind: String {
  case reading
  case picture
  case video
  case audio
  case file
  case unread
  case diagram
}

struct MediaRun: Equatable {
  let source: String
  let address: String
  let alt: String

  init(_ media: [String: Any]) {
    source = media["source"] as? String ?? ""
    address = media["address"] as? String ?? ""
    alt = media["alt"] as? String ?? ""
  }
}

struct Media: Equatable {
  let kind: MediaKind
  let file: URL?
  let headers: [String: String]
  let generation: Int
  let label: String
  let detail: String?
  let natural: CGSize?
  let elsewhere: Bool

  init(_ record: MediaRecord) {
    kind = MediaKind(rawValue: record.kind) ?? .reading
    file = record.file.flatMap { URL(string: $0) }
    headers = record.headers ?? [:]
    generation = record.generation
    label = record.label
    detail = record.detail
    natural = record.width.flatMap { width in record.height.map { CGSize(width: width, height: $0) } }
    elsewhere = record.elsewhere
  }

  init(kind: MediaKind) {
    self.kind = kind
    file = nil
    headers = [:]
    generation = 0
    label = ""
    detail = nil
    natural = nil
    elsewhere = false
  }

  var diagram: Bool {
    kind == .diagram || (kind == .reading && detail != nil)
  }

  func asset(_ file: URL) -> AVURLAsset {
    headers.isEmpty ? AVURLAsset(url: file) : AVURLAsset(url: file, options: ["AVURLAssetHTTPHeaderFieldsKey": headers])
  }
}

enum MediaSpace {
  static let mostWidth: CGFloat = 280
  static let mostHeight: CGFloat = 360
  static let unsizedAspect: CGFloat = 16 / 9
  static let stripHeight: CGFloat = 52
  static let radius: CGFloat = 10
  static let gap: CGFloat = 6
  static let padding: CGFloat = 12
  static let playSize: CGFloat = 44
  static let nearScreens: CGFloat = 1
}

enum DiagramSpace {
  static let headGap: CGFloat = 6
  static let codePadding: CGFloat = 12

  static func headFont() -> UIFont { .preferredFont(forTextStyle: .subheadline) }
  static func codeFont() -> UIFont {
    UIFontMetrics(forTextStyle: .footnote).scaledFont(for: .monospacedSystemFont(ofSize: 13, weight: .regular))
  }

  static func headHeight() -> CGFloat { ceil(headFont().lineHeight) + headGap }

  static func codeHeight(_ code: String, width: CGFloat) -> CGFloat {
    let inner = max(1, width - codePadding * 2)
    let bounds = (code as NSString).boundingRect(
      with: CGSize(width: inner, height: .greatestFiniteMagnitude),
      options: [.usesLineFragmentOrigin, .usesFontLeading],
      attributes: [.font: codeFont()],
      context: nil
    )
    return ceil(bounds.height) + codePadding * 2
  }
}

func mediaFrame(_ kind: MediaKind, natural: CGSize?, width: CGFloat) -> CGSize {
  if kind == .diagram, let natural, natural.width > 0, natural.height > 0 {
    let shown = min(natural.width, width)
    return CGSize(width: shown.rounded(), height: (shown * natural.height / natural.width).rounded())
  }

  if kind == .audio || kind == .file {
    return CGSize(width: min(MediaSpace.mostWidth, width), height: MediaSpace.stripHeight)
  }

  guard let natural, natural.width > 0, natural.height > 0 else {
    let shown = min(MediaSpace.mostWidth, width)
    return CGSize(width: shown, height: (shown / MediaSpace.unsizedAspect).rounded())
  }

  let aspect = natural.width / natural.height
  let shown = min(natural.width, MediaSpace.mostWidth, MediaSpace.mostHeight * aspect, width)
  return CGSize(width: shown.rounded(), height: (shown / aspect).rounded())
}

final class MediaShelf {
  private(set) var held: [String: Media] = [:]
  private(set) var sizes: [String: CGSize] = [:]
  private let views = NSHashTable<MediaView>.weakObjects()
  private(set) var showingCode: Set<String> = []
  var relay: ((String) -> Void)?
  var elsewhere: ((String) -> Void)?
  var failed: ((String, Int) -> Void)?

  func media(_ address: String) -> Media {
    held[address] ?? Media(kind: .reading)
  }

  func size(_ address: String) -> CGSize? {
    sizes[address]
  }

  func watch(_ view: MediaView) {
    views.add(view)
  }

  func shownViews() -> [UIView] {
    views.allObjects
  }

  func opensAtRest(_ address: String) -> Bool {
    let media = media(address)
    return (media.kind == .picture || media.kind == .file) && media.file != nil
  }

  func height(of address: String, width: CGFloat) -> CGFloat {
    let media = media(address)

    guard media.diagram else { return mediaFrame(media.kind, natural: sizes[address], width: width).height }

    let code = media.detail ?? ""
    let body = media.kind == .diagram && (media.file == nil || showingCode.contains(address))
      ? DiagramSpace.codeHeight(code, width: width)
      : mediaFrame(media.kind, natural: sizes[address], width: width).height
    return DiagramSpace.headHeight() + body
  }

  func toggleCode(_ address: String) {
    if showingCode.contains(address) { showingCode.remove(address) } else { showingCode.insert(address) }
    redraw(address)
    relay?(address)
  }

  func take(_ records: [MediaRecord]) {
    for record in records {
      let media = Media(record)
      guard held[record.address] != media else { continue }
      let before = held[record.address]?.kind ?? .reading
      held[record.address] = media
      if let natural = media.natural { sizes[record.address] = natural }
      redraw(record.address)
      if media.kind != before { relay?(record.address) }
      readSize(of: record.address, media)
    }
  }

  func reckonNear() {
    for view in views.allObjects { view.reckonNear() }
  }

  private func redraw(_ address: String) {
    for view in views.allObjects where view.run.address == address {
      view.draw(media(address), size: sizes[address], code: showingCode.contains(address))
    }
  }

  private func readSize(of address: String, _ media: Media) {
    guard let file = media.file, media.kind == .video || (media.kind == .picture && file.isFileURL) else { return }

    let landed: (CGSize?) -> Void = { [weak self] size in
      DispatchQueue.main.async {
        guard let self, let size, self.held[address] == media, self.sizes[address] != size else { return }
        self.sizes[address] = size
        self.redraw(address)
        self.relay?(address)
      }
    }

    if media.kind == .picture {
      DispatchQueue.global(qos: .userInitiated).async { landed(pictureSize(file)) }
      return
    }

    let asset = media.asset(file)
    Task.detached(priority: .userInitiated) { landed(await videoSize(asset)) }
  }
}

private func pictureSize(_ file: URL) -> CGSize? {
  guard let source = CGImageSourceCreateWithURL(file as CFURL, nil),
    let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
    let width = properties[kCGImagePropertyPixelWidth] as? CGFloat,
    let height = properties[kCGImagePropertyPixelHeight] as? CGFloat
  else { return nil }
  let orientation = properties[kCGImagePropertyOrientation] as? UInt32 ?? 1
  return orientation >= 5 ? CGSize(width: height, height: width) : CGSize(width: width, height: height)
}

private func videoSize(_ asset: AVURLAsset) async -> CGSize? {
  guard let track = try? await asset.loadTracks(withMediaType: .video).first,
    let loaded = try? await track.load(.naturalSize, .preferredTransform)
  else { return nil }
  let turned = loaded.0.applying(loaded.1)
  return CGSize(width: abs(turned.width), height: abs(turned.height))
}

private func decodedPicture(_ file: URL, most: CGFloat) -> UIImage? {
  guard let data = try? Data(contentsOf: file), let source = CGImageSourceCreateWithData(data as CFData, nil) else { return nil }
  let options: [CFString: Any] = [
    kCGImageSourceCreateThumbnailFromImageAlways: true,
    kCGImageSourceCreateThumbnailWithTransform: true,
    kCGImageSourceThumbnailMaxPixelSize: max(1, most),
  ]
  guard let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary) else { return nil }
  return UIImage(cgImage: image)
}

final class MediaAttachment: NSTextAttachment {
  let run: MediaRun
  let look: Look
  weak var shelf: MediaShelf?

  init(run: MediaRun, look: Look, shelf: MediaShelf) {
    self.run = run
    self.look = look
    self.shelf = shelf
    super.init(data: nil, ofType: nil)
    accessibilityLabel = run.alt.isEmpty ? "Picture" : run.alt
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) {
    fatalError("A picture is never decoded.")
  }

  override func viewProvider(
    for parentView: UIView?,
    location: any NSTextLocation,
    textContainer: NSTextContainer?
  ) -> NSTextAttachmentViewProvider? {
    let provider = MediaViewProvider(
      textAttachment: self,
      parentView: parentView,
      textLayoutManager: textContainer?.textLayoutManager,
      location: location
    )
    provider.tracksTextAttachmentViewBounds = true
    return provider
  }
}

final class MediaViewProvider: NSTextAttachmentViewProvider {
  override func loadView() {
    guard let attachment = textAttachment as? MediaAttachment, let shelf = attachment.shelf else { return }
    let shown = MediaView(run: attachment.run, look: attachment.look, shelf: shelf)
    shelf.watch(shown)
    let address = attachment.run.address
    shown.draw(shelf.media(address), size: shelf.size(address), code: shelf.showingCode.contains(address))
    view = shown
  }

  override func attachmentBounds(
    for attributes: [NSAttributedString.Key: Any],
    location: any NSTextLocation,
    textContainer: NSTextContainer?,
    proposedLineFragment: CGRect,
    position: CGPoint
  ) -> CGRect {
    guard let attachment = textAttachment as? MediaAttachment else { return .zero }
    let width = max(proposedLineFragment.width - 1, 1)
    let height = attachment.shelf?.height(of: attachment.run.address, width: width)
      ?? mediaFrame(.reading, natural: nil, width: width).height
    let font = attributes[.font] as? UIFont ?? bodyFont()
    return CGRect(x: 0, y: font.descender, width: width, height: height + MediaSpace.gap)
  }
}

private final class FullScreenVideo: AVPlayerViewController {
  var audio: PlaybackAudio?
}

final class MediaView: UIView {
  let run: MediaRun
  private let look: Look
  private weak var shelf: MediaShelf?
  private let box = UIView()
  private let head = UILabel()
  private var toggle: UIButton?
  private let code = UILabel()
  private var showingCode = false
  private let picture = UIImageView()
  private let spinner = UIActivityIndicatorView(style: .medium)
  private let words = UILabel()
  private let detail = UILabel()
  private var play: UIButton?
  private var media = Media(kind: .reading)
  private var size: CGSize?
  private var player: AVPlayer?
  private var audio: PlaybackAudio?

  var near = false {
    didSet {
      guard near != oldValue else { return }
      near ? drawPicture() : letPictureGo()
    }
  }

  init(run: MediaRun, look: Look, shelf: MediaShelf) {
    self.run = run
    self.look = look
    self.shelf = shelf
    super.init(frame: .zero)
    head.font = DiagramSpace.headFont()
    head.adjustsFontForContentSizeCategory = true
    head.textColor = look.placeholder
    head.isAccessibilityElement = false
    code.font = DiagramSpace.codeFont()
    code.textColor = look.text
    code.numberOfLines = 0
    addSubview(head)
    box.backgroundColor = look.pillFill
    box.layer.cornerRadius = MediaSpace.radius
    box.layer.cornerCurve = .continuous
    box.clipsToBounds = true
    picture.contentMode = .scaleAspectFill
    picture.clipsToBounds = true
    words.font = .preferredFont(forTextStyle: .subheadline)
    words.adjustsFontForContentSizeCategory = true
    words.textColor = look.text
    words.numberOfLines = 1
    detail.font = .preferredFont(forTextStyle: .footnote)
    detail.adjustsFontForContentSizeCategory = true
    detail.textColor = look.placeholder
    spinner.hidesWhenStopped = true
    addSubview(box)
    box.addSubview(picture)
    box.addSubview(spinner)
    box.addSubview(words)
    box.addSubview(detail)
    box.addSubview(code)
    isAccessibilityElement = true
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) {
    fatalError("A picture is never decoded.")
  }

  override func accessibilityActivate() -> Bool {
    guard media.kind == .video || media.kind == .audio else { return false }
    playMedia()
    return true
  }

  func reckonNear() {
    guard let window else {
      near = false
      return
    }
    let reach = window.bounds.insetBy(dx: 0, dy: -window.bounds.height * MediaSpace.nearScreens)
    near = convert(bounds, to: window).intersects(reach)
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    reckonNear()
  }

  func draw(_ media: Media, size: CGSize?, code showing: Bool) {
    let changed = media != self.media
    let resized = size != self.size
    self.media = media
    self.size = size
    showingCode = showing
    accessibilityLabel = heard()
    accessibilityTraits = traits()
    isUserInteractionEnabled = media.kind == .video || media.kind == .audio || media.kind == .diagram
    head.text = media.diagram ? media.label : nil
    code.text = media.diagram ? media.detail : nil
    accessibilityCustomActions = media.kind == .diagram && media.file != nil
      ? [UIAccessibilityCustomAction(name: showing ? "Show diagram" : "Show code") { [weak self] _ in self?.toggleCode(); return true }]
      : nil
    layToggle()
    if media.kind == .reading { spinner.startAnimating() } else { spinner.stopAnimating() }
    words.text = media.kind == .unread ? failedWords() : media.label
    detail.text = media.detail
    layPlay()

    if changed {
      letPictureGo()
      letPlayerGo()
    }

    if (changed || resized) && near { drawPicture() }

    setNeedsLayout()
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    let width = bounds.width
    guard width > 0 else { return }
    let top = media.diagram ? DiagramSpace.headHeight() : 0
    let asCode = media.kind == .diagram && (media.file == nil || showingCode)
    let frame = asCode
      ? CGSize(width: width, height: DiagramSpace.codeHeight(code.text ?? "", width: width))
      : mediaFrame(media.kind, natural: size, width: width)
    head.frame = CGRect(x: 0, y: 0, width: width, height: max(0, top - DiagramSpace.headGap))
    box.frame = CGRect(origin: CGPoint(x: 0, y: top), size: frame)
    box.backgroundColor = media.kind == .diagram && !asCode ? .clear : look.pillFill
    picture.frame = box.bounds
    picture.contentMode = media.diagram ? .scaleAspectFit : .scaleAspectFill
    picture.isHidden = asCode
    code.isHidden = !asCode
    code.frame = box.bounds.insetBy(dx: DiagramSpace.codePadding, dy: DiagramSpace.codePadding)

    if let toggle {
      let fits = toggle.sizeThatFits(CGSize(width: width, height: head.frame.height))
      toggle.frame = CGRect(x: width - fits.width, y: 0, width: fits.width, height: head.frame.height)
    }
    spinner.center = CGPoint(x: box.bounds.midX, y: box.bounds.midY)
    let strip = media.kind == .audio || media.kind == .file
    let lead = MediaSpace.padding + (strip && play != nil ? MediaSpace.playSize : 0)
    let wordsWidth = max(0, box.bounds.width - lead - MediaSpace.padding)

    if strip {
      let line = words.font.lineHeight
      let below = detail.text == nil ? 0 : detail.font.lineHeight
      let top = (box.bounds.height - line - below) / 2
      words.textAlignment = .natural
      words.frame = CGRect(x: lead, y: top, width: wordsWidth, height: line)
      detail.frame = CGRect(x: lead, y: top + line, width: wordsWidth, height: below)
    } else {
      words.frame = CGRect(x: MediaSpace.padding, y: 0, width: box.bounds.width - MediaSpace.padding * 2, height: box.bounds.height)
      words.textAlignment = .center
    }

    words.isHidden = !(strip || media.kind == .unread)
    detail.isHidden = !strip

    reckonNear()

    if let play {
      let side = MediaSpace.playSize
      play.frame = strip
        ? CGRect(x: MediaSpace.padding / 2, y: (box.bounds.height - side) / 2, width: side, height: side)
        : CGRect(x: box.bounds.midX - side / 2, y: box.bounds.midY - side / 2, width: side, height: side)
    }
  }

  private func heard() -> String {
    let named = run.alt.isEmpty ? nil : run.alt

    switch media.kind {
    case .video, .audio: return named ?? media.label
    case .file: return [named ?? media.label, media.detail].compactMap { $0 }.joined(separator: ", ")
    case .unread: return failedWords()
    case .diagram: return diagramHeard()
    case .reading: return media.diagram ? diagramHeard() : named ?? "Picture"
    case .picture: return named ?? "Picture"
    }
  }

  private func layToggle() {
    guard media.kind == .diagram, media.file != nil else {
      toggle?.removeFromSuperview()
      toggle = nil
      return
    }

    let title = showingCode ? "Show diagram" : "Show code"

    if let toggle {
      toggle.configuration?.title = title
      return
    }

    var configuration = UIButton.Configuration.plain()
    configuration.title = title
    configuration.baseForegroundColor = look.text
    configuration.contentInsets = .zero
    configuration.titleTextAttributesTransformer = UIConfigurationTextAttributesTransformer { attributes in
      var shown = attributes
      shown.font = DiagramSpace.headFont().withWeight(.medium)
      return shown
    }
    let button = UIButton(configuration: configuration, primaryAction: UIAction { [weak self] _ in self?.toggleCode() })
    button.isAccessibilityElement = false
    addSubview(button)
    toggle = button
  }

  private func toggleCode() {
    shelf?.toggleCode(run.address)
  }

  private func traits() -> UIAccessibilityTraits {
    switch media.kind {
    case .video, .audio: return .button
    case .picture, .diagram, .reading: return .image
    case .file, .unread: return .staticText
    }
  }

  private func diagramHeard() -> String {
    let asCode = media.kind == .diagram && (media.file == nil || showingCode)
    return asCode ? [media.label, media.detail].compactMap { $0 }.joined(separator: ", ") : media.label
  }

  private func failedWords() -> String {
    "Couldn't load \(run.alt.isEmpty ? "this picture" : run.alt)."
  }

  private func layPlay() {
    let plays = media.kind == .video || media.kind == .audio

    guard plays else {
      play?.removeFromSuperview()
      play = nil
      return
    }

    guard play == nil else { return }
    var configuration = media.kind == .video ? UIButton.Configuration.glass() : UIButton.Configuration.plain()
    configuration.image = UIImage(systemName: "play.fill")
    configuration.baseForegroundColor = look.text
    let button = UIButton(configuration: configuration, primaryAction: UIAction { [weak self] _ in self?.playMedia() })
    button.accessibilityLabel = "Play"
    box.addSubview(button)
    play = button
  }

  private func drawPicture() {
    guard let file = media.file, media.kind == .picture || media.kind == .video || media.kind == .diagram else { return }
    let scale = window?.screen.scale ?? traitCollection.displayScale
    let frame = mediaFrame(media.kind, natural: size, width: bounds.width > 0 ? bounds.width : MediaSpace.mostWidth)
    let pixels = CGSize(width: frame.width * scale, height: frame.height * scale)
    let wanted = media

    if media.kind == .diagram {
      DispatchQueue.global(qos: .userInitiated).async { [weak self] in
        let image = decodedPicture(file, most: max(pixels.width, pixels.height))
        DispatchQueue.main.async {
          guard let self, self.media == wanted, self.near else { return }
          self.picture.image = image
        }
      }
      return
    }

    if media.kind == .picture {
      picture.sd_setImage(
        with: file,
        placeholderImage: nil,
        options: [.decodeFirstFrameOnly, .fromLoaderOnly],
        context: [.imageThumbnailPixelSize: pixels, .storeCacheType: SDImageCacheType.none.rawValue]
      )
      return
    }

    let generator = AVAssetImageGenerator(asset: media.asset(file))
    generator.appliesPreferredTrackTransform = true
    generator.maximumSize = pixels
    let sized = size
    generator.generateCGImageAsynchronously(for: .zero) { [weak self] image, _, _ in
      guard let image else { return }
      DispatchQueue.main.async {
        guard let self, self.media == wanted, self.size == sized, self.near else { return }
        self.picture.image = UIImage(cgImage: image)
      }
    }
  }

  private func letPictureGo() {
    picture.sd_cancelCurrentImageLoad()
    picture.image = nil
  }

  private func playMedia() {
    guard let file = media.file else { return }
    let wanted = media

    if media.kind == .audio, player != nil {
      playClip(file)
      return
    }

    Task { @MainActor [weak self] in
      var playable = true
      var unread = false
      do { playable = try await wanted.asset(file).load(.isPlayable) } catch { unread = true }
      guard let self, self.media == wanted else { return }

      if unread, !wanted.headers.isEmpty {
        self.shelf?.failed?(self.run.address, wanted.generation)
        return
      }

      guard playable else {
        if wanted.elsewhere { self.shelf?.elsewhere?(self.run.address) }
        return
      }

      wanted.kind == .audio ? self.playClip(file) : self.playFull(file)
    }
  }

  private func playClip(_ file: URL) {
    let held = player ?? AVPlayer(playerItem: AVPlayerItem(asset: media.asset(file)))

    if player == nil {
      player = held
      audio = PlaybackAudio(held)
      NotificationCenter.default.addObserver(
        self,
        selector: #selector(clipEnded(_:)),
        name: AVPlayerItem.didPlayToEndTimeNotification,
        object: held.currentItem
      )
    }

    let playing = held.timeControlStatus == .playing
    playing ? held.pause() : held.play()
    showPlaying(!playing)
  }

  private func playFull(_ file: URL) {
    guard let presenter = presentingController() else { return }
    let player = AVPlayer(playerItem: AVPlayerItem(asset: media.asset(file)))
    let controller = FullScreenVideo()
    controller.player = player
    controller.audio = PlaybackAudio(player)
    controller.view.accessibilityIdentifier = "ph-no-capture"
    presenter.present(controller, animated: true) { controller.player?.play() }
  }

  @objc private func clipEnded(_ notification: Notification) {
    let item = notification.object as? AVPlayerItem
    DispatchQueue.main.async { [weak self] in
      guard let self, let player = self.player, let item, item === player.currentItem else { return }
      player.seek(to: .zero)
      self.showPlaying(false)
    }
  }

  private func showPlaying(_ playing: Bool) {
    play?.configuration?.image = UIImage(systemName: playing ? "pause.fill" : "play.fill")
    play?.accessibilityLabel = playing ? "Pause" : "Play"
    accessibilityValue = playing ? "Playing" : nil
  }

  private func letPlayerGo() {
    player?.pause()
    player = nil
    audio = nil
    NotificationCenter.default.removeObserver(self, name: AVPlayerItem.didPlayToEndTimeNotification, object: nil)
    showPlaying(false)
  }

  private func presentingController() -> UIViewController? {
    var top = window?.rootViewController
    while let shown = top?.presentedViewController { top = shown }
    return top
  }
}
