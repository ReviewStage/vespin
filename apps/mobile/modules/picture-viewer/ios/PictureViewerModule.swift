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

struct PictureEntry {
  let source: URL
  let place: CGRect
  let title: String
  let subtitle: String?
  let caption: String?
  let first: UIImage?
}

final class PicturePage: UIViewController, UIScrollViewDelegate, UIGestureRecognizerDelegate {
  let entry: PictureEntry
  let index: Int
  private let scroll = UIScrollView()
  private let imageView = UIImageView()
  private let liveText = ImageAnalysisInteraction()
  private let tap = UITapGestureRecognizer()
  private let doubleTap = UITapGestureRecognizer()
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

  var zoomedIn: Bool { isViewLoaded && scroll.zoomScale > scroll.minimumZoomScale + 0.01 }

  var image: UIImage? { imageView.image }

  func pictureFrame(in space: UIView) -> CGRect? {
    guard let image = imageView.image else { return nil }
    return imageView.convert(fitted(image.size, in: imageView.bounds), to: space)
  }

  func hidePicture(_ hidden: Bool) { imageView.isHidden = hidden }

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
    let source = entry.source
    let read = Task.detached(priority: .userInitiated) { () -> UIImage? in
      guard let decoded = UIImage(data: try await bytes(at: source)) else { return nil }
      return await decoded.byPreparingForDisplay() ?? decoded
    }
    Task { [weak self] in
      do {
        guard let ready = try await read.value, let self else { return }
        imageView.image = ready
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

final class PictureViewerController: UIPageViewController, UIPageViewControllerDataSource, UIPageViewControllerDelegate, UIGestureRecognizerDelegate {
  private let entries: [PictureEntry]
  private let drag = UIPanGestureRecognizer()
  private var barsHidden = false
  private let captionBox = UIVisualEffectView(effect: UIBlurEffect(style: .systemThinMaterial))
  private let captionLabel = UILabel()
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

  var shown: PicturePage? { viewControllers?.first as? PicturePage }

  override var prefersStatusBarHidden: Bool { barsHidden }

  var image: UIImage? { shown?.image }

  func pictureFrame(in space: UIView) -> CGRect? { shown?.pictureFrame(in: space) }

  func hidePicture(_ hidden: Bool) { shown?.hidePicture(hidden) }

  private var ground: UIColor { barsHidden ? .black : .systemBackground }

  private func showDrag(_ progress: CGFloat) {
    let left = max(0, 1 - progress * 2)
    view.backgroundColor = ground.withAlphaComponent(left)
    navigationController?.navigationBar.alpha = left
    navigationController?.toolbar.alpha = left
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

  private func name(_ index: Int) {
    let entry = entries[index]
    navigationItem.title = entry.title
    let place = entries.count > 1 ? "\(index + 1) of \(entries.count)" : nil
    let under = [entry.subtitle, place].compactMap { $0 }
    navigationItem.subtitle = under.isEmpty ? nil : under.joined(separator: " · ")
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
      view.layoutIfNeeded()
    }
    UIView.animate(withDuration: barFadeSeconds, animations: {
      stack.navigationBar.alpha = hiding ? 0 : 1
      stack.toolbar.alpha = hiding ? 0 : 1
      self.captionBox.alpha = hiding ? 0 : 1
      self.view.backgroundColor = self.ground
      self.setNeedsStatusBarAppearanceUpdate()
    }, completion: { _ in
      guard hiding, self.barsHidden else { return }
      stack.setNavigationBarHidden(true, animated: false)
      stack.setToolbarHidden(true, animated: false)
      self.captionBox.isHidden = true
    })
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
    sheet.popoverPresentationController?.barButtonItem = toolbarItems?.first
    present(sheet, animated: true)
  }
}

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
        return PictureEntry(source: source, place: place, title: shown.title, subtitle: shown.subtitle, caption: caption, first: thumbnail(at: place, in: window)?.image)
      }
      guard entries.count == pictures.count else { return false }

      let viewer = PictureViewerController(entries: entries, index: index)
      let stack = UINavigationController(rootViewController: viewer)
      stack.setToolbarHidden(false, animated: false)
      stack.modalPresentationStyle = .overFullScreen
      stack.modalPresentationCapturesStatusBarAppearance = true
      stack.view.backgroundColor = .clear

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
