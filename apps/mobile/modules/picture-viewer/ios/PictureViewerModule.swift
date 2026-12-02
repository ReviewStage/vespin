// PictureViewerModule.swift -- a picture a message carried, opened full screen as Photos opens one: zoomed out of the thumbnail pressed, drawn at once from the bitmap the thumbnail already shows, then sharpened to its full size.
//
// Quick Look held its presentation until it had read its file, so a press
// waited 0.9 to 1.7 seconds before anything moved. This viewer stands on the
// next frame: the press hands the thumbnail's place on screen, the viewer
// finds the image view drawn there and takes its decoded image as its first
// frame, and grows from it as Photos' does, the picture flying from the
// thumbnail's place while the page fades in; a drag down shrinks it and lets
// the page behind show through, and a release closes it back into its
// thumbnail. Note that the zoom is the viewer's own (`PictureZoom`) rather
// than UIKit's `.zoom` transition, which never finished out of the app's
// thumbnails on iOS 27, leaving the picture hidden behind it. The picture's full
// size is read and decoded off the main thread and swapped in once it lands.
// A pinch or a double tap zooms, a zoomed picture pans only across itself
// and its edge hands a swipe on to the next, a tap fades the bars and the
// status bar out or in, even over a screenshot's words, the bar names who
// showed it and when, its caption stands over the foot of the screen above
// the toolbar and fades with the bars, and Share opens the system's sheet,
// which holds Copy and Save Image. A swipe sideways steps through the other
// pictures of the same thread, message, or description, and the text in a picture, such as a
// screenshot's, can be selected and copied with Live Text. Files other than
// pictures still open in Quick Look.

import ExpoModulesCore
import UIKit
import VisionKit

/// The most a picture zooms past fitting the screen.
private let mostZoom: CGFloat = 4

/// How far a double tap zooms in.
private let doubleTapZoom: CGFloat = 2.5

/// How long the bars fade out or in on a tap, in seconds.
private let barFadeSeconds: TimeInterval = 0.25

/// How far up the view tree a thumbnail's image view is looked for from the view a press lands on.
private let ancestorReach = 6

/// The foreground scene's key window, which the viewer stands over.
private func keyWindow() -> UIWindow? {
  let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
  let front = scenes.filter { $0.activationState == .foregroundActive }
  return front.flatMap(\.windows).first(where: \.isKeyWindow)
    ?? scenes.flatMap(\.windows).first(where: \.isKeyWindow)
}

/// The controller on top of the window, which presents the viewer.
private func topmost(_ window: UIWindow) -> UIViewController? {
  var top = window.rootViewController
  while let shown = top?.presentedViewController, !shown.isBeingDismissed { top = shown }
  return top
}

/// The image view under `view` drawing an image across most of `place`, in window points, the deepest first.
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

/// Every image view under `view` drawing an image at `size`, give or take a point.
private func imageViews(under view: UIView, sized size: CGSize) -> [UIImageView] {
  let own = (view as? UIImageView).flatMap { drawn in
    drawn.image != nil && abs(drawn.bounds.width - size.width) < 1 && abs(drawn.bounds.height - size.height) < 1 ? drawn : nil
  }
  return (own.map { [$0] } ?? []) + view.subviews.filter { !$0.isHidden }.flatMap { imageViews(under: $0, sized: size) }
}

/// The thumbnail drawn at `place` in the window: the image view the press landed on or one near it, or else the image view of the thumbnail's size nearest the place.
/// Note that the fallback matters where React Native measures a thumbnail against its own root view rather than the window, as in an iPad split view's detail column, so the place stands shifted by the column's offset while its size holds.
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

/// How long the zoom in and out runs, in seconds, about as long as Photos' own.
private let zoomSeconds: TimeInterval = 0.36

/// How far a drag down runs, in points, before a release closes the picture rather than letting it spring back.
private let dragToClose: CGFloat = 110

/// How fast a drag down flings, in points a second, that closes the picture however short it ran.
private let flingToClose: CGFloat = 800

/// The rect a picture of `size` stands in fitted whole inside `rect`, centered.
private func fitted(_ size: CGSize, in rect: CGRect) -> CGRect {
  guard size.width > 0, size.height > 0 else { return rect }
  let scale = min(rect.width / size.width, rect.height / size.height)
  let fit = CGSize(width: size.width * scale, height: size.height * scale)
  return CGRect(x: rect.midX - fit.width / 2, y: rect.midY - fit.height / 2, width: fit.width, height: fit.height)
}

/// The picture's bytes at `url`: a file, a `data:` address, or a web address.
private func bytes(at url: URL) async throws -> Data {
  if url.isFileURL || url.scheme == "data" { return try Data(contentsOf: url) }
  return try await URLSession.shared.data(from: url).0
}

/// Space between two pictures as a swipe pages from one to the next, as Photos stands them apart.
private let pageGap: CGFloat = 20

/// How far the caption's words stand inside its box, in points.
private let captionPadding: CGFloat = 10

/// How far the caption's box stands above the toolbar, in points.
private let captionGap: CGFloat = 8

/// The widest the caption's box stands, in points, so its lines stay readable on an iPad.
private let captionMostWidth: CGFloat = 560

/// One picture of the set: where it is read from, its thumbnail's place in the window, the bar's words, its caption, and the bitmap its thumbnail draws, where it is on screen.
struct PictureEntry {
  let source: URL
  let place: CGRect
  let title: String
  let subtitle: String?
  let caption: String?
  let first: UIImage?
}

/// One picture full screen: a scroll view zooming its image, read at full size and decoded off the main thread, with Live Text over it.
final class PicturePage: UIViewController, UIScrollViewDelegate, UIGestureRecognizerDelegate {
  let entry: PictureEntry
  let index: Int
  private let scroll = UIScrollView()
  private let imageView = UIImageView()
  private let liveText = ImageAnalysisInteraction()
  private let tap = UITapGestureRecognizer()
  private let doubleTap = UITapGestureRecognizer()
  /// Whether words stood selected as the tap's touch came down, before Live Text's own tap cleared them.
  private var selectedAtTouch = false
  private let onTap: () -> Void

  init(entry: PictureEntry, index: Int, onTap: @escaping () -> Void) {
    self.entry = entry
    self.index = index
    self.onTap = onTap
    super.init(nibName: nil, bundle: nil)
    imageView.image = entry.first
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { fatalError("init(coder:) is not used") }

  /// Whether the picture stands zoomed in, which a drag pans rather than closes.
  var zoomedIn: Bool { isViewLoaded && scroll.zoomScale > scroll.minimumZoomScale + 0.01 }

  /// The picture as drawn now: its full size once read, its thumbnail's before.
  var image: UIImage? { imageView.image }

  /// Where the picture itself stands in `space`, fitted inside the screen and moved as a drag moves it; none before it has an image.
  func pictureFrame(in space: UIView) -> CGRect? {
    guard let image = imageView.image else { return nil }
    return imageView.convert(fitted(image.size, in: imageView.bounds), to: space)
  }

  /// Hides the picture while the zoom flies its copy, and shows it once it lands.
  func hidePicture(_ hidden: Bool) { imageView.isHidden = hidden }

  /// Moves and shrinks the picture as a drag down carries it.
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
    // Note that a turn of the device fits the picture anew while it isn't zoomed, and centers it anew at its zoom while it is, so none of it stands out of reach.
    if zoomedIn { centerPicture() } else { fitPicture() }
  }

  /// Sizes the image view to the picture fitted inside the screen, so a zoom pans across the picture alone and stops at its edges, where a swipe goes on to the next page.
  private func fitPicture() {
    scroll.zoomScale = scroll.minimumZoomScale
    let size = imageView.image.map { fitted($0.size, in: scroll.bounds).size } ?? scroll.bounds.size
    imageView.frame = CGRect(origin: .zero, size: size)
    scroll.contentSize = size
    centerPicture()
  }

  /// Centers the picture on any side where it stands narrower than the screen, as it does unzoomed or zoomed only a little.
  private func centerPicture() {
    let x = max(0, (scroll.bounds.width - scroll.contentSize.width) / 2)
    let y = max(0, (scroll.bounds.height - scroll.contentSize.height) / 2)
    imageView.center = CGPoint(x: scroll.contentSize.width / 2 + x, y: scroll.contentSize.height / 2 + y)
  }

  func scrollViewDidZoom(_ scrollView: UIScrollView) { centerPicture() }

  override func viewDidDisappear(_ animated: Bool) {
    super.viewDidDisappear(animated)
    // Note that a page swiped away stands unzoomed when it comes back, as Photos' do.
    scroll.setZoomScale(scroll.minimumZoomScale, animated: false)
  }

  func viewForZooming(in scrollView: UIScrollView) -> UIView? { imageView }

  /// Reads the picture at its full size and decodes it off the main thread, then draws it in the thumbnail's place and reads its words for Live Text.
  private func readFullSize() {
    let source = entry.source
    // Note that the read and the decode run detached from the main actor, so the zoom never waits on a large picture's bytes.
    let read = Task.detached(priority: .userInitiated) { () -> UIImage? in
      guard let decoded = UIImage(data: try await bytes(at: source)) else { return nil }
      return await decoded.byPreparingForDisplay() ?? decoded
    }
    Task { [weak self] in
      do {
        guard let ready = try await read.value, let self else { return }
        imageView.image = ready
        // Note that a picture opened with no thumbnail to draw from is fitted only now that its size is known.
        if !zoomedIn { fitPicture() }
        await readWords(of: ready)
      } catch {
        NSLog("The picture viewer could not read its picture at full size.")
      }
    }
  }

  /// Finds the words standing in the picture, so a long press selects them as Photos' Live Text does; nothing where the device can't.
  private func readWords(of image: UIImage) async {
    guard ImageAnalyzer.isSupported else { return }
    do {
      let analysis = try await ImageAnalyzer().analyze(image, configuration: ImageAnalyzer.Configuration([.text]))
      guard analysis.hasResults(for: .text) else { return }
      // Note that Live Text joins the image view only once it has found words, so a picture with none, or a device that reads none, keeps the image view as it stands; and that the image view then takes touches so the words can be selected.
      liveText.analysis = analysis
      liveText.preferredInteractionTypes = .automatic
      imageView.isUserInteractionEnabled = true
      imageView.addInteraction(liveText)
    } catch {
      NSLog("The picture viewer could not read the words in its picture.")
    }
  }

  /// Whether `gesture` is one of Live Text's, which stand on the views it lays inside the image view rather than on the image view itself.
  private func isLiveText(_ gesture: UIGestureRecognizer) -> Bool {
    gesture.view?.isDescendant(of: imageView) ?? false
  }

  /// Note that the tap recognizes beside Live Text's own, which stands over the whole picture once it found words, so a tap on a screenshot still shows or hides the bars, the first after Live Text joins among them, which Live Text's own tap otherwise took.
  func gestureRecognizer(_ gesture: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith other: UIGestureRecognizer) -> Bool {
    gesture === tap && isLiveText(other)
  }

  /// Note that Live Text's taps wait for the double tap to fail, so a double tap on words zooms, as Photos' does, rather than selecting a word; its long press and drags, which select words, never wait.
  func gestureRecognizer(_ gesture: UIGestureRecognizer, shouldBeRequiredToFailBy other: UIGestureRecognizer) -> Bool {
    gesture === doubleTap && isLiveText(other) && !(other is UILongPressGestureRecognizer) && !(other is UIPanGestureRecognizer)
  }

  func gestureRecognizer(_ gesture: UIGestureRecognizer, shouldReceive touch: UITouch) -> Bool {
    if gesture === tap { selectedAtTouch = liveText.hasActiveTextSelection }
    return true
  }

  /// Shows or hides the bars, unless the tap was Live Text's: one clearing selected words, or one opening a link, address, or date, which a tap opens only while the Live Text button highlights them.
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

/// The pictures full screen, one at a time, a swipe sideways stepping between them: the bars name the one shown, and Share shares it.
final class PictureViewerController: UIPageViewController, UIPageViewControllerDataSource, UIPageViewControllerDelegate, UIGestureRecognizerDelegate {
  private let entries: [PictureEntry]
  private let drag = UIPanGestureRecognizer()
  private var barsHidden = false
  /// The caption of the picture shown, over the foot of the screen, on the system's material so it reads over any picture.
  private let captionBox = UIVisualEffectView(effect: UIBlurEffect(style: .systemThinMaterial))
  private let captionLabel = UILabel()
  /// The zoom it opens and closes with, held here since UIKit holds a transitioning delegate weakly.
  var zoom: PictureZoom?

  init(entries: [PictureEntry], index: Int) {
    self.entries = entries
    super.init(transitionStyle: .scroll, navigationOrientation: .horizontal, options: [.interPageSpacing: pageGap])
    dataSource = self
    delegate = self
    setViewControllers([page(index)], direction: .forward, animated: false)
    name(index)
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { fatalError("init(coder:) is not used") }

  /// The page standing now.
  var shown: PicturePage? { viewControllers?.first as? PicturePage }

  override var prefersStatusBarHidden: Bool { barsHidden }

  /// The picture shown, as drawn now.
  var image: UIImage? { shown?.image }

  /// Where the picture shown stands in `space`; none before it has an image.
  func pictureFrame(in space: UIView) -> CGRect? { shown?.pictureFrame(in: space) }

  /// Hides the picture shown while the zoom flies its copy, and shows it once it lands.
  func hidePicture(_ hidden: Bool) { shown?.hidePicture(hidden) }

  /// The page's ground: the system's in the bars' light, black with the bars hidden, as Photos' is.
  private var ground: UIColor { barsHidden ? .black : .systemBackground }

  /// Shows how far a drag has run, from 0 to 1: the ground and the bars fading so the page behind shows through.
  private func showDrag(_ progress: CGFloat) {
    let left = max(0, 1 - progress * 2)
    view.backgroundColor = ground.withAlphaComponent(left)
    navigationController?.navigationBar.alpha = left
    navigationController?.toolbar.alpha = left
    // Note that the caption follows the drag only while the bars stand, so a spring back never brings it over a page whose bars are hidden.
    if !barsHidden { captionBox.alpha = left }
  }

  override func viewDidLoad() {
    super.viewDidLoad()
    view.backgroundColor = .systemBackground

    drag.addTarget(self, action: #selector(dragged(_:)))
    drag.delegate = self
    view.addGestureRecognizer(drag)

    let close = UIBarButtonItem(
      systemItem: .close,
      primaryAction: UIAction { [weak self] _ in self?.dismiss(animated: true) }
    )
    close.accessibilityIdentifier = "picture-viewer-close"
    navigationItem.leftBarButtonItem = close
    let share = UIBarButtonItem(
      systemItem: .action,
      primaryAction: UIAction { [weak self] _ in self?.share() }
    )
    share.accessibilityIdentifier = "picture-viewer-share"
    toolbarItems = [share, UIBarButtonItem(systemItem: .flexibleSpace)]

    placeCaption()
  }

  override func viewDidLayoutSubviews() {
    super.viewDidLayoutSubviews()
    // Note that the caption's words wrap at the widest its box may stand, set once the margins are known, since a label wrapping inside a box that hugs it reads no width of its own.
    let wraps = min(view.layoutMarginsGuide.layoutFrame.width, captionMostWidth) - captionPadding * 2
    guard wraps > 0, captionLabel.preferredMaxLayoutWidth != wraps else { return }
    captionLabel.preferredMaxLayoutWidth = wraps
    view.setNeedsLayout()
  }

  /// Stands the caption's box over the foot of the screen, above the toolbar, its words wrapping whole in the footnote style as the panel's caption wraps.
  /// Note that it is pinned to the safe area, which the toolbar raises while it stands; the toolbar is hidden only once the caption has faded and shown before it fades in, so the caption never moves while seen.
  private func placeCaption() {
    captionBox.layer.cornerRadius = 12
    captionBox.layer.cornerCurve = .continuous
    captionBox.clipsToBounds = true
    captionBox.translatesAutoresizingMaskIntoConstraints = false
    captionBox.accessibilityIdentifier = "picture-viewer-caption"
    // Note that the caption takes no touch, so a tap on it still shows or hides the bars and a swipe from it still pages, as both land on the picture beneath.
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
      captionBox.bottomAnchor.constraint(equalTo: view.safeAreaLayoutGuide.bottomAnchor, constant: -captionGap),
      widest,
    ])
  }

  private func page(_ index: Int) -> PicturePage {
    PicturePage(entry: entries[index], index: index) { [weak self] in self?.toggleBars() }
  }

  /// Names the picture at `index` in the bar: who showed it, when, and where it stands among the set.
  private func name(_ index: Int) {
    let entry = entries[index]
    navigationItem.title = entry.title
    let place = entries.count > 1 ? "\(index + 1) of \(entries.count)" : nil
    let under = [entry.subtitle, place].compactMap { $0 }
    navigationItem.subtitle = under.isEmpty ? nil : under.joined(separator: " · ")
    // Note that a picture with no caption stands no box, and one shown while the bars are hidden keeps its box hidden until a tap shows them.
    captionLabel.text = entry.caption
    captionBox.isHidden = entry.caption == nil || barsHidden
  }

  func pageViewController(_ pageViewController: UIPageViewController, viewControllerBefore viewController: UIViewController) -> UIViewController? {
    guard let at = (viewController as? PicturePage)?.index, at > 0 else { return nil }
    return page(at - 1)
  }

  func pageViewController(_ pageViewController: UIPageViewController, viewControllerAfter viewController: UIViewController) -> UIViewController? {
    guard let at = (viewController as? PicturePage)?.index, at + 1 < entries.count else { return nil }
    return page(at + 1)
  }

  func pageViewController(_ pageViewController: UIPageViewController, didFinishAnimating finished: Bool, previousViewControllers: [UIViewController], transitionCompleted completed: Bool) {
    if completed, let at = shown?.index { name(at) }
  }

  /// Fades the bars and the status bar out or in together with the ground, as Photos does, rather than sliding them away; the bars are hidden once faded, so VoiceOver passes them by.
  private func toggleBars() {
    barsHidden.toggle()
    guard let stack = navigationController else { return }
    let hiding = barsHidden
    let captioned = shown?.entry.caption != nil
    if !hiding {
      stack.navigationBar.alpha = 0
      stack.toolbar.alpha = 0
      stack.setNavigationBarHidden(false, animated: false)
      stack.setToolbarHidden(false, animated: false)
      captionBox.alpha = 0
      captionBox.isHidden = !captioned
      // Note that the caption is laid out over the toolbar now, while it is clear, so it fades in where it stays.
      view.layoutIfNeeded()
    }
    UIView.animate(withDuration: barFadeSeconds, animations: {
      stack.navigationBar.alpha = hiding ? 0 : 1
      stack.toolbar.alpha = hiding ? 0 : 1
      self.captionBox.alpha = hiding ? 0 : 1
      self.view.backgroundColor = self.ground
      self.setNeedsStatusBarAppearanceUpdate()
    }, completion: { _ in
      // Note that a tap again before the fade ended leaves the bars to that tap.
      guard hiding, self.barsHidden else { return }
      stack.setNavigationBarHidden(true, animated: false)
      stack.setToolbarHidden(true, animated: false)
      // Note that the faded caption is hidden too, so VoiceOver passes it by with the bars.
      self.captionBox.isHidden = true
    })
  }

  /// A drag down begins only on a picture that isn't zoomed in, and only downward, so a zoomed picture pans and a sideways swipe stays the pages'.
  func gestureRecognizerShouldBegin(_ gesture: UIGestureRecognizer) -> Bool {
    guard gesture === drag else { return true }
    let velocity = drag.velocity(in: view)
    return !(shown?.zoomedIn ?? false) && velocity.y > 0 && abs(velocity.y) > abs(velocity.x)
  }

  /// Moves and shrinks the picture shown under a drag down, the page behind showing through, and closes it on a long enough drag or a fling, springing it back otherwise.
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

  /// Opens the system's share sheet on the picture shown: its file where it is one, and its image otherwise.
  private func share() {
    guard let page = shown else { return }
    let item: Any = page.entry.source.isFileURL ? page.entry.source : (page.image as Any)
    let sheet = UIActivityViewController(activityItems: [item], applicationActivities: nil)
    sheet.popoverPresentationController?.barButtonItem = toolbarItems?.first
    present(sheet, animated: true)
  }
}

/// One picture of what a press opens: its address, its thumbnail's place in the window, in points, and the bar's words.
struct ShownPicture: Record {
  @Field var uri: String = ""
  @Field var x: Double = 0
  @Field var y: Double = 0
  @Field var width: Double = 0
  @Field var height: Double = 0
  @Field var title: String = ""
  @Field var subtitle: String?
  @Field var caption: String?
}

/// The viewer's zoom, as Photos' runs: a copy of the picture flies from the thumbnail's place to the screen while the viewer's page fades in, and back into the thumbnail as it closes, from wherever a drag left it; with no thumbnail to fly from or to, or with Reduce Motion on, the page cross-fades.
final class PictureZoom: NSObject, UIViewControllerTransitioningDelegate, UIViewControllerAnimatedTransitioning {
  private weak var viewer: PictureViewerController?
  /// Finds the thumbnail on screen now, which a scroll behind the viewer may have moved or taken away.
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

    // Note that the thumbnail stands hidden while its copy flies, so the picture is never drawn twice.
    // Note that a thumbnail scrolled out of sight, as a set's other pictures may be, takes no flight, and the page fades instead.
    let drawn = thumbnail().flatMap { found in
      found.window != nil && found.convert(found.bounds, to: container).intersects(container.bounds) ? found : nil
    }
    let picture = viewer?.image ?? drawn?.image
    let from = drawn.map { $0.convert($0.bounds, to: container) }
    let to = viewer?.pictureFrame(in: container)
    let flying = UIImageView(image: picture)
    flying.contentMode = .scaleAspectFill
    flying.clipsToBounds = true
    // Note that with Reduce Motion on, the page cross-fades in and out with no picture flying, as Photos does.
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
      // Note that the zoom runs to its end once begun, since no gesture drives it, so it always completes.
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

      // Note that a refusal is told before presenting, since UIKit refuses a presentation only in its log, such as over a controller whose view stands in no window or that is still dismissing another.
      guard presenter.viewIfLoaded?.window != nil, presenter.presentedViewController == nil else {
        NSLog("The picture viewer would not be presented over %@.", String(describing: type(of: presenter)))
        return false
      }

      // Note that each picture's thumbnail is found where it stands, so a picture on screen opens from its own bitmap and closes back into it; one scrolled out of sight is read at full size alone.
      let entries = pictures.compactMap { shown -> PictureEntry? in
        guard let source = URL(string: shown.uri) else { return nil }
        let place = CGRect(x: shown.x, y: shown.y, width: shown.width, height: shown.height)
        // Note that an empty caption stands as none, as the panel draws none.
        let caption = shown.caption.flatMap { $0.isEmpty ? nil : $0 }
        return PictureEntry(source: source, place: place, title: shown.title, subtitle: shown.subtitle, caption: caption, first: thumbnail(at: place, in: window)?.image)
      }
      guard entries.count == pictures.count else { return false }

      let viewer = PictureViewerController(entries: entries, index: index)
      let stack = UINavigationController(rootViewController: viewer)
      stack.setToolbarHidden(false, animated: false)
      // Note that the page behind stays drawn under the viewer, so a drag down shows it through, and that the viewer's bars say whether the status bar stands.
      stack.modalPresentationStyle = .overFullScreen
      stack.modalPresentationCapturesStatusBarAppearance = true
      stack.view.backgroundColor = .clear

      // Note that the zoom grows out of the thumbnail pressed and closes back into the thumbnail of the picture shown then.
      let zoom = PictureZoom(viewer: viewer) { [weak viewer, weak window] in
        guard let window else { return nil }
        return thumbnail(at: entries[viewer?.shown?.index ?? index].place, in: window)
      }
      viewer.zoom = zoom
      stack.transitioningDelegate = zoom

      presenter.present(stack, animated: true)
      return true
    }.runOnQueue(.main)
  }
}
