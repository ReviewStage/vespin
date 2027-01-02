import AVFoundation
import CoreImage
import ExpoModulesCore
import UIKit
import VespinPlaybackAudio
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

private func thumbnail(at place: CGRect, under root: UIView, in window: UIWindow) -> UIImageView? {
  guard !place.isEmpty else { return nil }
  var node = root.hitTest(root.convert(CGPoint(x: place.midX, y: place.midY), from: window), with: nil)
  for _ in 0..<ancestorReach {
    guard let view = node else { break }
    if let found = imageView(under: view, covering: place, in: window) { return found }
    node = view === root ? nil : view.superview
  }
  let distance = { (drawn: UIImageView) -> CGFloat in
    let frame = drawn.convert(drawn.bounds, to: window)
    return hypot(frame.midX - place.midX, frame.midY - place.midY)
  }
  return imageViews(under: root, sized: place.size).min { distance($0) < distance($1) }
}

private struct Thumbnail {
  let view: UIView
  let image: UIImage?
  let picture: CGRect
}

private func playerLayers(under layer: CALayer) -> [AVPlayerLayer] {
  ((layer as? AVPlayerLayer).map { [$0] } ?? []) + (layer.sublayers ?? []).flatMap(playerLayers)
}

private let frameContext = CIContext()

private func pausedFrame(of layer: AVPlayerLayer) -> UIImage? {
  let track = layer.player?.currentItem?.tracks.compactMap(\.assetTrack).first { $0.mediaType == .video }
  guard track?.preferredTransform.isIdentity ?? true, let buffer = layer.displayedReadOnlyPixelBuffer() else { return nil }
  let frame = buffer.withUnsafeBuffer { CIImage(cvPixelBuffer: $0) }
  guard let drawn = frameContext.createCGImage(frame, from: frame.extent) else { return nil }
  return UIImage(cgImage: drawn)
}

private func schemeless(_ url: URL) -> Substring { url.absoluteString.drop { $0 != ":" } }

private func plays(_ source: URL, in layer: AVPlayerLayer) -> Bool {
  guard let asset = layer.player?.currentItem?.asset as? AVURLAsset else { return false }
  return schemeless(asset.url) == schemeless(source)
}

private func videoThumbnail(of source: URL, at place: CGRect, under root: UIView) -> Thumbnail? {
  let distance = { (layer: AVPlayerLayer) -> CGFloat in
    let frame = layer.convert(layer.bounds, to: root.layer)
    return hypot(frame.midX - place.midX, frame.midY - place.midY)
  }
  let playing = playerLayers(under: root.layer).filter { $0.isReadyForDisplay && plays(source, in: $0) }
  guard let layer = playing.min(by: { distance($0) < distance($1) }), let view = layer.delegate as? UIView else { return nil }
  return Thumbnail(view: view, image: pausedFrame(of: layer), picture: view.layer.convert(layer.videoRect, from: layer))
}

private let zoomSeconds: TimeInterval = 0.36

private let dragToClose: CGFloat = 110

private let flingToClose: CGFloat = 800

func fitted(_ size: CGSize, in rect: CGRect) -> CGRect {
  guard size.width > 0, size.height > 0 else { return rect }
  let scale = min(rect.width / size.width, rect.height / size.height)
  let fit = CGSize(width: size.width * scale, height: size.height * scale)
  return CGRect(x: rect.midX - fit.width / 2, y: rect.midY - fit.height / 2, width: fit.width, height: fit.height)
}

private func bytes(of entry: PictureEntry) async throws -> Data {
  if entry.source.isFileURL || entry.source.scheme == "data" { return try Data(contentsOf: entry.source) }
  return try await URLSession.shared.data(for: request(for: entry)).0
}

private func request(for entry: PictureEntry) -> URLRequest {
  var request = URLRequest(url: entry.source)
  for (field, value) in entry.headers { request.setValue(value, forHTTPHeaderField: field) }
  return request
}

private let pageGap: CGFloat = 20

private let captionPadding: CGFloat = 10

private let captionGap: CGFloat = 8

private let captionMostWidth: CGFloat = 560

private let playbackHeight: CGFloat = 44

private let playbackMostWidth: CGFloat = 560

private let playbackMargin: CGFloat = 16

private let playbackGap: CGFloat = 8

private let playbackTimeSize: CGFloat = 12

private let videoNameMost = 60

private let normalSpeed: Float = 1

private let playbackSpeeds: [Float] = [0.5, normalSpeed, 1.25, 1.5, 2]

private let playbackTick = CMTime(value: 1, timescale: 30)

private let endedSeconds: Float = 0.5

private let restSeconds: TimeInterval = 3

private let toolbarHeight: CGFloat = 48

private let toolbarCompactHeight: CGFloat = 44

private let toolbarCompactBottomInset: CGFloat = 6

private let toolbarLeastBottomInset: CGFloat = 8

private let toolbarItemGap: CGFloat = 8

private let commentMostWidth: CGFloat = 80

private let commentPadding: CGFloat = 12

private let commentCountGap: CGFloat = 4

private let commentMostCount = 99

private let shrunkCornerRadius: CGFloat = 10

private let pullToClose: CGFloat = 0.3

private let flingToRest: CGFloat = 700

private let scrubberFadeWidth: CGFloat = 24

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

private let barButtonSize: CGFloat = 44

private let barSymbolSize: CGFloat = 17

@MainActor private let systemBarSideInset: CGFloat = UIDevice.current.userInterfaceIdiom == .pad ? 10 : 16

private let systemBarCompactSideInset: CGFloat = 38

private let systemBarCompactTopInset: CGFloat = 24

private let topBarItemGap: CGFloat = 12

private let decodedCacheBytes = 64 * 1024 * 1024

private let decodedCacheCount = 8

private let titleMarkGap: CGFloat = 8

private let videoHeadersKey = "AVURLAssetHTTPHeaderFieldsKey"

private let emojiMarkScale: CGFloat = 0.84

private func downloadedVideo(_ entry: PictureEntry) async throws -> URL {
  let (downloaded, response) = try await URLSession.shared.download(for: request(for: entry))
  guard let answer = response as? HTTPURLResponse, (200..<300).contains(answer.statusCode) else {
    throw URLError(.badServerResponse)
  }
  let folder = URL.temporaryDirectory.appending(path: UUID().uuidString)
  try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
  let title = entry.title.replacingOccurrences(of: "/", with: "-").prefix(videoNameMost)
  let file = folder.appending(path: "\(title.isEmpty ? "Video" : title).mp4")
  try FileManager.default.moveItem(at: downloaded, to: file)
  return file
}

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

struct TitleMark {
  let asset: String
  let ink: TitleMarkInk?
  let emoji: String?
}

private func emojiMarkImage(_ emoji: String, side: CGFloat) -> UIImage {
  let words = NSAttributedString(string: emoji, attributes: [.font: UIFont.systemFont(ofSize: side * emojiMarkScale)])
  let drawn = words.size()
  let image = UIGraphicsImageRenderer(size: CGSize(width: side, height: side)).image { _ in
    words.draw(at: CGPoint(x: (side - drawn.width) / 2, y: (side - drawn.height) / 2))
  }
  return image.withRenderingMode(.alwaysOriginal)
}

private func titleMarkImage(_ mark: TitleMark, side: CGFloat, traits: UITraitCollection) -> UIImage? {
  if let emoji = mark.emoji {
    return emojiMarkImage(emoji, side: side)
  }
  guard let found = UIImage(named: mark.asset, in: nil, compatibleWith: traits) else { return nil }
  guard let ink = mark.ink else { return found }
  return found.withTintColor(ink.color(for: traits), renderingMode: .alwaysOriginal)
}

enum ViewedKind: String {
  case picture
  case video
}

struct CommentedMedia {
  let id: String
  let name: String
}

struct PictureEntry {
  let kind: ViewedKind
  let headers: [String: String]
  let source: URL
  let place: CGRect
  let title: String
  let subtitle: String?
  let caption: String?
  let media: CommentedMedia?
  let startSeconds: Double?
  let mark: TitleMark?
  let first: UIImage?
}

protocol ViewerPage: UIViewController {
  var entry: PictureEntry { get }
  var index: Int { get }
  var zoomedIn: Bool { get }
  var image: UIImage? { get }
  func pictureFrame(in space: UIView) -> CGRect?
  func hidePicture(_ hidden: Bool)
  func setChromeHidden(_ hidden: Bool, animated: Bool)
  func carry(_ transform: CGAffineTransform)
  func restingFrame() -> CGRect
  func resetZoom()
  func round(_ radius: CGFloat)
  func unround()
}

private func videoAsset(_ entry: PictureEntry) -> AVURLAsset {
  AVURLAsset(url: entry.source, options: entry.headers.isEmpty ? nil : [videoHeadersKey: entry.headers])
}

private func posterImage(of asset: AVAsset, most: CGSize) async -> UIImage? {
  let generator = AVAssetImageGenerator(asset: asset)
  generator.appliesPreferredTrackTransform = true
  generator.maximumSize = most
  return try? await UIImage(cgImage: generator.image(at: .zero).image)
}

private final class PlayerView: UIView {
  override class var layerClass: AnyClass { AVPlayerLayer.self }

  var playerLayer: AVPlayerLayer { layer as! AVPlayerLayer }
}

final class VideoPage: UIViewController, ViewerPage {
  let entry: PictureEntry
  let index: Int
  let player: AVPlayer
  private let stage = UIView()
  private let poster = UIImageView()
  private let playing = PlayerView()
  private let onTap: () -> Void
  private let buffering = UIActivityIndicatorView(style: .large)
  private var failure: NSKeyValueObservation?
  private var waiting: NSKeyValueObservation?

  init(entry: PictureEntry, index: Int, onTap: @escaping () -> Void) {
    self.entry = entry
    self.index = index
    self.onTap = onTap
    player = AVPlayer(playerItem: AVPlayerItem(asset: videoAsset(entry)))
    player.audiovisualBackgroundPlaybackPolicy = .pauses
    if let start = entry.startSeconds {
      player.seek(to: CMTime(seconds: start, preferredTimescale: 600), toleranceBefore: .zero, toleranceAfter: .zero)
    }
    super.init(nibName: nil, bundle: nil)
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { fatalError("init(coder:) is not used") }

  var zoomedIn: Bool { false }

  var image: UIImage? {
    (playing.playerLayer.isReadyForDisplay ? pausedFrame(of: playing.playerLayer) : nil) ?? entry.first
  }

  func pictureFrame(in space: UIView) -> CGRect? {
    if playing.playerLayer.isReadyForDisplay { return playing.convert(playing.playerLayer.videoRect, to: space) }
    return entry.first.map { poster.convert(fitted($0.size, in: poster.bounds), to: space) }
  }

  func hidePicture(_ hidden: Bool) { stage.isHidden = hidden }

  func setChromeHidden(_ hidden: Bool, animated: Bool) {}

  func carry(_ transform: CGAffineTransform) { stage.transform = transform }

  func restingFrame() -> CGRect {
    let size = playing.playerLayer.isReadyForDisplay ? playing.playerLayer.videoRect.size : entry.first?.size
    return size.map { fitted($0, in: view.bounds) } ?? view.bounds
  }

  func resetZoom() {}

  func round(_ radius: CGFloat) {}

  func unround() {}

  override func viewDidLayoutSubviews() {
    super.viewDidLayoutSubviews()
    stage.bounds.size = view.bounds.size
    stage.center = CGPoint(x: view.bounds.midX, y: view.bounds.midY)
  }

  override func viewDidLoad() {
    super.viewDidLoad()
    stage.frame = view.bounds
    stage.accessibilityIdentifier = "ph-no-capture"
    view.addSubview(stage)

    poster.image = entry.first
    poster.contentMode = .scaleAspectFit
    poster.frame = stage.bounds
    poster.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    stage.addSubview(poster)

    playing.playerLayer.player = player
    playing.frame = stage.bounds
    playing.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    playing.isAccessibilityElement = true
    playing.accessibilityIdentifier = "picture-viewer-video"
    playing.accessibilityLabel = entry.title
    stage.addSubview(playing)

    buffering.accessibilityIdentifier = "picture-viewer-buffering"
    buffering.translatesAutoresizingMaskIntoConstraints = false
    stage.addSubview(buffering)
    NSLayoutConstraint.activate([
      buffering.centerXAnchor.constraint(equalTo: stage.centerXAnchor),
      buffering.centerYAnchor.constraint(equalTo: stage.centerYAnchor),
    ])

    view.addGestureRecognizer(UITapGestureRecognizer(target: self, action: #selector(tapped)))

    failure = player.currentItem?.observe(\.status, options: .initial) { [weak self] _, _ in
      Task { @MainActor in self?.showFailure() }
    }
    waiting = player.observe(\.timeControlStatus, options: .initial) { [weak self] _, _ in
      Task { @MainActor in self?.showBuffering() }
    }
  }

  @objc private func tapped() { onTap() }

  private func showBuffering() {
    if player.timeControlStatus == .waitingToPlayAtSpecifiedRate, player.currentItem?.status != .failed {
      buffering.startAnimating()
    } else {
      buffering.stopAnimating()
    }
  }

  private func showFailure() {
    guard player.currentItem?.status == .failed else { return }
    showBuffering()
    var unavailable = UIContentUnavailableConfiguration.empty()
    unavailable.image = UIImage(systemName: "play.slash")
    unavailable.text = "Can't play this video"
    contentUnavailableConfiguration = unavailable
  }

  override func viewDidAppear(_ animated: Bool) {
    super.viewDidAppear(animated)
    player.play()
  }

  override func viewWillDisappear(_ animated: Bool) {
    super.viewWillDisappear(animated)
    player.pause()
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
  private var chromeRoom: CGFloat = 0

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

  func setChromeHidden(_ hidden: Bool, animated: Bool) {
    chromeHidden = hidden
    liveText.setSupplementaryInterfaceHidden(hidden, animated: animated)
  }

  func keepLiveText(above room: CGFloat) {
    guard room != chromeRoom else { return }
    chromeRoom = room
    if isViewLoaded { placeLiveText() }
  }

  private func placeLiveText() {
    let below = max(0, view.bounds.height - scroll.convert(imageView.frame, to: view).maxY)
    liveText.supplementaryInterfaceContentInsets.bottom = max(0, chromeRoom - below)
  }

  func carry(_ transform: CGAffineTransform) { scroll.transform = transform }

  func restingFrame() -> CGRect {
    imageView.image.map { fitted($0.size, in: view.bounds) } ?? view.bounds
  }

  func resetZoom() {
    if zoomedIn { fitPicture() }
  }

  func round(_ radius: CGFloat) {
    if radius > 0 { imageView.clipsToBounds = true }
    imageView.layer.cornerCurve = .continuous
    imageView.layer.cornerRadius = radius
  }

  func unround() { imageView.clipsToBounds = false }

  override func viewDidLoad() {
    super.viewDidLoad()
    view.backgroundColor = .clear

    scroll.frame = view.bounds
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
    scroll.bounds.size = view.bounds.size
    scroll.center = CGPoint(x: view.bounds.midX, y: view.bounds.midY)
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
    placeLiveText()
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
    let entry = entry
    let read = Task.detached(priority: .userInitiated) { () -> UIImage? in
      guard let decoded = UIImage(data: try await bytes(of: entry)) else { return nil }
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
  private let fade = CAGradientLayer()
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
    fade.colors = [UIColor.clear, .black, .black, .clear].map(\.cgColor)
    fade.startPoint = CGPoint(x: 0, y: 0.5)
    fade.endPoint = CGPoint(x: 1, y: 0.5)
    layer.mask = fade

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
    let edge = min(0.5, scrubberFadeWidth / size.width)
    CATransaction.begin()
    CATransaction.setDisableActions(true)
    fade.frame = bounds
    fade.locations = [0, edge, 1 - edge, 1].map { NSNumber(value: Double($0)) }
    CATransaction.commit()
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
      } else if entry.kind == .video {
        thumb = await posterImage(of: videoAsset(entry), most: targetSize)
      } else if let data = try? await bytes(of: entry), !Task.isCancelled, let full = UIImage(data: data) {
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
    let height = bounds.height > 0 ? bounds.height : toolbarHeight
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

private extension UIView {
  func hideOnce(_ hidden: Bool) {
    if isHidden != hidden { isHidden = hidden }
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
    let snug = heightAnchor.constraint(equalToConstant: 0)
    snug.priority = .fittingSizeLevel

    NSLayoutConstraint.activate([
      top,
      bottom,
      stack.centerYAnchor.constraint(equalTo: contentView.centerYAnchor),
      stack.leadingAnchor.constraint(equalTo: contentView.leadingAnchor, constant: titlePillHorizontalPadding),
      stack.trailingAnchor.constraint(equalTo: contentView.trailingAnchor, constant: -titlePillHorizontalPadding),
      minHeight,
      snug,
    ])
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { fatalError("init(coder:) is not used") }

  func configure(title: String?, attributedTitle: NSAttributedString?, subtitle: String?) {
    if let attributedTitle {
      titleLabel.attributedText = attributedTitle
      titleLabel.hideOnce(attributedTitle.length == 0)
    } else {
      titleLabel.attributedText = nil
      titleLabel.text = title
      titleLabel.hideOnce(title?.isEmpty ?? true)
    }
    subtitleLabel.text = subtitle
    subtitleLabel.hideOnce(subtitle?.isEmpty ?? true)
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

private func clock(_ seconds: Int) -> String {
  Duration.seconds(seconds).formatted(.time(pattern: seconds < 3600 ? .minuteSecond : .hourMinuteSecond))
}

private final class PlaybackBar: UIVisualEffectView {
  private let onActivity: () -> Void
  private let play = UIButton(configuration: .plain())
  private let mute = UIButton(configuration: .plain())
  private let more: VideoMenuButton
  private let timeline = UISlider()
  private let elapsed = UILabel()
  private let remaining = UILabel()
  private var player: AVPlayer?
  private var status: NSKeyValueObservation?
  private var duration: NSKeyValueObservation?
  private var ticks: Any?
  private var muted = false
  private var scrubbing = false
  private var seeking = false
  private var latestSeek = 0
  private var resumes = false
  private var audio: PlaybackAudio?

  init(onActivity: @escaping () -> Void) {
    self.onActivity = onActivity
    more = VideoMenuButton(configuration: .plain(), onClose: onActivity)
    super.init(effect: UIGlassEffect(style: .regular))
    cornerConfiguration = .capsule()
    maximumContentSizeCategory = .extraExtraExtraLarge
    accessibilityIdentifier = "picture-viewer-playback"

    play.accessibilityIdentifier = "picture-viewer-play"
    play.addAction(UIAction { [weak self] _ in self?.togglePlay() }, for: .primaryActionTriggered)
    mute.accessibilityIdentifier = "picture-viewer-mute"
    mute.addAction(UIAction { [weak self] _ in self?.toggleMute() }, for: .primaryActionTriggered)
    more.accessibilityIdentifier = "picture-viewer-more"
    more.accessibilityLabel = "More"
    more.configuration?.image = UIImage(systemName: "ellipsis")
    for button in [play, mute, more] {
      button.configuration?.baseForegroundColor = .label
      button.configuration?.contentInsets = .zero
    }

    timeline.sliderStyle = .thumbless
    timeline.minimumTrackTintColor = .label
    timeline.accessibilityIdentifier = "picture-viewer-timeline"
    timeline.accessibilityLabel = "Timeline"
    timeline.addAction(UIAction { [weak self] _ in self?.beginScrub() }, for: .touchDown)
    timeline.addAction(UIAction { [weak self] _ in self?.scrubbed() }, for: .valueChanged)
    timeline.addAction(UIAction { [weak self] _ in self?.endScrub() }, for: [.touchUpInside, .touchUpOutside, .touchCancel])

    for label in [elapsed, remaining] {
      label.font = UIFontMetrics(forTextStyle: .caption1).scaledFont(for: .monospacedDigitSystemFont(ofSize: playbackTimeSize, weight: .regular))
      label.adjustsFontForContentSizeCategory = true
      label.textColor = .label
      label.isAccessibilityElement = false
      label.setContentHuggingPriority(.required, for: .horizontal)
      label.setContentCompressionResistancePriority(.required, for: .horizontal)
    }

    let row = UIStackView(arrangedSubviews: [play, elapsed, timeline, remaining, mute, more])
    row.alignment = .center
    row.spacing = playbackGap
    row.translatesAutoresizingMaskIntoConstraints = false
    contentView.addSubview(row)
    NSLayoutConstraint.activate([
      row.topAnchor.constraint(equalTo: contentView.topAnchor),
      row.bottomAnchor.constraint(equalTo: contentView.bottomAnchor),
      row.leadingAnchor.constraint(equalTo: contentView.leadingAnchor),
      row.trailingAnchor.constraint(equalTo: contentView.trailingAnchor),
      row.heightAnchor.constraint(equalToConstant: playbackHeight),
      play.widthAnchor.constraint(equalToConstant: playbackHeight),
      play.heightAnchor.constraint(equalToConstant: playbackHeight),
      mute.widthAnchor.constraint(equalToConstant: playbackHeight),
      mute.heightAnchor.constraint(equalToConstant: playbackHeight),
      more.widthAnchor.constraint(equalToConstant: playbackHeight),
      more.heightAnchor.constraint(equalToConstant: playbackHeight),
    ])
    refresh()
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { fatalError("init(coder:) is not used") }

  deinit {
    if let ticks { player?.removeTimeObserver(ticks) }
  }

  var isPlaying: Bool { player?.timeControlStatus == .playing }

  var menuOpen: Bool { more.isOpen }

  func follow(_ next: AVPlayer?) {
    more.follow(next)
    guard next !== player else { return }
    if let ticks { player?.removeTimeObserver(ticks) }
    ticks = nil
    player = next
    scrubbing = false
    seeking = false
    resumes = false
    next?.isMuted = muted
    audio = next.map { PlaybackAudio($0) }
    status = next?.observe(\.timeControlStatus) { [weak self] _, _ in
      Task { @MainActor in
        self?.refresh()
        self?.onActivity()
      }
    }
    duration = next?.currentItem?.observe(\.duration) { [weak self] _, _ in
      Task { @MainActor in self?.refresh() }
    }
    ticks = next?.addPeriodicTimeObserver(forInterval: playbackTick, queue: .main) { [weak self] _ in
      MainActor.assumeIsolated { self?.refresh() }
    }
    refresh()
  }

  private func refresh() {
    let seconds = player?.currentItem?.duration.seconds ?? 0
    let length = seconds.isFinite ? seconds : 0
    timeline.isEnabled = length > 0
    timeline.maximumValue = Float(max(length, 1))
    if !scrubbing, !seeking { timeline.value = Float(player?.currentTime().seconds ?? 0) }
    let total = Int(length.rounded())
    let at = min(Int(timeline.value), total)
    elapsed.text = clock(at)
    remaining.text = "-" + clock(total - at)
    timeline.accessibilityValue = "\(clock(at)) of \(clock(total))"
    let paused = (player?.timeControlStatus ?? .paused) == .paused && !resumes
    label(play, paused ? "Play" : "Pause", symbol: paused ? "play.fill" : "pause.fill")
    label(mute, muted ? "Unmute" : "Mute", symbol: muted ? "speaker.slash.fill" : "speaker.wave.2.fill")
  }

  private func label(_ button: UIButton, _ name: String, symbol: String) {
    guard button.accessibilityLabel != name else { return }
    button.accessibilityLabel = name
    button.configuration?.image = UIImage(systemName: symbol)
  }

  private var ended: Bool { timeline.isEnabled && timeline.maximumValue - timeline.value < endedSeconds }

  private func togglePlay() {
    guard let player else { return }
    if player.timeControlStatus != .paused {
      player.pause()
      return
    }
    if ended { player.seek(to: .zero) }
    player.play()
  }

  private func toggleMute() {
    muted.toggle()
    player?.isMuted = muted
    refresh()
    onActivity()
  }

  private func beginScrub() {
    scrubbing = true
    resumes = resumes || player?.timeControlStatus != .paused
    audio?.held = resumes
    player?.pause()
    onActivity()
  }

  private func endScrub() {
    scrubbing = false
    seek()
  }

  private func resume() {
    guard !scrubbing, !seeking else { return }
    if resumes, !ended { player?.play() }
    resumes = false
    audio?.held = false
    refresh()
  }

  private func scrubbed() {
    if !seeking { seek() }
    refresh()
  }

  private func seek() {
    guard let player else { return }
    seeking = true
    latestSeek += 1
    let current = latestSeek
    let target = timeline.value
    let time = CMTime(seconds: Double(target), preferredTimescale: 600)
    player.seek(to: time, toleranceBefore: .zero, toleranceAfter: .zero) { [weak self] _ in
      Task { @MainActor in
        guard let self, self.player === player, self.latestSeek == current else { return }
        self.seeking = false
        if self.timeline.value != target { self.seek() } else { self.resume() }
      }
    }
  }
}

private final class VideoMenuButton: UIButton {
  private let onClose: () -> Void
  private var player: AVPlayer?
  private var captions: AVMediaSelectionGroup?
  private var reading: Task<Void, Never>?
  private(set) var isOpen = false

  init(configuration: UIButton.Configuration, onClose: @escaping () -> Void) {
    self.onClose = onClose
    super.init(frame: .zero)
    self.configuration = configuration
    showsMenuAsPrimaryAction = true
    menu = UIMenu(children: [
      UIDeferredMenuElement.uncached { [weak self] show in
        show([self?.speedMenu(), self?.captionsMenu()].compactMap { $0 })
      },
    ])
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { fatalError("init(coder:) is not used") }

  func follow(_ next: AVPlayer?) {
    guard next !== player else { return }
    player?.defaultRate = normalSpeed
    player = next
    captions = nil
    reading?.cancel()
    guard let asset = next?.currentItem?.asset else { return }
    reading = Task { [weak self] in
      let group = try? await asset.loadMediaSelectionGroup(for: .legible)
      guard !Task.isCancelled else { return }
      self?.captions = group
    }
  }

  private func speedMenu() -> UIMenu? {
    guard let player else { return nil }
    let speeds = playbackSpeeds.map { speed in
      UIAction(title: "\(speed.formatted())×", state: player.defaultRate == speed ? .on : .off) { _ in
        player.defaultRate = speed
        if player.timeControlStatus != .paused { player.rate = speed }
      }
    }
    return UIMenu(title: "Playback Speed", options: [.displayInline, .singleSelection], children: speeds)
  }

  private func captionsMenu() -> UIMenu? {
    guard let item = player?.currentItem, let captions else { return nil }
    let options = AVMediaSelectionGroup.mediaSelectionOptions(
      from: AVMediaSelectionGroup.playableMediaSelectionOptions(from: captions.options),
      withoutMediaCharacteristics: [.containsOnlyForcedSubtitles]
    )
    guard !options.isEmpty else { return nil }
    let selected = item.currentMediaSelection.selectedMediaOption(in: captions).flatMap { options.contains($0) ? $0 : nil }
    var choices = options.map { option in
      UIAction(title: option.displayName, state: option == selected ? .on : .off) { _ in
        item.select(option, in: captions)
      }
    }
    if captions.allowsEmptySelection {
      choices.insert(UIAction(title: "Off", state: selected == nil ? .on : .off) { _ in item.select(nil, in: captions) }, at: 0)
    }
    return UIMenu(title: "Captions", image: UIImage(systemName: "captions.bubble"), options: .singleSelection, children: choices)
  }

  override func contextMenuInteraction(
    _ interaction: UIContextMenuInteraction,
    willDisplayMenuFor configuration: UIContextMenuConfiguration,
    animator: (any UIContextMenuInteractionAnimating)?
  ) {
    super.contextMenuInteraction(interaction, willDisplayMenuFor: configuration, animator: animator)
    isOpen = true
  }

  override func contextMenuInteraction(
    _ interaction: UIContextMenuInteraction,
    willEndFor configuration: UIContextMenuConfiguration,
    animator: (any UIContextMenuInteractionAnimating)?
  ) {
    super.contextMenuInteraction(interaction, willEndFor: configuration, animator: animator)
    isOpen = false
    onClose()
  }
}

private final class CommentButton: UIButton {
  init() {
    super.init(frame: .zero)
    var glass = UIButton.Configuration.glass()
    glass.image = UIImage(named: "MessageSquare")
    glass.preferredSymbolConfigurationForImage = UIImage.SymbolConfiguration(pointSize: barSymbolSize, weight: .medium)
    glass.imagePadding = commentCountGap
    glass.cornerStyle = .capsule
    glass.baseForegroundColor = .label
    glass.contentInsets = NSDirectionalEdgeInsets(top: 0, leading: commentPadding, bottom: 0, trailing: commentPadding)
    glass.titleLineBreakMode = .byClipping
    glass.titleTextAttributesTransformer = UIConfigurationTextAttributesTransformer { words in
      var words = words
      words.font = .monospacedDigitSystemFont(ofSize: barSymbolSize, weight: .medium)
      return words
    }
    configuration = glass
    translatesAutoresizingMaskIntoConstraints = false
    accessibilityIdentifier = "picture-viewer-comments"
    NSLayoutConstraint.activate([
      widthAnchor.constraint(greaterThanOrEqualToConstant: barButtonSize),
      widthAnchor.constraint(lessThanOrEqualToConstant: commentMostWidth),
      heightAnchor.constraint(equalToConstant: barButtonSize),
    ])
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { fatalError("init(coder:) is not used") }

  func show(_ media: CommentedMedia?, count: Int?) {
    isHidden = media == nil
    let open = count ?? 0
    configuration?.title = open == 0 ? nil : open > commentMostCount ? "\(commentMostCount)+" : "\(open)"
    accessibilityLabel = count.map { "Comments, \($0)" } ?? "Comments"
  }
}

private final class PassThroughView: UIView {
  override func hitTest(_ point: CGPoint, with event: UIEvent?) -> UIView? {
    let hit = super.hitTest(point, with: event)
    return hit === self ? nil : hit
  }
}

private final class PassThroughStack: UIStackView {
  override func hitTest(_ point: CGPoint, with event: UIEvent?) -> UIView? {
    let hit = super.hitTest(point, with: event)
    return hit === self ? nil : hit
  }
}

final class PictureViewerController: UIPageViewController, UIPageViewControllerDataSource, UIPageViewControllerDelegate, UIGestureRecognizerDelegate {
  static weak var commented: PictureViewerController?

  let id = UUID().uuidString
  var counts: [String: Int] = [:] {
    didSet { showCount() }
  }
  private let report: (String, [String: Any?]) -> Void
  private let entries: [PictureEntry]
  private let drag = UIPanGestureRecognizer()
  private let pull = UIPanGestureRecognizer()
  private let cover = UIControl()
  private var sheet: CommentSheetController?
  private var commenting = false
  private var settling: UIViewPropertyAnimator?
  private var pulling = false
  private var pulledFrom: CGFloat = 0
  private weak var pullTouched: UIView?
  private var keyboardTop = CGFloat.greatestFiniteMagnitude
  private var appeared = false
  private var barsHidden = false
  private let topBar = PassThroughView()
  private var topBarTopConstraint: NSLayoutConstraint?
  private var barSideConstraints: [NSLayoutConstraint] = []
  private let titlePill = PictureTitlePill()
  private lazy var shareButton = barButton("square.and.arrow.up", weight: .medium, id: "picture-viewer-share", label: "Share") { [weak self] in
    self?.share()
  }
  private let commentButton = CommentButton()
  private let captionBox = UIVisualEffectView(effect: UIBlurEffect(style: .systemThinMaterial))
  private let captionLabel = UILabel()
  private let bottomBar = PassThroughStack()
  private let toolbar = PassThroughView()
  private lazy var playback = PlaybackBar { [weak self] in self?.restLater() }
  private var rest: Task<Void, Never>?
  private var sharing: Task<Void, Never>?
  private var scrubber: PictureScrubber?
  private var toolbarHeightConstraint: NSLayoutConstraint?
  private var bottomBarBottomConstraint: NSLayoutConstraint?
  private let decoded = NSCache<NSNumber, UIImage>()
  fileprivate var zoom: PictureZoom?

  init(entries: [PictureEntry], index: Int, report: @escaping (String, [String: Any?]) -> Void) {
    self.entries = entries
    self.report = report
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
      bottomBar.alpha = left
    }
  }

  override func viewDidLoad() {
    super.viewDidLoad()
    view.backgroundColor = .systemBackground

    drag.addTarget(self, action: #selector(dragged(_:)))
    drag.delegate = self
    view.addGestureRecognizer(drag)

    placeTopBar()
    placeBottomBar()
    placeCaption()
    placeComments()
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

  override func viewWillAppear(_ animated: Bool) {
    super.viewWillAppear(animated)
    updateChromeLayout()
    if let at = shown?.index { name(at) }
  }

  override func viewDidAppear(_ animated: Bool) {
    super.viewDidAppear(animated)
    appeared = true
    presentingViewController?.view.accessibilityElementsHidden = true
    reportShown()
  }

  override func viewWillDisappear(_ animated: Bool) {
    super.viewWillDisappear(animated)
    if isBeingDismissed { presentingViewController?.view.accessibilityElementsHidden = false }
    sharing?.cancel()
  }

  override func viewDidDisappear(_ animated: Bool) {
    super.viewDidDisappear(animated)
    if isBeingDismissed, sheet != nil { report("onClosed", ["viewer": id]) }
  }

  private func barButton(_ symbol: String, weight: UIImage.SymbolWeight, id: String, label: String, onPress: @escaping () -> Void) -> UIButton {
    var configuration = UIButton.Configuration.glass()
    configuration.image = UIImage(systemName: symbol, withConfiguration: UIImage.SymbolConfiguration(pointSize: barSymbolSize, weight: weight))
    configuration.cornerStyle = .capsule
    configuration.baseForegroundColor = .label
    let button = UIButton(configuration: configuration, primaryAction: UIAction { _ in onPress() })
    button.translatesAutoresizingMaskIntoConstraints = false
    button.accessibilityIdentifier = id
    button.accessibilityLabel = label
    NSLayoutConstraint.activate([
      button.widthAnchor.constraint(equalToConstant: barButtonSize),
      button.heightAnchor.constraint(equalToConstant: barButtonSize),
    ])
    return button
  }

  private func placeTopBar() {
    topBar.translatesAutoresizingMaskIntoConstraints = false
    view.addSubview(topBar)

    let close = barButton("xmark", weight: .semibold, id: "picture-viewer-close", label: "Close") { [weak self] in
      self?.dismiss(animated: true)
    }
    topBar.addSubview(close)
    topBar.addSubview(titlePill)

    let top = topBar.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor)
    topBarTopConstraint = top
    let sides = [
      topBar.leadingAnchor.constraint(equalTo: view.leadingAnchor),
      view.trailingAnchor.constraint(equalTo: topBar.trailingAnchor),
    ]
    barSideConstraints += sides
    let centered = titlePill.centerXAnchor.constraint(equalTo: topBar.centerXAnchor)
    centered.priority = .defaultLow
    let level = titlePill.centerYAnchor.constraint(equalTo: close.centerYAnchor)
    level.priority = .defaultHigh

    NSLayoutConstraint.activate(sides + [
      top,

      close.leadingAnchor.constraint(equalTo: topBar.leadingAnchor),
      close.topAnchor.constraint(equalTo: topBar.topAnchor),
      close.bottomAnchor.constraint(equalTo: topBar.bottomAnchor),

      centered,
      level,
      titlePill.topAnchor.constraint(greaterThanOrEqualTo: topBar.topAnchor, constant: -titlePillVerticalPadding),
      titlePill.leadingAnchor.constraint(greaterThanOrEqualTo: close.trailingAnchor, constant: topBarItemGap),
      titlePill.trailingAnchor.constraint(lessThanOrEqualTo: topBar.trailingAnchor, constant: -(barButtonSize + topBarItemGap)),
    ])
  }

  private func updateChromeLayout() {
    let compact = isCompactVertical
    titlePill.setCompact(compact)
    topBarTopConstraint?.constant = compact ? systemBarCompactTopInset : 0
    for side in barSideConstraints { side.constant = compact ? systemBarCompactSideInset : systemBarSideInset }
    toolbarHeightConstraint?.constant = compact ? toolbarCompactHeight : toolbarHeight
    bottomBarBottomConstraint?.constant = bottomInset
    topBar.isHidden = barsHidden
    topBar.alpha = barsHidden || commenting ? 0 : 1
  }

  private var bottomInset: CGFloat { isCompactVertical ? -toolbarCompactBottomInset : 0 }

  private func placeBottomBar() {
    bottomBar.axis = .vertical
    bottomBar.alignment = .center
    bottomBar.spacing = playbackGap
    bottomBar.translatesAutoresizingMaskIntoConstraints = false
    view.addSubview(bottomBar)

    bottomBar.addArrangedSubview(playback)
    let wide = playback.widthAnchor.constraint(equalTo: bottomBar.widthAnchor, constant: -playbackMargin * 2)
    wide.priority = .defaultHigh
    let bottom = bottomBar.bottomAnchor.constraint(equalTo: view.safeAreaLayoutGuide.bottomAnchor, constant: bottomInset)
    bottom.priority = UILayoutPriority(999)
    bottomBarBottomConstraint = bottom
    NSLayoutConstraint.activate([
      bottomBar.leadingAnchor.constraint(equalTo: view.leadingAnchor),
      bottomBar.trailingAnchor.constraint(equalTo: view.trailingAnchor),
      bottomBar.bottomAnchor.constraint(lessThanOrEqualTo: view.bottomAnchor, constant: -toolbarLeastBottomInset),
      bottom,
      wide,
      playback.widthAnchor.constraint(lessThanOrEqualToConstant: playbackMostWidth),
    ])
    placeToolbar()
  }

  private func placeToolbar() {
    bottomBar.addArrangedSubview(toolbar)
    toolbar.addSubview(shareButton)
    toolbar.addSubview(commentButton)
    let height = toolbar.heightAnchor.constraint(equalToConstant: toolbarHeight)
    toolbarHeightConstraint = height
    let sides = [
      shareButton.leadingAnchor.constraint(equalTo: view.leadingAnchor),
      view.trailingAnchor.constraint(equalTo: commentButton.trailingAnchor),
    ]
    barSideConstraints += sides
    NSLayoutConstraint.activate(sides + [
      height,
      toolbar.widthAnchor.constraint(equalTo: bottomBar.widthAnchor),
      shareButton.centerYAnchor.constraint(equalTo: toolbar.centerYAnchor),
      commentButton.centerYAnchor.constraint(equalTo: toolbar.centerYAnchor),
    ])

    guard entries.count > 1 else { return }
    let strip = PictureScrubber(entries: entries, index: shown?.index ?? 0) { [weak self] target in
      self?.jump(to: target)
    }
    strip.translatesAutoresizingMaskIntoConstraints = false
    toolbar.addSubview(strip)
    let room = commentMostWidth + toolbarItemGap
    NSLayoutConstraint.activate([
      strip.topAnchor.constraint(equalTo: toolbar.topAnchor),
      strip.bottomAnchor.constraint(equalTo: toolbar.bottomAnchor),
      strip.leadingAnchor.constraint(equalTo: shareButton.leadingAnchor, constant: room),
      strip.trailingAnchor.constraint(equalTo: commentButton.trailingAnchor, constant: -room),
    ])
    scrubber = strip
  }

  override func viewDidLayoutSubviews() {
    super.viewDidLayoutSubviews()
    (shown as? PicturePage)?.keepLiveText(above: chromeRoom)
    layoutComments()
    let wraps = min(view.layoutMarginsGuide.layoutFrame.width, captionMostWidth) - captionPadding * 2
    guard wraps > 0, captionLabel.preferredMaxLayoutWidth != wraps else { return }
    captionLabel.preferredMaxLayoutWidth = wraps
    view.setNeedsLayout()
  }

  private var chromeRoom: CGFloat {
    let top: UIView = shown?.entry.caption == nil ? bottomBar : captionBox
    return view.bounds.height - top.frame.minY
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
    NSLayoutConstraint.activate([
      captionLabel.topAnchor.constraint(equalTo: captionBox.contentView.topAnchor, constant: captionPadding),
      captionLabel.bottomAnchor.constraint(equalTo: captionBox.contentView.bottomAnchor, constant: -captionPadding),
      captionLabel.leadingAnchor.constraint(equalTo: captionBox.contentView.leadingAnchor, constant: captionPadding),
      captionLabel.trailingAnchor.constraint(equalTo: captionBox.contentView.trailingAnchor, constant: -captionPadding),
      captionBox.centerXAnchor.constraint(equalTo: view.centerXAnchor),
      captionBox.leadingAnchor.constraint(greaterThanOrEqualTo: margins.leadingAnchor),
      captionBox.trailingAnchor.constraint(lessThanOrEqualTo: margins.trailingAnchor),
      captionBox.bottomAnchor.constraint(equalTo: bottomBar.topAnchor, constant: -captionGap),
      captionBox.topAnchor.constraint(greaterThanOrEqualTo: topBar.bottomAnchor, constant: captionGap),
      captionBox.topAnchor.constraint(greaterThanOrEqualTo: titlePill.bottomAnchor, constant: captionGap),
      widest,
    ])
  }

  private func page(_ index: Int) -> ViewerPage {
    if entries[index].kind == .video {
      return VideoPage(entry: entries[index], index: index, onTap: { [weak self] in self?.toggleBars() })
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
    if shown?.index == index { zoom?.sharpen(image) }
  }

  private func jump(to index: Int) {
    guard entries.indices.contains(index), shown?.index != index else { return }
    sharing?.cancel()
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
    showCount()
    reportShown()
    viewIfLoaded?.setNeedsLayout()
    follow((shown as? VideoPage)?.player)
  }

  private func follow(_ player: AVPlayer?) {
    let appears = playback.isHidden && player != nil
    playback.hideOnce(player == nil)
    playback.follow(player)
    restLater()
    guard appears else { return }
    playback.alpha = 0
    UIView.animate(withDuration: barFadeSeconds) { self.playback.alpha = 1 }
  }

  private func restLater() {
    rest?.cancel()
    guard playback.isPlaying, !barsHidden, !commenting, !UIAccessibility.isVoiceOverRunning else { return }
    rest = Task { [weak self] in
      try? await Task.sleep(for: .seconds(restSeconds))
      guard !Task.isCancelled, let self else { return }
      if self.presentedViewController != nil || self.playback.menuOpen || [.began, .changed].contains(self.drag.state) {
        self.restLater()
      } else {
        self.toggleBars()
      }
    }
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
      pending.setChromeHidden(barsHidden, animated: true)
      (pending as? PicturePage)?.keepLiveText(above: chromeRoom)
    }
  }

  func pageViewController(_ pageViewController: UIPageViewController, didFinishAnimating finished: Bool, previousViewControllers: [UIViewController], transitionCompleted completed: Bool) {
    shown?.setChromeHidden(barsHidden, animated: true)
    if completed, let at = shown?.index {
      sharing?.cancel()
      name(at)
      scrubber?.select(at, animated: true, notify: false)
    }
  }

  private func toggleBars() {
    barsHidden.toggle()
    let hiding = barsHidden
    let captioned = shown?.entry.caption != nil
    for case let page as ViewerPage in children {
      page.setChromeHidden(hiding, animated: true)
    }
    shown?.setChromeHidden(hiding, animated: true)
    if !hiding {
      topBar.alpha = 0
      topBar.isHidden = false
      captionBox.alpha = 0
      captionBox.isHidden = !captioned
      bottomBar.alpha = 0
      bottomBar.isHidden = false
      view.layoutIfNeeded()
    }
    UIView.animate(withDuration: barFadeSeconds, animations: {
      self.topBar.alpha = hiding ? 0 : 1
      self.captionBox.alpha = hiding ? 0 : 1
      self.bottomBar.alpha = hiding ? 0 : 1
      self.view.backgroundColor = self.ground
      self.setNeedsStatusBarAppearanceUpdate()
      self.setNeedsUpdateOfHomeIndicatorAutoHidden()
    }, completion: { _ in
      guard hiding, self.barsHidden else { return }
      self.topBar.isHidden = true
      self.captionBox.isHidden = true
      self.bottomBar.isHidden = true
    })
    restLater()
  }

  func gestureRecognizer(_ gesture: UIGestureRecognizer, shouldReceive touch: UITouch) -> Bool {
    if gesture === pull { pullTouched = touch.view }
    guard gesture === drag else { return true }
    if !topBar.isHidden, let touched = touch.view, touched.isDescendant(of: topBar) {
      return false
    }
    if !bottomBar.isHidden, let touched = touch.view, touched.isDescendant(of: bottomBar) {
      return false
    }
    return true
  }

  func gestureRecognizerShouldBegin(_ gesture: UIGestureRecognizer) -> Bool {
    if gesture === pull { return pullBegins() }
    guard gesture === drag else { return true }
    let velocity = drag.velocity(in: view)
    return !commenting && !(shown?.zoomedIn ?? false) && velocity.y > 0 && abs(velocity.y) > abs(velocity.x)
  }

  func gestureRecognizer(_ gesture: UIGestureRecognizer, shouldBeRequiredToFailBy other: UIGestureRecognizer) -> Bool {
    guard gesture === pull, commenting, let sheet, let scroller = other.view as? UIScrollView else { return false }
    return other === scroller.panGestureRecognizer && scroller.isDescendant(of: sheet.view)
  }

  override func accessibilityPerformEscape() -> Bool {
    guard commenting else { return super.accessibilityPerformEscape() }
    setCommenting(false)
    return true
  }

  @objc private func dragged(_ gesture: UIPanGestureRecognizer) {
    let moved = gesture.translation(in: view)
    let progress = min(1, max(0, moved.y / view.bounds.height))
    switch gesture.state {
    case .began:
      finishSettling()
      view.endEditing(true)
      shown?.setChromeHidden(true, animated: false)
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
      } completion: { _ in
        guard ![.began, .changed].contains(self.drag.state) else { return }
        self.shown?.setChromeHidden(self.barsHidden, animated: true)
      }
    default:
      break
    }
  }

  private func share() {
    guard let page = shown else { return }
    let entry = page.entry
    if entry.source.isFileURL {
      present(sharing: entry.source)
    } else if entry.kind == .video {
      shareDownloaded(entry)
    } else if let image = page.image {
      present(sharing: image)
    }
  }

  private func shareDownloaded(_ entry: PictureEntry) {
    showDownloading(true)
    sharing = Task { [weak self] in
      let result: Result<URL, any Error>
      do { result = .success(try await downloadedVideo(entry)) } catch { result = .failure(error) }
      let file = try? result.get()
      let discard = { if let file { try? FileManager.default.removeItem(at: file.deletingLastPathComponent()) } }
      self?.showDownloading(false)
      guard let self, !Task.isCancelled else { return discard() }
      guard let file else { return self.showDownloadFailure() }
      self.present(sharing: file, onFinish: discard)
    }
  }

  private func showDownloading(_ downloading: Bool) {
    shareButton.configuration?.showsActivityIndicator = downloading
    shareButton.isEnabled = !downloading
  }

  private func showDownloadFailure() {
    let alert = UIAlertController(title: "Could not download the video. Try again.", message: nil, preferredStyle: .alert)
    alert.addAction(UIAlertAction(title: "OK", style: .default))
    present(alert, animated: true)
  }

  private func present(sharing item: Any, onFinish: @escaping () -> Void = {}) {
    let sheet = UIActivityViewController(activityItems: [item], applicationActivities: nil)
    sheet.popoverPresentationController?.sourceItem = shareButton
    sheet.completionWithItemsHandler = { activity, completed, _, _ in
      if completed || activity == nil { onFinish() }
    }
    present(sheet, animated: true)
  }
}

extension PictureViewerController {
  private func placeComments() {
    guard entries.contains(where: { $0.media != nil }) else { return }
    commentButton.addAction(UIAction { [weak self] _ in self?.setCommenting(true) }, for: .primaryActionTriggered)

    cover.frame = view.bounds
    cover.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    cover.isHidden = true
    cover.isAccessibilityElement = true
    cover.accessibilityTraits = .button
    cover.accessibilityIdentifier = "picture-viewer-restore"
    cover.accessibilityLabel = "Close comments"
    cover.addAction(UIAction { [weak self] _ in self?.setCommenting(false) }, for: .touchUpInside)
    view.addSubview(cover)

    let sheet = CommentSheetController()
    addChild(sheet)
    view.addSubview(sheet.view)
    sheet.didMove(toParent: self)
    sheet.view.accessibilityElementsHidden = true
    self.sheet = sheet

    pull.addTarget(self, action: #selector(pulled(_:)))
    pull.delegate = self
    view.addGestureRecognizer(pull)
    NotificationCenter.default.addObserver(
      self, selector: #selector(keyboardWillMove(_:)), name: UIResponder.keyboardWillChangeFrameNotification, object: nil)
    Self.commented = self
  }

  func hostComments(_ content: UIView, ground: UIColor?, grabber: UIColor?) {
    sheet?.host(content, ground: ground, grabberColor: grabber)
  }

  private func showCount() {
    let media = shown?.entry.media
    commentButton.show(media, count: media.flatMap { counts[$0.id] })
  }

  private func reportShown() {
    guard appeared, sheet != nil else { return }
    let media = shown?.entry.media
    report("onShown", ["viewer": id, "mediaIds": entries.compactMap(\.media?.id), "id": media?.id, "name": media?.name])
  }

  private var commentRoom: CommentRoom {
    CommentRoom(bounds: view.bounds, safe: view.safeAreaInsets, keyboardTop: keyboardTop)
  }

  private func sheetTravel(_ room: CommentRoom) -> CGFloat { view.bounds.height - room.sheet.minY }

  private func setCommenting(_ open: Bool, velocity: CGFloat = 0) {
    guard let sheet else { return }
    let changed = commenting != open
    commenting = open
    cover.isHidden = !open
    sheet.view.accessibilityElementsHidden = !open
    if open {
      rest?.cancel()
      shown?.setChromeHidden(true, animated: false)
    } else {
      view.endEditing(true)
    }
    settleComments(velocity: velocity)
    if changed { report("onComments", ["viewer": id, "open": open]) }
  }

  private func settleComments(velocity: CGFloat) {
    settling?.stopAnimation(true)
    settling = nil
    guard !UIAccessibility.isReduceMotionEnabled else {
      restComments()
      commentsSettled()
      return
    }
    let spring = commentSpring(velocity: velocity)
    spring.addAnimations { self.restComments() }
    spring.addCompletion { [weak self] _ in self?.commentsSettled() }
    settling = spring
    spring.startAnimation()
  }

  private func restComments() {
    if commenting { shown?.resetZoom() }
    layComments(commenting ? 1 : 0)
  }

  private func finishSettling() {
    guard let settling else { return }
    settling.stopAnimation(false)
    settling.finishAnimation(at: .end)
  }

  private func commentsSettled() {
    settling = nil
    if commenting {
      layoutComments()
      UIAccessibility.post(notification: .screenChanged, argument: sheet?.view)
    } else {
      shown?.unround()
      shown?.setChromeHidden(barsHidden, animated: true)
      restLater()
      UIAccessibility.post(notification: .screenChanged, argument: commentButton)
    }
  }

  private func layoutComments() {
    guard let sheet else { return }
    let room = commentRoom
    sheet.place(room)
    guard settling == nil, !pulling else { return }
    if commenting {
      layComments(1)
    } else {
      sheet.view.transform = CGAffineTransform(translationX: 0, y: sheetTravel(room))
    }
  }

  private func layComments(_ open: CGFloat) {
    let room = commentRoom
    sheet?.view.transform = CGAffineTransform(translationX: 0, y: sheetTravel(room) * (1 - open))
    shrinkPicture(open, into: room.picture)
    let bars = max(0, 1 - open * 2)
    topBar.alpha = bars
    captionBox.alpha = bars
    bottomBar.alpha = bars
  }

  private func shrinkPicture(_ open: CGFloat, into room: CGRect) {
    guard let page = shown else { return }
    let rest = page.restingFrame()
    guard rest.width > 0, rest.height > 0 else { return }
    let least = min(1, room.width / rest.width, room.height / rest.height)
    let scale = 1 + (least - 1) * open
    let middle = CGPoint(
      x: rest.midX + (room.midX - rest.midX) * open,
      y: rest.midY + (room.midY - rest.midY) * open)
    page.carry(CGAffineTransform(
      translationX: middle.x - view.bounds.midX - (rest.midX - view.bounds.midX) * scale,
      y: middle.y - view.bounds.midY - (rest.midY - view.bounds.midY) * scale).scaledBy(x: scale, y: scale))
    page.round(shrunkCornerRadius * open / max(scale, 0.01))
  }

  private func pullBegins() -> Bool {
    guard commenting, let sheet else { return false }
    let velocity = pull.velocity(in: view)
    return velocity.y > 0 && velocity.y > abs(velocity.x) && !sheet.scrolled(from: pullTouched)
  }

  @objc private func pulled(_ gesture: UIPanGestureRecognizer) {
    guard let sheet else { return }
    let travel = sheetTravel(commentRoom)
    guard travel > 0 else { return }
    let down = min(travel, max(0, pulledFrom + gesture.translation(in: view).y))
    switch gesture.state {
    case .began:
      view.endEditing(true)
      settling?.stopAnimation(true)
      settling = nil
      pulling = true
      pulledFrom = sheet.view.transform.ty
    case .changed:
      layComments(1 - down / travel)
    case .ended, .cancelled:
      pulling = false
      let speed = gesture.velocity(in: view).y
      let closes = gesture.state == .ended && speed > -flingToRest && (down > travel * pullToClose || speed > flingToRest)
      let left = closes ? travel - down : down
      setCommenting(!closes, velocity: left < 1 ? 0 : (closes ? speed : -speed) / left)
    default:
      break
    }
  }

  @objc private func keyboardWillMove(_ note: Notification) {
    guard let end = note.userInfo?[UIResponder.keyboardFrameEndUserInfoKey] as? CGRect, let window = view.window else { return }
    let was = commentRoom.picture
    keyboardTop = view.convert(window.convert(end, from: window.screen.coordinateSpace), from: window).minY
    guard commenting, !pulling, commentRoom.picture != was else { return }
    let seconds = note.userInfo?[UIResponder.keyboardAnimationDurationUserInfoKey] as? TimeInterval ?? 0
    UIView.animate(withDuration: seconds, delay: 0, options: .beginFromCurrentState) {
      self.shrinkPicture(1, into: self.commentRoom.picture)
    }
  }

  func close(_ onClosed: @escaping () -> Void) {
    view.endEditing(true)
    guard presentingViewController != nil, !isBeingDismissed else { return onClosed() }
    dismiss(animated: true, completion: onClosed)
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
  @Field var mediaId: String?
  @Field var mediaName: String?
  @Field var startSeconds: Double?
  @Field var markAsset: String?
  @Field var markInkLight: String?
  @Field var markInkDark: String?
  @Field var markEmoji: String?
}

private final class PictureZoom: NSObject, UIViewControllerTransitioningDelegate, UIViewControllerAnimatedTransitioning {
  private weak var viewer: PictureViewerController?
  private let thumbnail: () -> Thumbnail?
  private var opening = true
  private weak var flying: UIImageView?

  init(viewer: PictureViewerController, thumbnail: @escaping () -> Thumbnail?) {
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

  func sharpen(_ image: UIImage) {
    if opening { flying?.image = image }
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
      found.view.window != nil && found.view.convert(found.view.bounds, to: container).intersects(container.bounds) ? found : nil
    }
    let picture = viewer?.image ?? drawn?.image
    let from = drawn.map { $0.view.convert($0.picture, to: container) }
    let to = opening ? picture.map { fitted($0.size, in: container.bounds) } : viewer?.pictureFrame(in: container)
    let flying = UIImageView(image: picture)
    flying.contentMode = .scaleAspectFill
    flying.clipsToBounds = true
    let flies = !UIAccessibility.isReduceMotionEnabled && picture != nil && from != nil && to != nil
    if flies, let from, let to {
      flying.frame = opening ? from : to
      container.addSubview(flying)
      drawn?.view.isHidden = true
      viewer?.hidePicture(true)
    }
    page?.alpha = opening ? 0 : 1

    let landing = UIImageView(image: !opening && viewer?.shown?.entry.kind == .video ? drawn?.image : nil)
    landing.frame = flying.bounds
    landing.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    landing.alpha = 0
    flying.addSubview(landing)

    let animator = UIViewPropertyAnimator(duration: zoomSeconds, dampingRatio: 0.9) {
      if flies, let from, let to { flying.frame = self.opening ? to : from }
      landing.alpha = 1
      page?.alpha = self.opening ? 1 : 0
    }
    self.flying = flying
    animator.addCompletion { _ in
      flying.removeFromSuperview()
      drawn?.view.isHidden = false
      self.viewer?.hidePicture(false)
      context.completeTransition(true)
    }
    animator.startAnimation()
  }
}

public final class PictureViewerModule: Module {
  public func definition() -> ModuleDefinition {
    Name("PictureViewer")

    Events("onShown", "onComments", "onClosed")

    View(MediaCommentsView.self) {
      Prop("viewer") { (view: MediaCommentsView, viewer: String) in
        view.viewer = viewer
      }

      Prop("counts") { (view: MediaCommentsView, counts: [String: Int]) in
        view.counts = counts
      }

      Prop("ground") { (view: MediaCommentsView, ground: UIColor?) in
        view.ground = ground
      }

      Prop("grabber") { (view: MediaCommentsView, grabber: UIColor?) in
        view.grabber = grabber
      }

      OnViewDidUpdateProps { (view: MediaCommentsView) in
        view.standInViewer()
      }
    }

    AsyncFunction("close") { (viewer: String, promise: Promise) in
      guard let shown = PictureViewerController.commented, shown.id == viewer else { return promise.resolve() }
      shown.close { promise.resolve() }
    }.runOnQueue(.main)

    AsyncFunction("show") { [weak self] (pictures: [ShownPicture], index: Int) -> Bool in
      guard pictures.indices.contains(index) else { return false }

      guard let window = keyWindow(), let presenter = topmost(window) else {
        NSLog("The picture viewer found no window to stand over.")
        return false
      }

      guard presenter.viewIfLoaded?.window != nil, presenter.presentedViewController == nil else {
        NSLog("The picture viewer would not be presented over %@.", String(describing: type(of: presenter)))
        return false
      }

      let entries = pictures.enumerated().compactMap { at, shown -> PictureEntry? in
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
          let emoji = shown.markEmoji.flatMap { $0.isEmpty ? nil : $0 }
          return TitleMark(asset: asset, ink: ink, emoji: emoji)
        }
        guard let kind = ViewedKind(rawValue: shown.kind) else { return nil }
        let first = switch kind {
        case .picture: thumbnail(at: place, under: presenter.view, in: window)?.image
        case .video: at == index ? videoThumbnail(of: source, at: place, under: presenter.view)?.image : nil
        }
        return PictureEntry(kind: kind, headers: shown.headers ?? [:], source: source, place: place, title: shown.title, subtitle: shown.subtitle, caption: caption, media: shown.mediaId.map { CommentedMedia(id: $0, name: shown.mediaName ?? "") }, startSeconds: shown.startSeconds, mark: mark, first: first)
      }
      guard entries.count == pictures.count else { return false }

      let viewer = PictureViewerController(entries: entries, index: index) { [weak self] event, body in
        self?.sendEvent(event, body)
      }
      viewer.modalPresentationStyle = .overFullScreen
      viewer.modalPresentationCapturesStatusBarAppearance = true

      let zoom = PictureZoom(viewer: viewer) { [weak viewer, weak window, weak presenter] in
        let entry = entries[viewer?.shown?.index ?? index]
        guard let window, let root = presenter?.view else { return nil }
        if entry.kind == .video { return videoThumbnail(of: entry.source, at: entry.place, under: root) }
        return thumbnail(at: entry.place, under: root, in: window).map { Thumbnail(view: $0, image: $0.image, picture: $0.bounds) }
      }
      viewer.zoom = zoom
      viewer.transitioningDelegate = zoom

      presenter.present(viewer, animated: true)
      return true
    }.runOnQueue(.main)
  }
}
