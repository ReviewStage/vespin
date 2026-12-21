import AVFoundation
import ExpoModulesCore
import UIKit
import VisionKit

private let mostZoom: CGFloat = 4

private let doubleTapZoom: CGFloat = 2.5

private let barFadeSeconds: TimeInterval = 0.25

private let ancestorReach = 6

private func keyWindow() -> UIWindow? {
  let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
  let front = scenes.filter { $0.activationState == .foregroundActive }
  return front.flatMap(\.windows).first(where: \.isKeyWindow)
    ?? scenes.flatMap(\.windows).first(where: \.isKeyWindow)
}

private func topmost(_ window: UIWindow) -> UIViewController? {
  var top = window.rootViewController
  while let shown = top?.presentedViewController, !shown.isBeingDismissed { top = shown }
  return top
}

private func imageView(under view: UIView, covering place: CGRect, in window: UIWindow) -> UIImageView? {
  for child in view.subviews.reversed() where !child.isHidden {
    if let found = imageView(under: child, covering: place, in: window) { return found }
  }
  guard let drawn = view as? UIImageView, drawn.image != nil else { return nil }
  let frame = drawn.convert(drawn.bounds, to: window)
  let shared = frame.intersection(place)
  guard !shared.isNull, place.width > 0, place.height > 0 else { return nil }
  return shared.width * shared.height >= place.width * place.height / 2 ? drawn : nil
}

private func imageViews(under view: UIView, sized size: CGSize) -> [UIImageView] {
  let own = (view as? UIImageView).flatMap { drawn in
    drawn.image != nil && abs(drawn.bounds.width - size.width) < 1 && abs(drawn.bounds.height - size.height) < 1 ? drawn : nil
  }
  return (own.map { [$0] } ?? []) + view.subviews.filter { !$0.isHidden }.flatMap { imageViews(under: $0, sized: size) }
}

private func thumbnail(at place: CGRect, in window: UIWindow) -> UIImageView? {
  var node = window.hitTest(CGPoint(x: place.midX, y: place.midY), with: nil)
  for _ in 0..<ancestorReach {
    guard let view = node, !(view is UIWindow) else { break }
    if let found = imageView(under: view, covering: place, in: window) { return found }
    node = view.superview
  }
  let distance = { (drawn: UIImageView) -> CGFloat in
    let frame = drawn.convert(drawn.bounds, to: window)
    return hypot(frame.midX - place.midX, frame.midY - place.midY)
  }
  return imageViews(under: window, sized: place.size).min { distance($0) < distance($1) }
}

private let zoomSeconds: TimeInterval = 0.36

private let dragToClose: CGFloat = 110

private let flingToClose: CGFloat = 800

private func fitted(_ size: CGSize, in rect: CGRect) -> CGRect {
  guard size.width > 0, size.height > 0 else { return rect }
  let scale = min(rect.width / size.width, rect.height / size.height)
  let fit = CGSize(width: size.width * scale, height: size.height * scale)
  return CGRect(x: rect.midX - fit.width / 2, y: rect.midY - fit.height / 2, width: fit.width, height: fit.height)
}

private func bytes(at url: URL) async throws -> Data {
  if url.isFileURL || url.scheme == "data" { return try Data(contentsOf: url) }
  return try await URLSession.shared.data(from: url).0
}

private let pageGap: CGFloat = 20

private let captionPadding: CGFloat = 10

private let captionGap: CGFloat = 8

private let captionMostWidth: CGFloat = 560

private let scrubberHeight: CGFloat = 48

private let scrubberCompactHeight: CGFloat = 44

private let scrubberCompactBottomInset: CGFloat = 6

private let scrubberThumbHeight: CGFloat = 36

private let scrubberVerticalPadding: CGFloat = 6

private let scrubberInactiveWidth: CGFloat = 26

private let scrubberActiveWidth: CGFloat = 56

private let scrubberInactiveInset: CGFloat = 1

private let scrubberActiveInset: CGFloat = 8

private let scrubberCornerRadius: CGFloat = 4

private let scrubberBorderWidth: CGFloat = 1.5

private let scrubberSnapSeconds: TimeInterval = 0.2

private let titlePillHorizontalPadding: CGFloat = 16

private let titlePillVerticalPadding: CGFloat = 5

private let titlePillCompactVerticalPadding: CGFloat = 3

private let titlePillMinHeight: CGFloat = 36

private let titlePillCompactMinHeight: CGFloat = 32

private let topBarButtonSize: CGFloat = 44

private let topBarHorizontalInset: CGFloat = 16

private let topBarTopInset: CGFloat = 8

private let topBarCompactTopInset: CGFloat = 10

private let topBarItemGap: CGFloat = 12

private let decodedCacheBytes = 64 * 1024 * 1024

private let decodedCacheCount = 8

private let titleMarkGap: CGFloat = 8

private let videoBarHeight: CGFloat = 52

private let videoBarPadding: CGFloat = 8

private let videoBarGap: CGFloat = 6

private let videoTickSeconds: Double = 0.1

private let videoHeadersKey = "AVURLAssetHTTPHeaderFieldsKey"

private let emojiMarkEdgeWidth: CGFloat = 0.5

private let emojiMarkScale: CGFloat = 0.62

private func hexColor(_ hex: String) -> UIColor {
  let digits = hex.hasPrefix("#") ? String(hex.dropFirst()) : hex
  guard digits.count == 6 || digits.count == 8, let value = UInt64(digits, radix: 16) else {
    return UIColor(white: 0, alpha: 0)
  }
  let rgba = digits.count == 8 ? value : (value << 8) | 0xff
  return UIColor(
    red: CGFloat((rgba >> 24) & 0xff) / 255,
    green: CGFloat((rgba >> 16) & 0xff) / 255,
    blue: CGFloat((rgba >> 8) & 0xff) / 255,
    alpha: CGFloat(rgba & 0xff) / 255
  )
}

struct TitleMarkInk {
  let light: String
  let dark: String

  func color(for traits: UITraitCollection) -> UIColor {
    hexColor(traits.userInterfaceStyle == .dark ? dark : light)
  }
}

struct TitleMarkEmoji {
  let emoji: String
  let fill: String
  let fillDark: String
  let edge: String
}

struct TitleMark {
  let asset: String
  let ink: TitleMarkInk?
  let emoji: TitleMarkEmoji?
}

private func emojiMarkImage(_ face: TitleMarkEmoji, side: CGFloat, traits: UITraitCollection) -> UIImage {
  let dark = traits.userInterfaceStyle == .dark
  let fill = hexColor(dark ? face.fillDark : face.fill)
  let words = NSAttributedString(string: face.emoji, attributes: [.font: UIFont.systemFont(ofSize: side * emojiMarkScale)])
  let drawn = words.size()
  let image = UIGraphicsImageRenderer(size: CGSize(width: side, height: side)).image { _ in
    fill.setFill()
    UIBezierPath(ovalIn: CGRect(x: 0, y: 0, width: side, height: side)).fill()
    if !dark, !face.edge.isEmpty {
      hexColor(face.edge).setStroke()
      let ring = UIBezierPath(
        ovalIn: CGRect(x: 0, y: 0, width: side, height: side).insetBy(dx: emojiMarkEdgeWidth / 2, dy: emojiMarkEdgeWidth / 2)
      )
      ring.lineWidth = emojiMarkEdgeWidth
      ring.stroke()
    }
    words.draw(at: CGPoint(x: (side - drawn.width) / 2, y: (side - drawn.height) / 2))
  }
  return image.withRenderingMode(.alwaysOriginal)
}

private func titleMarkImage(_ mark: TitleMark, side: CGFloat, traits: UITraitCollection) -> UIImage? {
  if let emoji = mark.emoji {
    return emojiMarkImage(emoji, side: side, traits: traits)
  }
  guard let found = UIImage(named: mark.asset, in: nil, compatibleWith: traits) else { return nil }
  guard let ink = mark.ink else { return found }
  return found.withTintColor(ink.color(for: traits), renderingMode: .alwaysOriginal)
}

enum ViewedKind: String {
  case picture
  case video
}

enum EntryKind {
  case picture
  case video(headers: [String: String])
}

struct PictureEntry {
  let kind: EntryKind
  let source: URL
  let place: CGRect
  let title: String
  let subtitle: String?
  let caption: String?
  let mark: TitleMark?
  let first: UIImage?

  var isVideo: Bool {
    if case .video = kind { return true }
    return false
  }
}

protocol ViewerPage: UIViewController {
  var entry: PictureEntry { get }
  var index: Int { get }
  var zoomedIn: Bool { get }
  var image: UIImage? { get }
  func pictureFrame(in space: UIView) -> CGRect?
  func hidePicture(_ hidden: Bool)
  func setChromeHidden(_ hidden: Bool)
  func carry(_ transform: CGAffineTransform)
}

private func videoAsset(_ entry: PictureEntry) -> AVURLAsset {
  guard case let .video(headers) = entry.kind, !headers.isEmpty else { return AVURLAsset(url: entry.source) }
  return AVURLAsset(url: entry.source, options: [videoHeadersKey: headers])
}

private func posterImage(of asset: AVAsset, most: CGSize?) async -> UIImage? {
  let generator = AVAssetImageGenerator(asset: asset)
  generator.appliesPreferredTrackTransform = true
  if let most { generator.maximumSize = most }
  do {
    return UIImage(cgImage: try await generator.image(at: .zero).image)
  } catch {
    NSLog("The picture viewer could not read a video's first frame.")
    return nil
  }
}

private func clockText(_ seconds: Double) -> String {
  let whole = seconds.isFinite ? max(0, Int(seconds.rounded(.down))) : 0
  let hours = whole / 3600
  let minutes = (whole % 3600) / 60
  let rest = whole % 60
  return hours > 0
    ? String(format: "%d:%02d:%02d", hours, minutes, rest)
    : String(format: "%d:%02d", minutes, rest)
}

private var viewerTookAudio = false

private func playsAloud(_ player: AVPlayer) {
  let session = AVAudioSession.sharedInstance()
  guard !player.isMuted, session.category != .playAndRecord else { return }
  do {
    try session.setCategory(.playback, mode: .moviePlayback)
    try session.setActive(true)
    viewerTookAudio = true
  } catch {
    NSLog("The picture viewer could not set the audio session for a video.")
  }
}

private func releasesAudio() {
  guard viewerTookAudio else { return }
  viewerTookAudio = false
  do {
    try AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
  } catch {
    NSLog("The picture viewer could not hand the audio session back.")
  }
}

private final class PlayerView: UIView {
  override class var layerClass: AnyClass { AVPlayerLayer.self }

  var playerLayer: AVPlayerLayer? { layer as? AVPlayerLayer }
}

final class VideoPage: UIViewController, ViewerPage {
  let entry: PictureEntry
  let index: Int
  let player: AVPlayer
  private let asset: AVURLAsset
  private let stage = UIView()
  private let posterView = UIImageView()
  private let playerView = PlayerView()
  private let tap = UITapGestureRecognizer()
  private let unplayableLabel = UILabel()
  private let onTap: () -> Void
  private let onDecoded: ((UIImage) -> Void)?
  private let muted: () -> Bool
  private var ended: NSObjectProtocol?
  private var backgrounded: NSObjectProtocol?
  private var statusObservation: NSKeyValueObservation?
  private var playsOnAppear = true

  init(entry: PictureEntry, index: Int, initial: UIImage?, muted: @escaping () -> Bool, onTap: @escaping () -> Void, onDecoded: ((UIImage) -> Void)?) {
    self.entry = entry
    self.index = index
    self.onTap = onTap
    self.onDecoded = onDecoded
    self.muted = muted
    asset = videoAsset(entry)
    player = AVPlayer(playerItem: AVPlayerItem(asset: asset))
    player.actionAtItemEnd = .pause
    super.init(nibName: nil, bundle: nil)
    posterView.image = initial
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { fatalError("init(coder:) is not used") }

  deinit {
    player.pause()
    if let ended { NotificationCenter.default.removeObserver(ended) }
    if let backgrounded { NotificationCenter.default.removeObserver(backgrounded) }
  }

  var zoomedIn: Bool { false }

  var image: UIImage? { posterView.image }

  func pictureFrame(in space: UIView) -> CGRect? {
    let size = posterView.image?.size ?? player.currentItem?.presentationSize ?? .zero
    guard size.width > 0, size.height > 0 else { return nil }
    return stage.convert(fitted(size, in: stage.bounds), to: space)
  }

  func hidePicture(_ hidden: Bool) { stage.isHidden = hidden }

  func setChromeHidden(_ hidden: Bool) {}

  func carry(_ transform: CGAffineTransform) { stage.transform = transform }

  override func viewDidLoad() {
    super.viewDidLoad()
    view.backgroundColor = .clear

    stage.frame = view.bounds
    stage.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    view.addSubview(stage)

    posterView.contentMode = .scaleAspectFit
    posterView.frame = stage.bounds
    posterView.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    stage.addSubview(posterView)

    playerView.frame = stage.bounds
    playerView.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    playerView.playerLayer?.player = player
    playerView.playerLayer?.videoGravity = .resizeAspect
    playerView.isAccessibilityElement = true
    playerView.accessibilityTraits = .startsMediaSession
    playerView.accessibilityIdentifier = "picture-viewer-video"
    playerView.accessibilityLabel = entry.title
    stage.addSubview(playerView)

    unplayableLabel.text = "This video can't play here."
    unplayableLabel.font = .preferredFont(forTextStyle: .body)
    unplayableLabel.adjustsFontForContentSizeCategory = true
    unplayableLabel.textColor = .secondaryLabel
    unplayableLabel.textAlignment = .center
    unplayableLabel.numberOfLines = 0
    unplayableLabel.isHidden = true
    unplayableLabel.accessibilityIdentifier = "picture-viewer-video-unplayable"
    unplayableLabel.translatesAutoresizingMaskIntoConstraints = false
    view.addSubview(unplayableLabel)
    NSLayoutConstraint.activate([
      unplayableLabel.centerYAnchor.constraint(equalTo: view.centerYAnchor),
      unplayableLabel.leadingAnchor.constraint(equalTo: view.layoutMarginsGuide.leadingAnchor),
      unplayableLabel.trailingAnchor.constraint(equalTo: view.layoutMarginsGuide.trailingAnchor),
    ])

    statusObservation = player.currentItem?.observe(\.status, options: [.initial, .new]) { [weak self] item, _ in
      let failed = item.status == .failed
      DispatchQueue.main.async { self?.unplayableLabel.isHidden = !failed }
    }

    tap.addTarget(self, action: #selector(tapped))
    view.addGestureRecognizer(tap)

    ended = NotificationCenter.default.addObserver(
      forName: AVPlayerItem.didPlayToEndTimeNotification,
      object: player.currentItem,
      queue: .main
    ) { [weak self] _ in
      self?.player.seek(to: .zero)
    }

    backgrounded = NotificationCenter.default.addObserver(
      forName: UIApplication.didEnterBackgroundNotification,
      object: nil,
      queue: .main
    ) { [weak self] _ in
      self?.player.pause()
    }

    readPoster()
  }

  override func viewDidAppear(_ animated: Bool) {
    super.viewDidAppear(animated)
    player.isMuted = muted()
    guard playsOnAppear else { return }
    playsAloud(player)
    player.play()
  }

  override func viewWillDisappear(_ animated: Bool) {
    super.viewWillDisappear(animated)
    playsOnAppear = player.timeControlStatus != .paused
    player.pause()
  }

  private func readPoster() {
    guard posterView.image == nil else { return }
    Task { [weak self, asset] in
      guard let poster = await posterImage(of: asset, most: nil), let self else { return }
      posterView.image = poster
      onDecoded?(poster)
    }
  }

  @objc private func tapped() { onTap() }
}

private final class VideoControls: UIVisualEffectView {
  private let playButton = UIButton(configuration: .plain())
  private let muteButton = UIButton(configuration: .plain())
  private let slider = UISlider()
  private let elapsedLabel = UILabel()
  private let remainingLabel = UILabel()
  private var player: AVPlayer?
  private var timeObserver: Any?
  private var playingObservation: NSKeyValueObservation?
  private var resumesAfterSeek = false
  var onMute: ((Bool) -> Void)?

  init() {
    super.init(effect: UIGlassEffect(style: .regular))
    translatesAutoresizingMaskIntoConstraints = false
    cornerConfiguration = .capsule()
    accessibilityIdentifier = "picture-viewer-video-controls"

    playButton.configuration?.baseForegroundColor = .label
    playButton.accessibilityIdentifier = "picture-viewer-play"
    playButton.addAction(UIAction { [weak self] _ in self?.togglePlaying() }, for: .primaryActionTriggered)

    muteButton.configuration?.baseForegroundColor = .label
    muteButton.accessibilityIdentifier = "picture-viewer-mute"
    muteButton.addAction(UIAction { [weak self] _ in self?.toggleMuted() }, for: .primaryActionTriggered)

    for label in [elapsedLabel, remainingLabel] {
      label.font = .monospacedDigitSystemFont(ofSize: UIFont.preferredFont(forTextStyle: .footnote).pointSize, weight: .medium)
      label.textColor = .label
      label.isAccessibilityElement = false
      label.setContentCompressionResistancePriority(.required, for: .horizontal)
      label.setContentHuggingPriority(.required, for: .horizontal)
    }

    slider.minimumValue = 0
    slider.isContinuous = true
    slider.accessibilityIdentifier = "picture-viewer-video-position"
    slider.accessibilityLabel = "Playback position"
    slider.addTarget(self, action: #selector(seekBegan), for: .touchDown)
    slider.addTarget(self, action: #selector(seekMoved), for: .valueChanged)
    slider.addTarget(self, action: #selector(seekEnded), for: [.touchUpInside, .touchUpOutside, .touchCancel])

    let row = UIStackView(arrangedSubviews: [playButton, elapsedLabel, slider, remainingLabel, muteButton])
    row.axis = .horizontal
    row.alignment = .center
    row.spacing = videoBarGap
    row.translatesAutoresizingMaskIntoConstraints = false
    contentView.addSubview(row)

    NSLayoutConstraint.activate([
      heightAnchor.constraint(equalToConstant: videoBarHeight),
      row.leadingAnchor.constraint(equalTo: contentView.leadingAnchor, constant: videoBarPadding),
      row.trailingAnchor.constraint(equalTo: contentView.trailingAnchor, constant: -videoBarPadding),
      row.topAnchor.constraint(equalTo: contentView.topAnchor),
      row.bottomAnchor.constraint(equalTo: contentView.bottomAnchor),
      playButton.widthAnchor.constraint(equalToConstant: topBarButtonSize),
      playButton.heightAnchor.constraint(equalToConstant: topBarButtonSize),
      muteButton.widthAnchor.constraint(equalToConstant: topBarButtonSize),
      muteButton.heightAnchor.constraint(equalToConstant: topBarButtonSize),
    ])
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { fatalError("init(coder:) is not used") }

  deinit {
    if let timeObserver, let player { player.removeTimeObserver(timeObserver) }
  }

  func attach(_ next: AVPlayer?) {
    guard next !== player else { return }
    detach()
    player = next
    guard let next else { return }
    timeObserver = next.addPeriodicTimeObserver(
      forInterval: CMTime(seconds: videoTickSeconds, preferredTimescale: 600),
      queue: .main
    ) { [weak self] _ in
      self?.showTime()
    }
    playingObservation = next.observe(\.timeControlStatus, options: [.initial, .new]) { [weak self] _, _ in
      DispatchQueue.main.async { self?.showPlaying() }
    }
    showMuted()
    showTime()
  }

  private func detach() {
    if let timeObserver, let player { player.removeTimeObserver(timeObserver) }
    timeObserver = nil
    playingObservation = nil
    player = nil
  }

  private var length: Double {
    let seconds = player?.currentItem?.duration.seconds ?? 0
    return seconds.isFinite ? seconds : 0
  }

  private func showTime() {
    guard let player, !slider.isTracking else { return }
    let now = player.currentTime().seconds
    show(now: now.isFinite ? now : 0)
  }

  private func show(now: Double) {
    let total = length
    slider.maximumValue = Float(max(total, 0))
    slider.value = Float(min(now, total))
    elapsedLabel.text = clockText(now)
    remainingLabel.text = "-" + clockText(max(0, total - now))
    slider.accessibilityValue = "\(clockText(now)) of \(clockText(total))"
  }

  private func showPlaying() {
    let playing = player.map { $0.timeControlStatus != .paused } ?? false
    playButton.configuration?.image = UIImage(
      systemName: playing ? "pause.fill" : "play.fill",
      withConfiguration: UIImage.SymbolConfiguration(pointSize: 17, weight: .semibold)
    )
    playButton.accessibilityLabel = playing ? "Pause" : "Play"
  }

  private func showMuted() {
    let muted = player?.isMuted ?? false
    muteButton.configuration?.image = UIImage(
      systemName: muted ? "speaker.slash.fill" : "speaker.wave.2.fill",
      withConfiguration: UIImage.SymbolConfiguration(pointSize: 15, weight: .semibold)
    )
    muteButton.accessibilityLabel = muted ? "Unmute" : "Mute"
  }

  private func togglePlaying() {
    guard let player else { return }
    if player.timeControlStatus != .paused {
      player.pause()
      return
    }
    playsAloud(player)
    player.play()
  }

  private func toggleMuted() {
    guard let player else { return }
    player.isMuted.toggle()
    if player.timeControlStatus != .paused { playsAloud(player) }
    showMuted()
    onMute?(player.isMuted)
  }

  @objc private func seekBegan() {
    guard let player else { return }
    resumesAfterSeek = player.timeControlStatus != .paused
    player.pause()
  }

  @objc private func seekMoved() {
    guard let player else { return }
    let at = Double(slider.value)
    show(now: at)
    player.seek(to: CMTime(seconds: at, preferredTimescale: 600), toleranceBefore: .zero, toleranceAfter: .zero)
  }

  @objc private func seekEnded() {
    guard resumesAfterSeek, let player else { return }
    resumesAfterSeek = false
    player.play()
  }
}

final class PicturePage: UIViewController, ViewerPage, UIScrollViewDelegate, UIGestureRecognizerDelegate {
  let entry: PictureEntry
  let index: Int
  private let scroll = UIScrollView()
  private let imageView = UIImageView()
  private let liveText = ImageAnalysisInteraction()
  private let tap = UITapGestureRecognizer()
  private let doubleTap = UITapGestureRecognizer()
  private var selectedAtTouch = false
  private var chromeHidden: Bool
  private let onTap: () -> Void
  private let onDecoded: ((UIImage) -> Void)?
  private let hasFullImage: Bool

  init(entry: PictureEntry, index: Int, initial: UIImage? = nil, chromeHidden: Bool = false, onTap: @escaping () -> Void, onDecoded: ((UIImage) -> Void)? = nil) {
    self.entry = entry
    self.index = index
    self.chromeHidden = chromeHidden
    self.onTap = onTap
    self.onDecoded = onDecoded
    self.hasFullImage = initial != nil
    super.init(nibName: nil, bundle: nil)
    imageView.image = initial ?? entry.first
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { fatalError("init(coder:) is not used") }

  var zoomedIn: Bool { isViewLoaded && scroll.zoomScale > scroll.minimumZoomScale + 0.01 }

  var image: UIImage? { imageView.image }

  func pictureFrame(in space: UIView) -> CGRect? {
    guard let image = imageView.image else { return nil }
    return imageView.convert(fitted(image.size, in: imageView.bounds), to: space)
  }

  func hidePicture(_ hidden: Bool) { imageView.isHidden = hidden }

  func setChromeHidden(_ hidden: Bool) {
    chromeHidden = hidden
    liveText.isSupplementaryInterfaceHidden = hidden
  }

  func carry(_ transform: CGAffineTransform) { scroll.transform = transform }

  override func viewDidLoad() {
    super.viewDidLoad()
    view.backgroundColor = .clear

    scroll.frame = view.bounds
    scroll.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    scroll.delegate = self
    scroll.minimumZoomScale = 1
    scroll.maximumZoomScale = mostZoom
    scroll.showsVerticalScrollIndicator = false
    scroll.showsHorizontalScrollIndicator = false
    scroll.contentInsetAdjustmentBehavior = .never
    scroll.decelerationRate = .fast
    view.addSubview(scroll)

    imageView.contentMode = .scaleAspectFit
    imageView.frame = scroll.bounds
    imageView.isAccessibilityElement = true
    imageView.accessibilityTraits = .image
    imageView.accessibilityIdentifier = "picture-viewer-image"
    imageView.accessibilityLabel = entry.title
    scroll.addSubview(imageView)

    doubleTap.addTarget(self, action: #selector(doubleTapped(_:)))
    doubleTap.numberOfTapsRequired = 2
    doubleTap.delegate = self
    scroll.addGestureRecognizer(doubleTap)
    tap.addTarget(self, action: #selector(tapped(_:)))
    tap.require(toFail: doubleTap)
    tap.delegate = self
    scroll.addGestureRecognizer(tap)

    readFullSize()
  }

  override func viewDidLayoutSubviews() {
    super.viewDidLayoutSubviews()
    if zoomedIn { centerPicture() } else { fitPicture() }
  }

  private func fitPicture() {
    scroll.zoomScale = scroll.minimumZoomScale
    let size = imageView.image.map { fitted($0.size, in: scroll.bounds).size } ?? scroll.bounds.size
    imageView.frame = CGRect(origin: .zero, size: size)
    scroll.contentSize = size
    centerPicture()
  }

  private func centerPicture() {
    let x = max(0, (scroll.bounds.width - scroll.contentSize.width) / 2)
    let y = max(0, (scroll.bounds.height - scroll.contentSize.height) / 2)
    imageView.center = CGPoint(x: scroll.contentSize.width / 2 + x, y: scroll.contentSize.height / 2 + y)
  }

  func scrollViewDidZoom(_ scrollView: UIScrollView) { centerPicture() }

  override func viewDidDisappear(_ animated: Bool) {
    super.viewDidDisappear(animated)
    scroll.setZoomScale(scroll.minimumZoomScale, animated: false)
  }

  func viewForZooming(in scrollView: UIScrollView) -> UIView? { imageView }

  private func readFullSize() {
    if hasFullImage, let ready = imageView.image {
      Task { [weak self] in
        await self?.readWords(of: ready)
      }
      return
    }
    let source = entry.source
    let read = Task.detached(priority: .userInitiated) { () -> UIImage? in
      guard let decoded = UIImage(data: try await bytes(at: source)) else { return nil }
      return await decoded.byPreparingForDisplay() ?? decoded
    }
    Task { [weak self] in
      do {
        guard let ready = try await read.value, let self else { return }
        imageView.image = ready
        onDecoded?(ready)
        if !zoomedIn { fitPicture() }
        await readWords(of: ready)
      } catch {
        NSLog("The picture viewer could not read its picture at full size.")
      }
    }
  }

  private func readWords(of image: UIImage) async {
    guard ImageAnalyzer.isSupported else { return }
    do {
      let analysis = try await ImageAnalyzer().analyze(image, configuration: ImageAnalyzer.Configuration([.text]))
      guard analysis.hasResults(for: .text) else { return }
      liveText.analysis = analysis
      liveText.preferredInteractionTypes = .automatic
      liveText.isSupplementaryInterfaceHidden = chromeHidden
      imageView.isUserInteractionEnabled = true
      imageView.addInteraction(liveText)
    } catch {
      NSLog("The picture viewer could not read the words in its picture.")
    }
  }

  private func isLiveText(_ gesture: UIGestureRecognizer) -> Bool {
    gesture.view?.isDescendant(of: imageView) ?? false
  }

  func gestureRecognizer(_ gesture: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith other: UIGestureRecognizer) -> Bool {
    gesture === tap && isLiveText(other)
  }

  func gestureRecognizer(_ gesture: UIGestureRecognizer, shouldBeRequiredToFailBy other: UIGestureRecognizer) -> Bool {
    gesture === doubleTap && isLiveText(other) && !(other is UILongPressGestureRecognizer) && !(other is UIPanGestureRecognizer)
  }

  func gestureRecognizer(_ gesture: UIGestureRecognizer, shouldReceive touch: UITouch) -> Bool {
    if touch.view is UIControl { return false }
    if gesture === tap { selectedAtTouch = liveText.hasActiveTextSelection }
    return true
  }

  @objc private func tapped(_ gesture: UITapGestureRecognizer) {
    let opensDetector = liveText.selectableItemsHighlighted && liveText.hasDataDetector(at: gesture.location(in: imageView))
    guard !selectedAtTouch, !opensDetector else { return }
    onTap()
  }

  @objc private func doubleTapped(_ gesture: UITapGestureRecognizer) {
    if zoomedIn {
      scroll.setZoomScale(scroll.minimumZoomScale, animated: true)
      return
    }
    let point = gesture.location(in: imageView)
    let size = CGSize(width: scroll.bounds.width / doubleTapZoom, height: scroll.bounds.height / doubleTapZoom)
    scroll.zoom(to: CGRect(origin: CGPoint(x: point.x - size.width / 2, y: point.y - size.height / 2), size: size), animated: true)
  }
}

private final class ScrubberCell: UICollectionViewCell {
  static let reuseId = "ScrubberCell"
  private let thumbView = UIImageView()
  private var active = false

  override init(frame: CGRect) {
    super.init(frame: frame)
    thumbView.contentMode = .scaleAspectFill
    thumbView.clipsToBounds = true
    thumbView.backgroundColor = .secondarySystemFill
    thumbView.layer.cornerRadius = scrubberCornerRadius
    thumbView.layer.cornerCurve = .continuous
    contentView.addSubview(thumbView)
    isAccessibilityElement = true
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { fatalError("init(coder:) is not used") }

  override func layoutSubviews() {
    super.layoutSubviews()
    let horizontal = active ? scrubberActiveInset : scrubberInactiveInset
    let thumbHeight = min(scrubberThumbHeight, max(0, contentView.bounds.height - scrubberVerticalPadding * 2))
    let vertical = max(0, (contentView.bounds.height - thumbHeight) / 2)
    thumbView.frame = contentView.bounds.insetBy(dx: horizontal, dy: vertical)
  }

  override func tintColorDidChange() {
    super.tintColorDidChange()
    if active { thumbView.layer.borderColor = tintColor.cgColor }
  }

  func configure(image: UIImage?, active: Bool, index: Int, total: Int, title: String) {
    self.active = active
    thumbView.image = image
    thumbView.layer.borderWidth = active ? scrubberBorderWidth : 0
    thumbView.layer.borderColor = active ? tintColor.cgColor : nil
    accessibilityIdentifier = "picture-viewer-scrubber-item-\(index)"
    accessibilityLabel = "\(title), \(index + 1) of \(total)"
    accessibilityTraits = active ? [.button, .selected] : [.button]
    setNeedsLayout()
  }

  func updateImage(_ image: UIImage) {
    thumbView.image = image
  }
}

private final class PictureScrubber: UIView, UICollectionViewDataSource, UICollectionViewDelegateFlowLayout {
  private let entries: [PictureEntry]
  private let onSelect: (Int) -> Void
  private let layout = UICollectionViewFlowLayout()
  private let collection: UICollectionView
  private let feedback = UISelectionFeedbackGenerator()
  private var thumbnails: [Int: UIImage] = [:]
  private var authoritative: Set<Int> = []
  private var tasks: [Int: Task<Void, Never>] = [:]
  private var generations: [Int: Int] = [:]
  private var selectedIndex: Int
  private var suppressScrollSelection = false
  private var lastLayoutSize: CGSize = .zero

  init(entries: [PictureEntry], index: Int, onSelect: @escaping (Int) -> Void) {
    self.entries = entries
    self.selectedIndex = index
    self.onSelect = onSelect
    layout.scrollDirection = .horizontal
    layout.minimumLineSpacing = 0
    layout.minimumInteritemSpacing = 0
    collection = UICollectionView(frame: .zero, collectionViewLayout: layout)
    super.init(frame: .zero)

    for (at, entry) in entries.enumerated() {
      if let first = entry.first { thumbnails[at] = first }
    }

    accessibilityIdentifier = "picture-viewer-scrubber"
    backgroundColor = .clear

    collection.backgroundColor = .clear
    collection.showsHorizontalScrollIndicator = false
    collection.showsVerticalScrollIndicator = false
    collection.alwaysBounceHorizontal = true
    collection.decelerationRate = .fast
    collection.contentInsetAdjustmentBehavior = .never
    collection.dataSource = self
    collection.delegate = self
    collection.register(ScrubberCell.self, forCellWithReuseIdentifier: ScrubberCell.reuseId)
    collection.translatesAutoresizingMaskIntoConstraints = false
    addSubview(collection)

    NSLayoutConstraint.activate([
      collection.topAnchor.constraint(equalTo: topAnchor),
      collection.bottomAnchor.constraint(equalTo: bottomAnchor),
      collection.leadingAnchor.constraint(equalTo: leadingAnchor),
      collection.trailingAnchor.constraint(equalTo: trailingAnchor),
    ])
  }

  deinit {
    for task in tasks.values { task.cancel() }
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { fatalError("init(coder:) is not used") }

  override func layoutSubviews() {
    super.layoutSubviews()
    let size = bounds.size
    guard size.width > 0, size.height > 0, size != lastLayoutSize else { return }
    let widthChanged = size.width != lastLayoutSize.width
    let heightChanged = size.height != lastLayoutSize.height
    lastLayoutSize = size
    if heightChanged {
      layout.invalidateLayout()
      collection.layoutIfNeeded()
      for cell in collection.visibleCells {
        cell.setNeedsLayout()
      }
    }
    if widthChanged {
      let inset = max(0, (size.width - scrubberActiveWidth) / 2)
      suppressScrollSelection = true
      collection.contentInset = UIEdgeInsets(top: 0, left: inset, bottom: 0, right: inset)
      collection.contentOffset = CGPoint(x: targetOffsetX(for: selectedIndex), y: 0)
      suppressScrollSelection = false
    }
  }

  func select(_ index: Int, animated: Bool, notify: Bool) {
    guard entries.indices.contains(index) else { return }
    let changed = index != selectedIndex
    selectedIndex = index
    updateVisibleCells()
    if animated {
      UIView.animate(withDuration: scrubberSnapSeconds) {
        self.layout.invalidateLayout()
        self.collection.layoutIfNeeded()
      }
    } else {
      layout.invalidateLayout()
    }
    let targetX = targetOffsetX(for: index)
    if abs(collection.contentOffset.x - targetX) > 0.5 {
      suppressScrollSelection = true
      collection.setContentOffset(CGPoint(x: targetX, y: 0), animated: animated)
      if !animated { suppressScrollSelection = false }
    }
    if changed && notify {
      feedback.selectionChanged()
      onSelect(index)
    }
  }

  func cacheThumbnail(_ image: UIImage, at index: Int) {
    guard entries.indices.contains(index), !authoritative.contains(index) else { return }
    tasks[index]?.cancel()
    let generation = (generations[index] ?? 0) + 1
    generations[index] = generation
    let scale = max(traitCollection.displayScale, 2)
    let targetSize = CGSize(width: scrubberActiveWidth * scale, height: scrubberThumbHeight * scale)
    tasks[index] = Task.detached(priority: .utility) { [weak self] in
      guard !Task.isCancelled else { return }
      let thumb = await image.byPreparingThumbnail(ofSize: targetSize) ?? image
      guard !Task.isCancelled else { return }
      await MainActor.run {
        guard let self, self.generations[index] == generation else { return }
        self.tasks.removeValue(forKey: index)
        self.thumbnails[index] = thumb
        self.authoritative.insert(index)
        if let cell = self.collection.cellForItem(at: IndexPath(item: index, section: 0)) as? ScrubberCell {
          cell.updateImage(thumb)
        }
      }
    }
  }

  private func targetOffsetX(for index: Int) -> CGFloat {
    CGFloat(index) * scrubberInactiveWidth - collection.contentInset.left
  }

  private func clampedIndex(forCenterX centerX: CGFloat) -> Int {
    let raw = Int(round((centerX - scrubberActiveWidth / 2) / scrubberInactiveWidth))
    return min(max(raw, 0), entries.count - 1)
  }

  private func updateVisibleCells() {
    for indexPath in collection.indexPathsForVisibleItems {
      guard let cell = collection.cellForItem(at: indexPath) as? ScrubberCell else { continue }
      let at = indexPath.item
      cell.configure(
        image: thumbnails[at],
        active: at == selectedIndex,
        index: at,
        total: entries.count,
        title: entries[at].title
      )
    }
  }

  private func loadThumbnailIfNeeded(at index: Int) {
    guard !authoritative.contains(index), tasks[index] == nil else { return }
    let generation = (generations[index] ?? 0) + 1
    generations[index] = generation
    let entry = entries[index]
    let scale = max(traitCollection.displayScale, 2)
    let targetSize = CGSize(width: scrubberActiveWidth * scale, height: scrubberThumbHeight * scale)
    tasks[index] = Task.detached(priority: .utility) { [weak self] in
      let thumb: UIImage?
      if Task.isCancelled {
        thumb = nil
      } else if entry.isVideo {
        thumb = await posterImage(of: videoAsset(entry), most: targetSize)
      } else if let data = try? await bytes(at: entry.source), !Task.isCancelled, let full = UIImage(data: data) {
        thumb = await full.byPreparingThumbnail(ofSize: targetSize) ?? full
      } else {
        thumb = nil
      }
      await MainActor.run {
        guard let self, self.generations[index] == generation else { return }
        self.tasks.removeValue(forKey: index)
        guard !Task.isCancelled, let thumb else { return }
        self.thumbnails[index] = thumb
        self.authoritative.insert(index)
        if let cell = self.collection.cellForItem(at: IndexPath(item: index, section: 0)) as? ScrubberCell {
          cell.updateImage(thumb)
        }
      }
    }
  }

  func collectionView(_ collectionView: UICollectionView, numberOfItemsInSection section: Int) -> Int {
    entries.count
  }

  func collectionView(_ collectionView: UICollectionView, cellForItemAt indexPath: IndexPath) -> UICollectionViewCell {
    guard let cell = collectionView.dequeueReusableCell(withReuseIdentifier: ScrubberCell.reuseId, for: indexPath) as? ScrubberCell else {
      return UICollectionViewCell()
    }
    let at = indexPath.item
    cell.configure(
      image: thumbnails[at],
      active: at == selectedIndex,
      index: at,
      total: entries.count,
      title: entries[at].title
    )
    loadThumbnailIfNeeded(at: at)
    return cell
  }

  func collectionView(_ collectionView: UICollectionView, layout collectionViewLayout: UICollectionViewLayout, sizeForItemAt indexPath: IndexPath) -> CGSize {
    let width = indexPath.item == selectedIndex ? scrubberActiveWidth : scrubberInactiveWidth
    let height = bounds.height > 0 ? bounds.height : scrubberHeight
    return CGSize(width: width, height: height)
  }

  func collectionView(_ collectionView: UICollectionView, didSelectItemAt indexPath: IndexPath) {
    feedback.prepare()
    select(indexPath.item, animated: true, notify: true)
  }

  func scrollViewWillBeginDragging(_ scrollView: UIScrollView) {
    suppressScrollSelection = false
    feedback.prepare()
  }

  func scrollViewDidScroll(_ scrollView: UIScrollView) {
    guard !suppressScrollSelection, scrollView.isDragging || scrollView.isDecelerating else { return }
    let centerX = scrollView.contentOffset.x + scrollView.bounds.width / 2
    let target = clampedIndex(forCenterX: centerX)
    guard target != selectedIndex else { return }
    selectedIndex = target
    updateVisibleCells()
    layout.invalidateLayout()
    feedback.selectionChanged()
    onSelect(target)
  }

  func scrollViewWillEndDragging(_ scrollView: UIScrollView, withVelocity velocity: CGPoint, targetContentOffset: UnsafeMutablePointer<CGPoint>) {
    let proposedCenter = targetContentOffset.pointee.x + scrollView.bounds.width / 2
    let target = clampedIndex(forCenterX: proposedCenter)
    targetContentOffset.pointee.x = targetOffsetX(for: target)
  }

  func scrollViewDidEndScrollingAnimation(_ scrollView: UIScrollView) {
    suppressScrollSelection = false
  }
}

private final class PictureTitlePill: UIVisualEffectView {
  private let titleLabel = UILabel()
  private let subtitleLabel = UILabel()
  private let stack = UIStackView()
  private var topConstraint: NSLayoutConstraint?
  private var bottomConstraint: NSLayoutConstraint?
  private var minHeightConstraint: NSLayoutConstraint?

  init() {
    super.init(effect: UIGlassEffect(style: .regular))
    translatesAutoresizingMaskIntoConstraints = false
    cornerConfiguration = .capsule()
    isUserInteractionEnabled = false
    accessibilityIdentifier = "picture-viewer-title-pill"
    setContentHuggingPriority(.required, for: .horizontal)
    setContentHuggingPriority(.required, for: .vertical)

    titleLabel.font = .preferredFont(forTextStyle: .headline)
    titleLabel.adjustsFontForContentSizeCategory = true
    titleLabel.textColor = .label
    titleLabel.textAlignment = .center
    titleLabel.lineBreakMode = .byTruncatingTail
    titleLabel.numberOfLines = 1
    titleLabel.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)

    subtitleLabel.font = .preferredFont(forTextStyle: .caption1)
    subtitleLabel.adjustsFontForContentSizeCategory = true
    subtitleLabel.textColor = .secondaryLabel
    subtitleLabel.textAlignment = .center
    subtitleLabel.lineBreakMode = .byTruncatingTail
    subtitleLabel.numberOfLines = 1
    subtitleLabel.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)

    stack.axis = .vertical
    stack.alignment = .center
    stack.spacing = 1
    stack.translatesAutoresizingMaskIntoConstraints = false
    stack.setContentHuggingPriority(.required, for: .horizontal)
    stack.setContentHuggingPriority(.required, for: .vertical)
    stack.addArrangedSubview(titleLabel)
    stack.addArrangedSubview(subtitleLabel)
    contentView.addSubview(stack)

    let top = stack.topAnchor.constraint(greaterThanOrEqualTo: contentView.topAnchor, constant: titlePillVerticalPadding)
    let bottom = stack.bottomAnchor.constraint(lessThanOrEqualTo: contentView.bottomAnchor, constant: -titlePillVerticalPadding)
    let minHeight = heightAnchor.constraint(greaterThanOrEqualToConstant: titlePillMinHeight)
    topConstraint = top
    bottomConstraint = bottom
    minHeightConstraint = minHeight

    NSLayoutConstraint.activate([
      top,
      bottom,
      stack.centerYAnchor.constraint(equalTo: contentView.centerYAnchor),
      stack.leadingAnchor.constraint(equalTo: contentView.leadingAnchor, constant: titlePillHorizontalPadding),
      stack.trailingAnchor.constraint(equalTo: contentView.trailingAnchor, constant: -titlePillHorizontalPadding),
      minHeight,
    ])
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { fatalError("init(coder:) is not used") }

  func configure(title: String?, attributedTitle: NSAttributedString?, subtitle: String?) {
    if let attributedTitle {
      titleLabel.attributedText = attributedTitle
      titleLabel.isHidden = attributedTitle.length == 0
    } else {
      titleLabel.attributedText = nil
      titleLabel.text = title
      titleLabel.isHidden = title?.isEmpty ?? true
    }
    subtitleLabel.text = subtitle
    subtitleLabel.isHidden = subtitle?.isEmpty ?? true
    invalidateIntrinsicContentSize()
    superview?.setNeedsLayout()
  }

  func setCompact(_ compact: Bool) {
    let vertical = compact ? titlePillCompactVerticalPadding : titlePillVerticalPadding
    topConstraint?.constant = vertical
    bottomConstraint?.constant = -vertical
    minHeightConstraint?.constant = compact ? titlePillCompactMinHeight : titlePillMinHeight
    stack.spacing = compact ? 0 : 1
    invalidateIntrinsicContentSize()
    superview?.setNeedsLayout()
  }
}

private final class PassThroughView: UIView {
  override func hitTest(_ point: CGPoint, with event: UIEvent?) -> UIView? {
    let hit = super.hitTest(point, with: event)
    return hit === self ? nil : hit
  }
}

final class PictureViewerController: UIPageViewController, UIPageViewControllerDataSource, UIPageViewControllerDelegate, UIGestureRecognizerDelegate {
  private let entries: [PictureEntry]
  private let drag = UIPanGestureRecognizer()
  private var barsHidden = false
  private let topBar = PassThroughView()
  private var topBarTopConstraint: NSLayoutConstraint?
  private let titlePill = PictureTitlePill()
  private var shareButton: UIButton?
  private let captionBox = UIVisualEffectView(effect: UIBlurEffect(style: .systemThinMaterial))
  private let captionLabel = UILabel()
  private var scrubber: PictureScrubber?
  private var scrubberHeightConstraint: NSLayoutConstraint?
  private var scrubberBottomConstraint: NSLayoutConstraint?
  private let videoControls = VideoControls()
  private var captionOverBottom: NSLayoutConstraint?
  private var captionOverVideo: NSLayoutConstraint?
  private var muted = false
  private let decoded = NSCache<NSNumber, UIImage>()
  var zoom: PictureZoom?

  init(entries: [PictureEntry], index: Int) {
    self.entries = entries
    decoded.countLimit = decodedCacheCount
    decoded.totalCostLimit = decodedCacheBytes
    super.init(transitionStyle: .scroll, navigationOrientation: .horizontal, options: [.interPageSpacing: pageGap])
    dataSource = self
    delegate = self
    setViewControllers([page(index)], direction: .forward, animated: false)
    name(index)
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { fatalError("init(coder:) is not used") }

  var shown: ViewerPage? { viewControllers?.first as? ViewerPage }

  override var prefersStatusBarHidden: Bool { barsHidden }

  override var preferredStatusBarUpdateAnimation: UIStatusBarAnimation { .fade }

  override var prefersHomeIndicatorAutoHidden: Bool { barsHidden }

  private var isCompactVertical: Bool { traitCollection.verticalSizeClass == .compact }

  var image: UIImage? { shown?.image }

  func pictureFrame(in space: UIView) -> CGRect? { shown?.pictureFrame(in: space) }

  func hidePicture(_ hidden: Bool) { shown?.hidePicture(hidden) }

  private var ground: UIColor { barsHidden ? .black : .systemBackground }

  private func showDrag(_ progress: CGFloat) {
    let left = max(0, 1 - progress * 2)
    view.backgroundColor = ground.withAlphaComponent(left)
    if !barsHidden {
      topBar.alpha = left
      captionBox.alpha = left
      scrubber?.alpha = left
      videoControls.alpha = left
    }
  }

  override func viewDidLoad() {
    super.viewDidLoad()
    view.backgroundColor = .systemBackground

    drag.addTarget(self, action: #selector(dragged(_:)))
    drag.delegate = self
    view.addGestureRecognizer(drag)

    placeTopBar()
    placeScrubber()
    placeVideoControls()
    placeCaption()
    registerForTraitChanges([
      UITraitVerticalSizeClass.self,
      UITraitUserInterfaceStyle.self,
      UITraitPreferredContentSizeCategory.self,
    ]) { (self: Self, _: UITraitCollection) in
      self.updateChromeLayout()
      if let at = self.shown?.index { self.name(at) }
    }
    updateChromeLayout()
  }

  override func viewDidDisappear(_ animated: Bool) {
    super.viewDidDisappear(animated)
    if isBeingDismissed { releasesAudio() }
  }

  override func viewWillAppear(_ animated: Bool) {
    super.viewWillAppear(animated)
    updateChromeLayout()
    if let at = shown?.index { name(at) }
  }

  private func placeTopBar() {
    topBar.translatesAutoresizingMaskIntoConstraints = false
    view.addSubview(topBar)

    var closeConfig = UIButton.Configuration.glass()
    closeConfig.image = UIImage(
      systemName: "xmark",
      withConfiguration: UIImage.SymbolConfiguration(pointSize: 17, weight: .semibold)
    )
    closeConfig.cornerStyle = .capsule
    closeConfig.baseForegroundColor = .label
    let close = UIButton(
      configuration: closeConfig,
      primaryAction: UIAction { [weak self] _ in self?.dismiss(animated: true) }
    )
    close.translatesAutoresizingMaskIntoConstraints = false
    close.accessibilityIdentifier = "picture-viewer-close"
    close.accessibilityLabel = "Close"
    topBar.addSubview(close)

    var shareConfig = UIButton.Configuration.glass()
    shareConfig.image = UIImage(
      systemName: "square.and.arrow.up",
      withConfiguration: UIImage.SymbolConfiguration(pointSize: 17, weight: .medium)
    )
    shareConfig.cornerStyle = .capsule
    shareConfig.baseForegroundColor = .label
    let share = UIButton(
      configuration: shareConfig,
      primaryAction: UIAction { [weak self] _ in self?.share() }
    )
    share.translatesAutoresizingMaskIntoConstraints = false
    share.accessibilityIdentifier = "picture-viewer-share"
    share.accessibilityLabel = "Share"
    shareButton = share
    topBar.addSubview(share)

    topBar.addSubview(titlePill)

    let top = topBar.topAnchor.constraint(
      equalTo: view.safeAreaLayoutGuide.topAnchor,
      constant: isCompactVertical ? topBarCompactTopInset : topBarTopInset
    )
    topBarTopConstraint = top

    NSLayoutConstraint.activate([
      top,
      topBar.leadingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.leadingAnchor),
      topBar.trailingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.trailingAnchor),

      close.leadingAnchor.constraint(equalTo: topBar.leadingAnchor, constant: topBarHorizontalInset),
      close.centerYAnchor.constraint(equalTo: topBar.centerYAnchor),
      close.topAnchor.constraint(greaterThanOrEqualTo: topBar.topAnchor),
      close.bottomAnchor.constraint(lessThanOrEqualTo: topBar.bottomAnchor),
      close.widthAnchor.constraint(equalToConstant: topBarButtonSize),
      close.heightAnchor.constraint(equalToConstant: topBarButtonSize),

      share.trailingAnchor.constraint(equalTo: topBar.trailingAnchor, constant: -topBarHorizontalInset),
      share.centerYAnchor.constraint(equalTo: topBar.centerYAnchor),
      share.topAnchor.constraint(greaterThanOrEqualTo: topBar.topAnchor),
      share.bottomAnchor.constraint(lessThanOrEqualTo: topBar.bottomAnchor),
      share.widthAnchor.constraint(equalToConstant: topBarButtonSize),
      share.heightAnchor.constraint(equalToConstant: topBarButtonSize),

      titlePill.centerXAnchor.constraint(equalTo: topBar.centerXAnchor),
      titlePill.centerYAnchor.constraint(equalTo: topBar.centerYAnchor),
      titlePill.topAnchor.constraint(greaterThanOrEqualTo: topBar.topAnchor),
      titlePill.bottomAnchor.constraint(lessThanOrEqualTo: topBar.bottomAnchor),
      titlePill.leadingAnchor.constraint(greaterThanOrEqualTo: close.trailingAnchor, constant: topBarItemGap),
      titlePill.trailingAnchor.constraint(lessThanOrEqualTo: share.leadingAnchor, constant: -topBarItemGap),
    ])
  }

  private func updateChromeLayout() {
    let compact = isCompactVertical
    titlePill.setCompact(compact)
    topBarTopConstraint?.constant = compact ? topBarCompactTopInset : topBarTopInset
    scrubberHeightConstraint?.constant = compact ? scrubberCompactHeight : scrubberHeight
    scrubberBottomConstraint?.constant = compact ? -scrubberCompactBottomInset : 0
    topBar.isHidden = barsHidden
    topBar.alpha = barsHidden ? 0 : 1
  }

  private func placeScrubber() {
    guard entries.count > 1 else { return }
    let bar = PictureScrubber(entries: entries, index: shown?.index ?? 0) { [weak self] target in
      self?.jump(to: target)
    }
    bar.translatesAutoresizingMaskIntoConstraints = false
    view.addSubview(bar)
    let height = bar.heightAnchor.constraint(equalToConstant: isCompactVertical ? scrubberCompactHeight : scrubberHeight)
    let bottom = bar.bottomAnchor.constraint(
      equalTo: view.safeAreaLayoutGuide.bottomAnchor,
      constant: isCompactVertical ? -scrubberCompactBottomInset : 0
    )
    scrubberHeightConstraint = height
    scrubberBottomConstraint = bottom
    NSLayoutConstraint.activate([
      bar.leadingAnchor.constraint(equalTo: view.leadingAnchor),
      bar.trailingAnchor.constraint(equalTo: view.trailingAnchor),
      bottom,
      height,
    ])
    scrubber = bar
  }

  private func placeVideoControls() {
    videoControls.onMute = { [weak self] muted in self?.muted = muted }
    view.addSubview(videoControls)
    let margins = view.layoutMarginsGuide
    let wide = videoControls.widthAnchor.constraint(equalTo: margins.widthAnchor)
    wide.priority = .defaultHigh
    NSLayoutConstraint.activate([
      videoControls.centerXAnchor.constraint(equalTo: view.centerXAnchor),
      videoControls.leadingAnchor.constraint(greaterThanOrEqualTo: margins.leadingAnchor),
      videoControls.trailingAnchor.constraint(lessThanOrEqualTo: margins.trailingAnchor),
      videoControls.widthAnchor.constraint(lessThanOrEqualToConstant: captionMostWidth),
      videoControls.bottomAnchor.constraint(equalTo: scrubber?.topAnchor ?? view.safeAreaLayoutGuide.bottomAnchor, constant: -captionGap),
      wide,
    ])
    showVideoControls()
  }

  private func showVideoControls() {
    let video = shown as? VideoPage
    video?.player.isMuted = muted
    videoControls.attach(video?.player)
    videoControls.isHidden = video == nil || barsHidden
    guard let captionOverBottom, let captionOverVideo else { return }
    NSLayoutConstraint.deactivate(video == nil ? [captionOverVideo] : [captionOverBottom])
    NSLayoutConstraint.activate(video == nil ? [captionOverBottom] : [captionOverVideo])
  }

  override func viewDidLayoutSubviews() {
    super.viewDidLayoutSubviews()
    let wraps = min(view.layoutMarginsGuide.layoutFrame.width, captionMostWidth) - captionPadding * 2
    guard wraps > 0, captionLabel.preferredMaxLayoutWidth != wraps else { return }
    captionLabel.preferredMaxLayoutWidth = wraps
    view.setNeedsLayout()
  }

  private func placeCaption() {
    captionBox.layer.cornerRadius = 12
    captionBox.layer.cornerCurve = .continuous
    captionBox.clipsToBounds = true
    captionBox.translatesAutoresizingMaskIntoConstraints = false
    captionBox.accessibilityIdentifier = "picture-viewer-caption"
    captionBox.isUserInteractionEnabled = false
    view.addSubview(captionBox)

    captionLabel.font = .preferredFont(forTextStyle: .footnote)
    captionLabel.adjustsFontForContentSizeCategory = true
    captionLabel.textColor = .label
    captionLabel.numberOfLines = 0
    captionLabel.textAlignment = .natural
    captionLabel.translatesAutoresizingMaskIntoConstraints = false
    captionBox.contentView.addSubview(captionLabel)

    let margins = view.layoutMarginsGuide
    let widest = captionBox.widthAnchor.constraint(lessThanOrEqualToConstant: captionMostWidth)
    let captionAnchor = scrubber?.topAnchor ?? view.safeAreaLayoutGuide.bottomAnchor
    captionOverBottom = captionBox.bottomAnchor.constraint(equalTo: captionAnchor, constant: -captionGap)
    captionOverVideo = captionBox.bottomAnchor.constraint(equalTo: videoControls.topAnchor, constant: -captionGap)
    NSLayoutConstraint.activate([
      captionLabel.topAnchor.constraint(equalTo: captionBox.contentView.topAnchor, constant: captionPadding),
      captionLabel.bottomAnchor.constraint(equalTo: captionBox.contentView.bottomAnchor, constant: -captionPadding),
      captionLabel.leadingAnchor.constraint(equalTo: captionBox.contentView.leadingAnchor, constant: captionPadding),
      captionLabel.trailingAnchor.constraint(equalTo: captionBox.contentView.trailingAnchor, constant: -captionPadding),
      captionBox.centerXAnchor.constraint(equalTo: view.centerXAnchor),
      captionBox.leadingAnchor.constraint(greaterThanOrEqualTo: margins.leadingAnchor),
      captionBox.trailingAnchor.constraint(lessThanOrEqualTo: margins.trailingAnchor),
      widest,
    ])
    showVideoControls()
  }

  private func page(_ index: Int) -> ViewerPage {
    if entries[index].isVideo {
      return VideoPage(
        entry: entries[index],
        index: index,
        initial: decoded.object(forKey: NSNumber(value: index)),
        muted: { [weak self] in self?.muted ?? false },
        onTap: { [weak self] in self?.toggleBars() },
        onDecoded: { [weak self] image in self?.rememberDecoded(image, at: index) }
      )
    }
    return PicturePage(
      entry: entries[index],
      index: index,
      initial: decoded.object(forKey: NSNumber(value: index)),
      chromeHidden: barsHidden,
      onTap: { [weak self] in self?.toggleBars() },
      onDecoded: { [weak self] image in self?.rememberDecoded(image, at: index) }
    )
  }

  private func rememberDecoded(_ image: UIImage, at index: Int) {
    let cost = image.cgImage.map { $0.bytesPerRow * $0.height }
      ?? Int(image.size.width * image.scale * image.size.height * image.scale * 4)
    if cost <= decodedCacheBytes {
      decoded.setObject(image, forKey: NSNumber(value: index), cost: cost)
    }
    scrubber?.cacheThumbnail(image, at: index)
  }

  private func jump(to index: Int) {
    guard entries.indices.contains(index), shown?.index != index else { return }
    let direction: UIPageViewController.NavigationDirection = index > (shown?.index ?? 0) ? .forward : .reverse
    setViewControllers([page(index)], direction: direction, animated: false)
    name(index)
  }

  private func name(_ index: Int) {
    let entry = entries[index]
    let subtitle = entry.subtitle.flatMap { $0.isEmpty ? nil : $0 }
    titlePill.configure(title: entry.title, attributedTitle: markedTitle(entry), subtitle: subtitle)
    titlePill.isHidden = entry.title.isEmpty && subtitle == nil
    captionLabel.text = entry.caption
    captionBox.isHidden = entry.caption == nil || barsHidden
    shareButton?.isHidden = entry.isVideo && !entry.source.isFileURL
    if isViewLoaded { showVideoControls() }
  }

  private func markedTitle(_ entry: PictureEntry) -> NSAttributedString? {
    guard let mark = entry.mark, !entry.title.isEmpty else { return nil }
    let font = UIFont.preferredFont(forTextStyle: .headline, compatibleWith: traitCollection)
    let side = font.lineHeight
    guard let picture = titleMarkImage(mark, side: side, traits: traitCollection) else { return nil }
    let target = fitted(picture.size, in: CGRect(x: 0, y: 0, width: side, height: side))
    let spaced = UIGraphicsImageRenderer(size: CGSize(width: side + titleMarkGap, height: side)).image { _ in
      picture.draw(in: target)
    }
    let mode: UIImage.RenderingMode =
      picture.renderingMode == .alwaysOriginal
        ? .alwaysOriginal
        : (picture.renderingMode == .alwaysTemplate || picture.isSymbolImage ? .alwaysTemplate : picture.renderingMode)
    let attachment = NSTextAttachment(image: spaced.withRenderingMode(mode))
    attachment.bounds = CGRect(x: 0, y: (font.capHeight - side) / 2, width: side + titleMarkGap, height: side)
    let title = NSMutableAttributedString(attachment: attachment)
    title.append(NSAttributedString(string: entry.title))
    title.addAttributes(
      [
        .font: font,
        .foregroundColor: UIColor.label,
      ],
      range: NSRange(location: 0, length: title.length)
    )
    return title
  }

  func pageViewController(_ pageViewController: UIPageViewController, viewControllerBefore viewController: UIViewController) -> UIViewController? {
    guard let at = (viewController as? ViewerPage)?.index, at > 0 else { return nil }
    return page(at - 1)
  }

  func pageViewController(_ pageViewController: UIPageViewController, viewControllerAfter viewController: UIViewController) -> UIViewController? {
    guard let at = (viewController as? ViewerPage)?.index, at + 1 < entries.count else { return nil }
    return page(at + 1)
  }

  func pageViewController(_ pageViewController: UIPageViewController, willTransitionTo pendingViewControllers: [UIViewController]) {
    for case let pending as ViewerPage in pendingViewControllers {
      pending.setChromeHidden(barsHidden)
    }
  }

  func pageViewController(_ pageViewController: UIPageViewController, didFinishAnimating finished: Bool, previousViewControllers: [UIViewController], transitionCompleted completed: Bool) {
    shown?.setChromeHidden(barsHidden)
    if completed, let at = shown?.index {
      name(at)
      scrubber?.select(at, animated: true, notify: false)
    }
  }

  private func toggleBars() {
    barsHidden.toggle()
    let hiding = barsHidden
    let captioned = shown?.entry.caption != nil
    let playing = shown is VideoPage
    for case let page as ViewerPage in children {
      page.setChromeHidden(hiding)
    }
    shown?.setChromeHidden(hiding)
    if !hiding {
      topBar.alpha = 0
      topBar.isHidden = false
      captionBox.alpha = 0
      captionBox.isHidden = !captioned
      scrubber?.alpha = 0
      scrubber?.isHidden = false
      videoControls.alpha = 0
      videoControls.isHidden = !playing
      view.layoutIfNeeded()
    }
    UIView.animate(withDuration: barFadeSeconds, animations: {
      self.topBar.alpha = hiding ? 0 : 1
      self.captionBox.alpha = hiding ? 0 : 1
      self.scrubber?.alpha = hiding ? 0 : 1
      self.videoControls.alpha = hiding ? 0 : 1
      self.view.backgroundColor = self.ground
      self.setNeedsStatusBarAppearanceUpdate()
      self.setNeedsUpdateOfHomeIndicatorAutoHidden()
    }, completion: { _ in
      guard hiding, self.barsHidden else { return }
      self.topBar.isHidden = true
      self.captionBox.isHidden = true
      self.scrubber?.isHidden = true
      self.videoControls.isHidden = true
    })
  }

  func gestureRecognizer(_ gesture: UIGestureRecognizer, shouldReceive touch: UITouch) -> Bool {
    guard gesture === drag else { return true }
    if !topBar.isHidden, let touched = touch.view, touched.isDescendant(of: topBar) {
      return false
    }
    if let scrubber, !scrubber.isHidden, let touched = touch.view, touched.isDescendant(of: scrubber) {
      return false
    }
    if !videoControls.isHidden, let touched = touch.view, touched.isDescendant(of: videoControls) {
      return false
    }
    return true
  }

  func gestureRecognizerShouldBegin(_ gesture: UIGestureRecognizer) -> Bool {
    guard gesture === drag else { return true }
    let velocity = drag.velocity(in: view)
    return !(shown?.zoomedIn ?? false) && velocity.y > 0 && abs(velocity.y) > abs(velocity.x)
  }

  @objc private func dragged(_ gesture: UIPanGestureRecognizer) {
    let moved = gesture.translation(in: view)
    let progress = min(1, max(0, moved.y / view.bounds.height))
    switch gesture.state {
    case .changed:
      let shrink = 1 - progress * 0.35
      shown?.carry(CGAffineTransform(translationX: moved.x, y: moved.y).scaledBy(x: shrink, y: shrink))
      showDrag(progress)
    case .ended, .cancelled:
      if gesture.state == .ended, moved.y > dragToClose || gesture.velocity(in: view).y > flingToClose {
        dismiss(animated: true)
        return
      }
      UIView.animate(withDuration: 0.3, delay: 0, usingSpringWithDamping: 0.85, initialSpringVelocity: 0) {
        self.shown?.carry(.identity)
        self.showDrag(0)
      }
    default:
      break
    }
  }

  private func share() {
    guard let page = shown else { return }
    let item: Any = page.entry.source.isFileURL ? page.entry.source : (page.image as Any)
    let sheet = UIActivityViewController(activityItems: [item], applicationActivities: nil)
    sheet.popoverPresentationController?.sourceItem = shareButton
    present(sheet, animated: true)
  }
}

struct ShownPicture: Record {
  @Field var kind: String = ""
  @Field var uri: String = ""
  @Field var headers: [String: String]?
  @Field var x: Double = 0
  @Field var y: Double = 0
  @Field var width: Double = 0
  @Field var height: Double = 0
  @Field var title: String = ""
  @Field var subtitle: String?
  @Field var caption: String?
  @Field var markAsset: String?
  @Field var markInkLight: String?
  @Field var markInkDark: String?
  @Field var markEmoji: String?
  @Field var markEmojiFill: String?
  @Field var markEmojiFillDark: String?
  @Field var markEmojiEdge: String?
}

final class PictureZoom: NSObject, UIViewControllerTransitioningDelegate, UIViewControllerAnimatedTransitioning {
  private weak var viewer: PictureViewerController?
  private let thumbnail: () -> UIImageView?
  private var opening = true

  init(viewer: PictureViewerController, thumbnail: @escaping () -> UIImageView?) {
    self.viewer = viewer
    self.thumbnail = thumbnail
  }

  func animationController(forPresented presented: UIViewController, presenting: UIViewController, source: UIViewController) -> UIViewControllerAnimatedTransitioning? {
    opening = true
    return self
  }

  func animationController(forDismissed dismissed: UIViewController) -> UIViewControllerAnimatedTransitioning? {
    opening = false
    return self
  }

  func transitionDuration(using context: UIViewControllerContextTransitioning?) -> TimeInterval { zoomSeconds }

  func animateTransition(using context: UIViewControllerContextTransitioning) {
    let container = context.containerView
    let page = context.view(forKey: opening ? .to : .from)
    if opening, let page, let presented = context.viewController(forKey: .to) {
      page.frame = context.finalFrame(for: presented)
      container.addSubview(page)
      page.layoutIfNeeded()
    }

    let drawn = thumbnail().flatMap { found in
      found.window != nil && found.convert(found.bounds, to: container).intersects(container.bounds) ? found : nil
    }
    let picture = viewer?.image ?? drawn?.image
    let from = drawn.map { $0.convert($0.bounds, to: container) }
    let to = viewer?.pictureFrame(in: container)
    let flying = UIImageView(image: picture)
    flying.contentMode = .scaleAspectFill
    flying.clipsToBounds = true
    let flies = !UIAccessibility.isReduceMotionEnabled && picture != nil && from != nil && to != nil
    if flies, let from, let to {
      flying.frame = opening ? from : to
      container.addSubview(flying)
      drawn?.isHidden = true
      viewer?.hidePicture(true)
    }
    page?.alpha = opening ? 0 : 1

    let animator = UIViewPropertyAnimator(duration: zoomSeconds, dampingRatio: 0.9) {
      if flies, let from, let to { flying.frame = self.opening ? to : from }
      page?.alpha = self.opening ? 1 : 0
    }
    animator.addCompletion { _ in
      flying.removeFromSuperview()
      drawn?.isHidden = false
      self.viewer?.hidePicture(false)
      context.completeTransition(true)
    }
    animator.startAnimation()
  }
}

public final class PictureViewerModule: Module {
  public func definition() -> ModuleDefinition {
    Name("PictureViewer")

    AsyncFunction("show") { (pictures: [ShownPicture], index: Int) -> Bool in
      guard pictures.indices.contains(index) else { return false }

      guard let window = keyWindow(), let presenter = topmost(window) else {
        NSLog("The picture viewer found no window to stand over.")
        return false
      }

      guard presenter.viewIfLoaded?.window != nil, presenter.presentedViewController == nil else {
        NSLog("The picture viewer would not be presented over %@.", String(describing: type(of: presenter)))
        return false
      }

      let entries = pictures.compactMap { shown -> PictureEntry? in
        guard let source = URL(string: shown.uri) else { return nil }
        let place = CGRect(x: shown.x, y: shown.y, width: shown.width, height: shown.height)
        let caption = shown.caption.flatMap { $0.isEmpty ? nil : $0 }
        let mark = shown.markAsset.flatMap { asset -> TitleMark? in
          guard !asset.isEmpty else { return nil }
          let ink: TitleMarkInk? = {
            guard let light = shown.markInkLight, !light.isEmpty,
                  let dark = shown.markInkDark, !dark.isEmpty else { return nil }
            return TitleMarkInk(light: light, dark: dark)
          }()
          let emoji: TitleMarkEmoji? = {
            guard let text = shown.markEmoji, !text.isEmpty,
                  let fill = shown.markEmojiFill, !fill.isEmpty,
                  let fillDark = shown.markEmojiFillDark, !fillDark.isEmpty else { return nil }
            return TitleMarkEmoji(emoji: text, fill: fill, fillDark: fillDark, edge: shown.markEmojiEdge ?? "")
          }()
          return TitleMark(asset: asset, ink: ink, emoji: emoji)
        }
        guard let viewedKind = ViewedKind(rawValue: shown.kind) else { return nil }
        let kind: EntryKind = viewedKind == .video ? .video(headers: shown.headers ?? [:]) : .picture
        let first: UIImage? = {
          if case .video = kind { return nil }
          return thumbnail(at: place, in: window)?.image
        }()
        return PictureEntry(kind: kind, source: source, place: place, title: shown.title, subtitle: shown.subtitle, caption: caption, mark: mark, first: first)
      }
      guard entries.count == pictures.count else { return false }

      let viewer = PictureViewerController(entries: entries, index: index)
      viewer.modalPresentationStyle = .overFullScreen
      viewer.modalPresentationCapturesStatusBarAppearance = true

      let zoom = PictureZoom(viewer: viewer) { [weak viewer, weak window] in
        let entry = entries[viewer?.shown?.index ?? index]
        guard let window, !entry.isVideo else { return nil }
        return thumbnail(at: entry.place, in: window)
      }
      viewer.zoom = zoom
      viewer.transitioningDelegate = zoom

      presenter.present(viewer, animated: true)
      return true
    }.runOnQueue(.main)
  }
}
