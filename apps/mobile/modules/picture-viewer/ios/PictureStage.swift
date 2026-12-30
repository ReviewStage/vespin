import ExpoModulesCore
import UIKit

enum StageMode: String {
  case rest
  case sheet
  case pin
}

struct StageAsk: Record {
  @Field var mode: String = StageMode.rest.rawValue
  @Field var serial: Int = 0
}

struct StagePin: Record {
  @Field var x: Double = 0
  @Field var y: Double = 0
  @Field var letter: String = ""
  @Field var fill: UIColor = .systemGray
  @Field var label: String = ""
}

private enum Motion {
  static let response: CGFloat = 0.42
  static let damping: CGFloat = 0.88
  static let pinResponse: CGFloat = 0.3
  static let pinDamping: CGFloat = 0.72
}

private enum Look {
  static let margin: CGFloat = 16
  static let topGap: CGFloat = 4
  static let gap: CGFloat = 12
  static let corner: CGFloat = 10
  static let pin: CGFloat = 32
  static let pinFace: CGFloat = 24
  static let pinReach: CGFloat = 44
  static let grabber: CGFloat = 36
  static let sheetSpare: CGFloat = 24
}

private enum Pull {
  static let far: CGFloat = 0.3
  static let fling: CGFloat = 700
  static let pinTravel: CGFloat = 320
}

@MainActor private func spring(response: CGFloat, damping: CGFloat, velocity: CGFloat = 0) -> UIViewPropertyAnimator {
  let natural = 2 * CGFloat.pi / response
  let timing = UISpringTimingParameters(
    mass: 1,
    stiffness: natural * natural,
    damping: 2 * damping * natural,
    initialVelocity: CGVector(dx: velocity, dy: velocity)
  )
  return UIViewPropertyAnimator(duration: 0, timingParameters: timing)
}

private func between(_ from: CGRect, _ to: CGRect, _ share: CGFloat) -> CGRect {
  let mix = { (a: CGFloat, b: CGFloat) -> CGFloat in a + (b - a) * share }
  return CGRect(
    x: mix(from.minX, to.minX),
    y: mix(from.minY, to.minY),
    width: mix(from.width, to.width),
    height: mix(from.height, to.height)
  )
}

private final class PinView: UIControl {
  let at: CGPoint
  private let edge = CAShapeLayer()

  init(pin: StagePin?, at: CGPoint) {
    self.at = at
    super.init(frame: CGRect(x: 0, y: 0, width: Look.pin, height: Look.pin))
    let shell = UIBezierPath(
      roundedRect: bounds,
      byRoundingCorners: [.topRight, .bottomLeft, .bottomRight],
      cornerRadii: CGSize(width: Look.pin / 2, height: Look.pin / 2)
    )
    edge.path = shell.cgPath
    edge.fillColor = UIColor(white: 0.11, alpha: 1).cgColor
    edge.strokeColor = UIColor(white: 1, alpha: pin == nil ? 0.6 : 0.22).cgColor
    edge.lineWidth = 1
    if pin == nil { edge.lineDashPattern = [3, 2] }
    layer.addSublayer(edge)
    layer.shadowPath = shell.cgPath
    layer.shadowOpacity = 0.35
    layer.shadowRadius = 6
    layer.shadowOffset = CGSize(width: 0, height: 2)

    let inset = (Look.pin - Look.pinFace) / 2
    let face = CGRect(x: inset, y: inset, width: Look.pinFace, height: Look.pinFace)
    if let pin {
      let letter = UILabel(frame: face)
      letter.text = pin.letter
      letter.textAlignment = .center
      letter.textColor = .white
      letter.font = .systemFont(ofSize: 12, weight: .semibold)
      letter.backgroundColor = pin.fill
      letter.layer.cornerRadius = Look.pinFace / 2
      letter.clipsToBounds = true
      addSubview(letter)
    } else {
      let pencil = UIImageView(
        image: UIImage(systemName: "pencil", withConfiguration: UIImage.SymbolConfiguration(pointSize: 13, weight: .semibold))
      )
      pencil.tintColor = .white
      pencil.contentMode = .center
      pencil.frame = face
      addSubview(pencil)
    }
    isAccessibilityElement = true
    accessibilityTraits = .button
    accessibilityLabel = pin?.label ?? "New comment"
    accessibilityIdentifier = pin == nil ? "media-comment-draft-pin" : "media-comment-pin"
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { fatalError("init(coder:) is not used") }

  func stand(in picture: CGRect) {
    center = CGPoint(
      x: picture.minX + at.x * picture.width + Look.pin / 2,
      y: picture.minY + at.y * picture.height + Look.pin / 2
    )
  }
}

final class PictureStageView: ExpoView, UIGestureRecognizerDelegate {
  let onClose = EventDispatcher()
  let onMode = EventDispatcher()
  let onBars = EventDispatcher()
  let onPin = EventDispatcher()

  var pictures: [ShownPicture] = []
  var footRoom: CGFloat = 0
  var composerRoom: CGFloat = 0
  var keyboardMode: StageMode = .sheet
  var ask = StageAsk()
  var pins: [StagePin] = [] {
    didSet { pinsStale = true }
  }

  private var viewer: PictureViewerController?
  private let cover = UIView()
  private let pinLayer = PassThroughView()
  private let sheetHost = PassThroughView()
  private weak var sheet: UIView?
  private let pan = UIPanGestureRecognizer()

  private var mode: StageMode = .rest
  private var motion: UIViewPropertyAnimator?
  private var asked = 0
  private var keyboardTop: CGFloat?
  private var pinsStale = false
  private var pinViews: [PinView] = []
  private var draft: PinView?
  private var movingDraft = false
  private var barsHidden = false
  private var zoomed = false
  private var paging = false
  private var shownIndex = 0

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    clipsToBounds = true
    cover.isUserInteractionEnabled = false
    for layer in [cover, pinLayer, sheetHost] {
      layer.frame = bounds
      layer.autoresizingMask = [.flexibleWidth, .flexibleHeight]
      addSubview(layer)
    }
    cover.addGestureRecognizer(UITapGestureRecognizer(target: self, action: #selector(tapped(_:))))
    pan.addTarget(self, action: #selector(pulled(_:)))
    pan.delegate = self
    addGestureRecognizer(pan)

    let center = NotificationCenter.default
    center.addObserver(self, selector: #selector(keyboardMoves(_:)), name: UIResponder.keyboardWillShowNotification, object: nil)
    center.addObserver(self, selector: #selector(keyboardMoves(_:)), name: UIResponder.keyboardWillChangeFrameNotification, object: nil)
    center.addObserver(self, selector: #selector(keyboardLeaves), name: UIResponder.keyboardWillHideNotification, object: nil)
  }

  deinit {
    NotificationCenter.default.removeObserver(self)
  }

  override func mountChildComponentView(_ childComponentView: UIView, index: Int) {
    sheetHost.insertSubview(childComponentView, at: min(max(index, 0), sheetHost.subviews.count))
    sheet = childComponentView
    childComponentView.isHidden = mode != .sheet
    setNeedsLayout()
  }

  override func unmountChildComponentView(_ childComponentView: UIView, index: Int) {
    childComponentView.transform = .identity
    childComponentView.isHidden = false
    childComponentView.removeFromSuperview()
    if sheet === childComponentView { sheet = nil }
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    if window == nil {
      viewer?.willMove(toParent: nil)
      viewer?.view.removeFromSuperview()
      viewer?.removeFromParent()
      viewer = nil
    } else {
      settle()
    }
  }

  func settle() {
    standViewer()
    drawPins()
    guard ask.serial != asked else { return }
    asked = ask.serial
    if let next = StageMode(rawValue: ask.mode), next != mode { go(next) }
  }

  private func owner() -> UIViewController? {
    var current: UIResponder? = next
    while let responder = current {
      if let controller = responder as? UIViewController { return controller }
      current = responder.next
    }
    return nil
  }

  private func standViewer() {
    guard viewer == nil, window != nil, !pictures.isEmpty, let owner = owner() else { return }
    let entries = pictures.compactMap { shown -> PictureEntry? in
      guard let source = URL(string: shown.uri), let kind = ViewedKind(rawValue: shown.kind) else { return nil }
      return PictureEntry(
        kind: kind,
        headers: shown.headers ?? [:],
        source: source,
        place: .zero,
        title: shown.title,
        subtitle: shown.subtitle,
        caption: shown.caption,
        mark: shown.mark,
        first: nil
      )
    }
    guard entries.count == pictures.count else { return }

    let embedding = ViewerEmbedding(
      footRoom: footRoom,
      onClose: { [weak self] in self?.onClose() },
      onBars: { [weak self] hidden in self?.barsMoved(hidden) },
      onShown: { [weak self] index in self?.pictureShown(index) },
      onPaging: { [weak self] in self?.pagingBegan() },
      onZoomed: { [weak self] zoomed in self?.zoomMoved(zoomed) },
      onFitted: { [weak self] in self?.setNeedsLayout() }
    )
    let standing = PictureViewerController(entries: entries, index: 0, embedding: embedding)
    owner.addChild(standing)
    standing.view.frame = bounds
    insertSubview(standing.view, at: 0)
    standing.didMove(toParent: owner)
    viewer = standing
    setNeedsLayout()
  }

  private func barsMoved(_ hidden: Bool) {
    barsHidden = hidden
    onBars(["hidden": hidden])
    showPins(animated: true)
  }

  private func pictureShown(_ index: Int) {
    shownIndex = index
    paging = false
    showPins(animated: true)
    setNeedsLayout()
  }

  private func pagingBegan() {
    paging = true
    showPins(animated: true)
  }

  private func zoomMoved(_ now: Bool) {
    guard now != zoomed else { return }
    zoomed = now
    showPins(animated: true)
  }

  private func showPins(animated: Bool) {
    let shown = shownIndex == 0 && !paging && !zoomed && !barsHidden
    UIView.animate(withDuration: animated ? 0.15 : 0) { self.pinLayer.alpha = shown ? 1 : 0 }
  }

  private func drawPins() {
    guard pinsStale else { return }
    pinsStale = false
    pinViews.forEach { $0.removeFromSuperview() }
    pinViews = pins.map { pin in
      let view = PinView(pin: pin, at: CGPoint(x: pin.x, y: pin.y))
      view.addAction(UIAction { [weak self] _ in self?.go(.sheet) }, for: .touchUpInside)
      pinLayer.addSubview(view)
      return view
    }
    dropDraft()
    setNeedsLayout()
  }

  private func dropDraft() {
    draft?.removeFromSuperview()
    draft = nil
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    viewer?.view.frame = bounds
    viewer?.view.layoutIfNeeded()
    guard motion?.isRunning != true, pan.state != .began, pan.state != .changed else { return }
    UIView.performWithoutAnimation { place(mode, loose: mode == .rest ? 1 : 0) }
  }

  private func sheetTop() -> CGFloat {
    sheet.map { $0.center.y - $0.bounds.height / 2 } ?? bounds.maxY
  }

  private func sheetTravel() -> CGFloat {
    max(1, bounds.maxY - sheetTop() + Look.sheetSpare)
  }

  private func room(for mode: StageMode) -> CGRect {
    let top = safeAreaInsets.top + Look.topGap
    let foot = mode == .pin
      ? (keyboardTop ?? bounds.maxY - safeAreaInsets.bottom) - composerRoom - Look.gap
      : sheetTop() - Look.gap
    return CGRect(x: Look.margin, y: top, width: bounds.width - Look.margin * 2, height: max(1, foot - top))
  }

  private func place(_ mode: StageMode, loose: CGFloat) {
    sheet?.transform = CGAffineTransform(translationX: 0, y: mode == .sheet ? sheetTravel() * loose : sheetTravel())
    guard let viewer, let rest = viewer.shown?.restingFrame() else { return }
    let shrunk = mode == .rest ? rest : fitted(rest.size, in: room(for: mode))
    let picture = between(shrunk, rest, loose)
    viewer.shrink(to: picture, from: rest, corner: Look.corner * (1 - loose), chrome: loose)
    for pin in pinViews { pin.stand(in: picture) }
    draft?.stand(in: picture)
    draft?.alpha = mode == .pin ? 1 - loose : 0
  }

  private func pictureNow() -> CGRect? {
    viewer?.shown?.restingFrame().map { fitted($0.size, in: room(for: mode)) }
  }

  private func go(_ next: StageMode, velocity: CGFloat = 0) {
    guard viewer != nil else { return }
    let changed = next != mode
    mode = next
    motion?.stopAnimation(true)
    UIView.performWithoutAnimation {
      layoutViewerNow()
      viewer?.setShrunk(next != .rest)
      cover.isUserInteractionEnabled = next != .rest
      if next == .sheet { sheet?.isHidden = false }
    }

    let landed = { [weak self] in
      guard let self, self.mode == next else { return }
      if next != .sheet { self.sheet?.isHidden = true }
      if next == .rest { self.dropDraft() }
    }

    if UIAccessibility.isReduceMotionEnabled {
      UIView.performWithoutAnimation { place(next, loose: next == .rest ? 1 : 0) }
      landed()
    } else {
      let moving = spring(response: Motion.response, damping: Motion.damping, velocity: velocity)
      moving.addAnimations { self.place(next, loose: next == .rest ? 1 : 0) }
      moving.addCompletion { _ in landed() }
      motion = moving
      moving.startAnimation()
    }

    if next == .rest { window?.endEditing(true) }
    if changed { onMode(["mode": next.rawValue]) }
  }

  private func layoutViewerNow() {
    viewer?.view.frame = bounds
    viewer?.view.layoutIfNeeded()
  }

  @objc private func keyboardMoves(_ note: Notification) {
    guard let window, let raw = note.userInfo?[UIResponder.keyboardFrameEndUserInfoKey] as? CGRect else { return }
    let frame = convert(raw, from: window.screen.coordinateSpace)
    let was = keyboardTop
    keyboardTop = frame.minY < bounds.maxY - safeAreaInsets.bottom ? frame.minY : nil
    guard keyboardTop != nil else { return }
    if mode == .rest {
      if note.name == UIResponder.keyboardWillShowNotification { go(keyboardMode) }
    } else if mode == .pin, was != keyboardTop {
      go(.pin)
    }
  }

  @objc private func keyboardLeaves() {
    keyboardTop = nil
    if mode == .pin { go(.rest) }
  }

  @objc private func tapped(_ gesture: UITapGestureRecognizer) {
    let point = gesture.location(in: self)
    guard mode == .pin, let picture = pictureNow(), picture.contains(point) else {
      go(.rest)
      return
    }
    pinDraft(at: point, in: picture, pops: true)
  }

  private func pinDraft(at point: CGPoint, in picture: CGRect, pops: Bool) {
    let at = CGPoint(
      x: min(1, max(0, (point.x - picture.minX) / picture.width)),
      y: min(1, max(0, (point.y - picture.minY) / picture.height))
    )
    dropDraft()
    let pin = PinView(pin: nil, at: at)
    pin.isUserInteractionEnabled = false
    pin.stand(in: picture)
    pinLayer.addSubview(pin)
    draft = pin
    guard pops else { return }
    UISelectionFeedbackGenerator().selectionChanged()
    onPin(["x": at.x, "y": at.y])
    guard !UIAccessibility.isReduceMotionEnabled else { return }
    pin.transform = CGAffineTransform(scaleX: 0.4, y: 0.4)
    let popping = spring(response: Motion.pinResponse, damping: Motion.pinDamping)
    popping.addAnimations { pin.transform = .identity }
    popping.startAnimation()
  }

  func gestureRecognizer(_ gesture: UIGestureRecognizer, shouldReceive touch: UITouch) -> Bool {
    guard gesture === pan else { return true }
    guard mode != .rest else { return false }
    let point = touch.location(in: self)
    if mode == .sheet, point.y >= sheetTop() { return point.y <= sheetTop() + Look.grabber }
    return touch.view === cover
  }

  override func gestureRecognizerShouldBegin(_ gesture: UIGestureRecognizer) -> Bool {
    guard gesture === pan else { return super.gestureRecognizerShouldBegin(gesture) }
    let start = pan.location(in: self)
    movingDraft = mode == .pin && draft.map { hypot($0.center.x - start.x, $0.center.y - start.y) < Look.pinReach } == true
    let velocity = pan.velocity(in: self)
    return movingDraft || (velocity.y > 0 && velocity.y > abs(velocity.x))
  }

  @objc private func pulled(_ gesture: UIPanGestureRecognizer) {
    if movingDraft {
      guard let picture = pictureNow() else { return }
      pinDraft(at: gesture.location(in: self), in: picture, pops: false)
      if gesture.state == .ended, let draft { onPin(["x": draft.at.x, "y": draft.at.y]) }
      return
    }
    let travel = mode == .sheet ? sheetTravel() : Pull.pinTravel
    let loose = min(1, max(0, gesture.translation(in: self).y / travel))
    switch gesture.state {
    case .began:
      motion?.stopAnimation(true)
    case .changed:
      place(mode, loose: loose)
    case .ended, .cancelled:
      let speed = gesture.velocity(in: self).y
      if gesture.state == .ended, loose > Pull.far || speed > Pull.fling {
        go(.rest, velocity: max(0, speed) / max(1, travel * (1 - loose)))
      } else {
        go(mode)
      }
    default:
      break
    }
  }
}
