import ExpoModulesCore
import UIKit
import UIKit.UIGestureRecognizerSubclass

struct SideRecord: Record {
  @Field var title: String = ""
  @Field var detail: String? = nil
  @Field var glyph: String? = nil
  @Field var tint: UIColor = .clear
  @Field var ink: UIColor = .white
}

struct Side: Equatable {
  let title: String
  let detail: String?
  let glyph: String?
  let tint: UIColor
  let ink: UIColor

  init(_ record: SideRecord) {
    title = record.title
    detail = record.detail
    glyph = record.glyph
    tint = record.tint
    ink = record.ink
  }

  init() {
    title = ""
    detail = nil
    glyph = nil
    tint = .clear
    ink = .white
  }
}

enum Direction: String {
  case right
  case left

  var sign: CGFloat { self == .right ? 1 : -1 }

  init?(sign value: CGFloat) {
    guard value != 0 else { return nil }
    self = value > 0 ? .right : .left
  }
}

enum CommitWay: String {
  case drag
  case press
}

private enum Feel {
  static let threshold: CGFloat = 0.3
  static let previewFrom: CGFloat = 0.04
  static let flickSpeed: CGFloat = 650
  static let fullTint: CGFloat = 0.94
  static let fullTintAt: CGFloat = 0.2
  static let labelFromWash: CGFloat = 0.6
  static let tiltFar: CGFloat = 12 * .pi / 180
  static let tiltCurve: CGFloat = 2.45
  static let pivotBelowCenter: CGFloat = 0.8
  static let flyReach: CGFloat = 1.2
  static let pressBeat: Double = 0.08
  static let pressResponse: Double = 0.52
  static let pressDamping: Double = 0.82
  static let pressFadeFrom: CGFloat = 0.35
  static let returnFrom: CGFloat = 1.1
  static let restDistance: CGFloat = 0.5
  static let restSpeed: CGFloat = 10
}

private enum Look {
  static let inset: CGFloat = 16
  static let ring: CGFloat = 32
  static let ringLine: CGFloat = 2.5
  static let ringGap: CGFloat = 6
  static let glyph: CGFloat = 16
  static let faintRing: Float = 0.35
  static let words: CGFloat = 20
  static let dash: [NSNumber] = [3, 3]
  static let shadowOpacity: Float = 0.08
  static let shadowRadius: CGFloat = 9
  static let shadowDrop: CGFloat = 6
}

struct Spring {
  static let response: Double = 0.36
  static let damping: Double = 0.75

  private let start: Double
  private let target: Double
  private let velocity: Double
  private let response: Double
  private let damping: Double

  init(
    from start: Double,
    to target: Double,
    velocity: Double,
    response: Double = Spring.response,
    damping: Double = Spring.damping
  ) {
    self.start = start
    self.target = target
    self.velocity = velocity
    self.response = response
    self.damping = damping
  }

  func at(_ time: Double) -> (value: Double, velocity: Double) {
    let natural = 2 * Double.pi / response
    let decay = damping * natural
    let damped = natural * (1 - damping * damping).squareRoot()
    let away = start - target
    let a = away
    let b = (velocity + decay * away) / damped
    let envelope = exp(-decay * time)
    let cosine = cos(damped * time)
    let sine = sin(damped * time)
    let displacement = envelope * (a * cosine + b * sine)
    let speed = envelope * (-decay * (a * cosine + b * sine) + damped * (b * cosine - a * sine))
    return (target + displacement, speed)
  }
}

final class FrameClock: NSObject {
  private var link: CADisplayLink?
  private var began: CFTimeInterval?
  private var step: ((Double) -> Bool)?

  func run(_ step: @escaping (Double) -> Bool) {
    stop()
    self.step = step
    let link = CADisplayLink(target: self, selector: #selector(ticked(_:)))
    link.preferredFrameRateRange = CAFrameRateRange(minimum: 80, maximum: 120, preferred: 120)
    link.add(to: .main, forMode: .common)
    self.link = link
  }

  func stop() {
    link?.invalidate()
    link = nil
    began = nil
    step = nil
  }

  var running: Bool { link != nil }

  @objc private func ticked(_ link: CADisplayLink) {
    let now = link.targetTimestamp
    let start = began ?? link.timestamp
    began = start
    guard let step, step(now - start) else { return }
    stop()
  }
}

final class AxisPan: UIGestureRecognizer {
  static let defaultHorizontalActivation: CGFloat = 16
  static let defaultVerticalFail: CGFloat = 10
  static let defaultHorizontalSlope: CGFloat = 1.75
  static let velocityWindow: TimeInterval = 0.05
  static let restBeforeLift: TimeInterval = 0.05

  var horizontalActivation: CGFloat = AxisPan.defaultHorizontalActivation
  var verticalFail: CGFloat = AxisPan.defaultVerticalFail
  var horizontalSlope: CGFloat = AxisPan.defaultHorizontalSlope

  private(set) var translation: CGFloat = 0
  private var start: CGPoint = .zero
  private weak var tracked: UITouch?
  private var samples: [(time: TimeInterval, x: CGFloat)] = []
  private var moved = false
  private var liftedAt: TimeInterval?

  var onDown: (() -> Void)?
  var onLetGo: ((Bool) -> Void)?

  var velocity: CGFloat {
    guard samples.count >= 2, let last = samples.last else { return 0 }
    if let liftedAt, liftedAt - last.time > AxisPan.restBeforeLift { return 0 }
    let moving = samples.count > 2 ? Array(samples.dropFirst()) : samples
    let earlier = moving.dropLast()
    guard let fallback = earlier.last else { return 0 }
    let reference = earlier.first { last.time - $0.time <= AxisPan.velocityWindow } ?? fallback
    let span = last.time - reference.time
    guard span > 0 else { return 0 }
    return (last.x - reference.x) / CGFloat(span)
  }

  override func touchesBegan(_ touches: Set<UITouch>, with event: UIEvent) {
    super.touchesBegan(touches, with: event)
    guard tracked == nil, let touch = touches.first else {
      if state == .possible { state = .failed }
      return
    }
    tracked = touch
    start = touch.location(in: view)
    samples = [(touch.timestamp, start.x)]
    onDown?()
  }

  override func touchesMoved(_ touches: Set<UITouch>, with event: UIEvent) {
    super.touchesMoved(touches, with: event)
    guard let touch = tracked, touches.contains(touch) else { return }
    let point = touch.location(in: view)
    let across = point.x - start.x
    let down = point.y - start.y
    note(touch.timestamp, point.x)
    guard state == .possible else {
      translation = across
      state = .changed
      return
    }
    let absAcross = abs(across)
    let absDown = abs(down)
    if absAcross >= horizontalActivation && absAcross >= absDown * horizontalSlope {
      moved = true
      start = point
      translation = 0
      claim(touch)
      state = .began
      return
    }
    if absDown >= verticalFail && absAcross < absDown * horizontalSlope {
      state = .failed
    }
  }

  override func touchesEnded(_ touches: Set<UITouch>, with event: UIEvent) {
    super.touchesEnded(touches, with: event)
    guard let touch = tracked, touches.contains(touch) else { return }
    let point = touch.location(in: view)
    liftedAt = touch.timestamp
    if point.x != samples.last?.x { note(touch.timestamp, point.x) }
    translation = point.x - start.x
    state = moved ? .ended : .failed
  }

  override func touchesCancelled(_ touches: Set<UITouch>, with event: UIEvent) {
    super.touchesCancelled(touches, with: event)
    state = moved ? .cancelled: .failed
  }

  override func reset() {
    let began = moved
    super.reset()
    tracked = nil
    samples.removeAll()
    liftedAt = nil
    translation = 0
    moved = false
    onLetGo?(began)
  }

  override func shouldBeRequiredToFail(by other: UIGestureRecognizer) -> Bool {
    other is UIPanGestureRecognizer && inside(other)
  }

  override func canBePrevented(by other: UIGestureRecognizer) -> Bool {
    !inside(other)
  }

  override func shouldRequireFailure(of other: UIGestureRecognizer) -> Bool {
    other is UIScreenEdgePanGestureRecognizer
  }

  private func inside(_ other: UIGestureRecognizer) -> Bool {
    guard let mine = view, let theirs = other.view else { return false }
    return theirs.isDescendant(of: mine) && theirs !== mine
  }

  private func claim(_ touch: UITouch) {
    for other in touch.gestureRecognizers ?? [] where inside(other) && !(other is UIPanGestureRecognizer) {
      guard other.isEnabled else { continue }
      other.isEnabled = false
      other.isEnabled = true
    }
  }

  private func note(_ time: TimeInterval, _ x: CGFloat) {
    samples.append((time, x))
    if samples.count > 12 { samples.removeFirst(samples.count - 12) }
  }
}

final class SideMark: UIView {
  private let words = UILabel()
  private let ring = UIView()
  private let track = CAShapeLayer()
  private let stroke = CAShapeLayer()
  private let fill = CAShapeLayer()
  private let glyph = UIImageView()
  private let leading: Bool

  private var shown = Side()
  private var dashed = false

  init(leading: Bool) {
    self.leading = leading
    super.init(frame: .zero)
    isUserInteractionEnabled = false
    for layer in [track, fill, stroke] {
      layer.fillColor = UIColor.clear.cgColor
      layer.lineWidth = Look.ringLine
      ring.layer.addSublayer(layer)
    }
    track.opacity = Look.faintRing
    stroke.lineCap = .round
    glyph.contentMode = .scaleAspectFit
    ring.addSubview(glyph)
    addSubview(ring)
    words.numberOfLines = 2
    words.adjustsFontForContentSizeCategory = true
    words.textAlignment = leading ? .left : .right
    addSubview(words)
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) {
    fatalError("init(coder:) is not supported")
  }

  func show(_ side: Side, dashed: Bool) {
    guard side != shown || dashed != self.dashed else { return }
    shown = side
    self.dashed = dashed
    let font = UIFontMetrics(forTextStyle: .headline).scaledFont(for: .systemFont(ofSize: Look.words, weight: .bold))
    words.font = font
    words.textColor = side.ink
    words.text = [side.title, side.detail].compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: "\n")
    CATransaction.begin()
    CATransaction.setDisableActions(true)
    for layer in [track, stroke] {
      layer.strokeColor = side.ink.cgColor
      layer.lineDashPattern = dashed ? Look.dash : nil
    }
    fill.fillColor = side.ink.cgColor
    CATransaction.commit()
    glyph.image = side.glyph.flatMap { name in
      (UIImage(named: name) ?? UIImage(systemName: name))?.withRenderingMode(.alwaysTemplate)
    }
    setNeedsLayout()
  }

  func draw(progress: CGFloat, filled: Bool) {
    CATransaction.begin()
    CATransaction.setDisableActions(true)
    stroke.strokeEnd = dashed ? 1 : min(max(progress, 0), 1)
    stroke.opacity = dashed ? Look.faintRing : 1
    fill.opacity = filled ? 1 : 0
    CATransaction.commit()
    glyph.tintColor = filled ? shown.tint.withAlphaComponent(1) : shown.ink
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    let ringX = leading ? 0 : bounds.width - Look.ring
    ring.frame = CGRect(x: ringX, y: 0, width: Look.ring, height: Look.ring)
    let circle = ring.bounds.insetBy(dx: Look.ringLine / 2, dy: Look.ringLine / 2)
    let path = UIBezierPath(
      arcCenter: CGPoint(x: circle.midX, y: circle.midY),
      radius: circle.width / 2,
      startAngle: -.pi / 2,
      endAngle: leading ? 3 * .pi / 2 : -5 * .pi / 2,
      clockwise: leading
    ).cgPath
    CATransaction.begin()
    CATransaction.setDisableActions(true)
    for layer in [track, stroke] { layer.path = path }
    fill.path = UIBezierPath(ovalIn: ring.bounds).cgPath
    CATransaction.commit()
    let glyphOrigin = (Look.ring - Look.glyph) / 2
    glyph.frame = CGRect(x: glyphOrigin, y: glyphOrigin, width: Look.glyph, height: Look.glyph)
    let wordsTop = Look.ring + Look.ringGap
    let fits = words.sizeThatFits(CGSize(width: bounds.width, height: .greatestFiniteMagnitude))
    words.frame = CGRect(x: 0, y: wordsTop, width: bounds.width, height: fits.height)
  }
}

private enum Phase: Equatable {
  case resting
  case held
  case dragging
  case settling
  case flying(Direction)
  case gone(Direction)
  case returning(Direction)

  var catchable: Bool {
    switch self {
    case .resting, .held, .settling: return true
    default: return false
    }
  }
}

private struct SwipeState: Equatable {
  let side: Direction?
  let ready: Bool
  let blocked: Bool
}

private let reactTouchHandler: AnyClass? = NSClassFromString("RCTSurfaceTouchHandler")

final class SwipeCardView: ExpoView {
  let onCommit = EventDispatcher()
  let onCancel = EventDispatcher()
  let onGone = EventDispatcher()
  let onSwipe = EventDispatcher()

  var rightOverlay: Bool = true {
    didSet { render() }
  }

  var highlightKey: Int = 0 {
    didSet {
      guard highlightKey != oldValue else { return }
      DispatchQueue.main.async { [weak self] in
        self?.recaptureIfFrozen()
      }
    }
  }

  var blocked: Side? {
    didSet { showSides() }
  }

  var corner: CGFloat = 0 {
    didSet { setNeedsLayout() }
  }

  var swipeEnabled: Bool = true {
    didSet {
      guard swipeEnabled != oldValue else { return }
      pan.isEnabled = swipeEnabled
      if !swipeEnabled, phase == .dragging || phase == .held {
        settle(velocity: 0)
      }
    }
  }

  var horizontalActivation: CGFloat {
    get { pan.horizontalActivation }
    set { pan.horizontalActivation = newValue }
  }

  var verticalFail: CGFloat {
    get { pan.verticalFail }
    set { pan.verticalFail = newValue }
  }

  var horizontalSlope: CGFloat {
    get { pan.horizontalSlope }
    set { pan.horizontalSlope = newValue }
  }

  private var sides: [Direction: Side] = [:]

  private let card = UIView()
  private let content = UIView()
  private let frozen = UIView()
  private let tints: [Direction: UIView] = [.right: UIView(), .left: UIView()]
  private let marks: [Direction: SideMark] = [.right: SideMark(leading: true), .left: SideMark(leading: false)]
  private let pan = AxisPan()
  private let clock = FrameClock()
  private let haptic = UIImpactFeedbackGenerator(style: .light)

  private var phase: Phase = .resting
  private var offset: CGFloat = 0
  private var grabbedAt: CGFloat = 0
  private var heldFull: Direction?
  private var quiet = false
  private var filled: Direction?
  private var leaned: Direction?
  private var frozenSize: CGSize = .zero
  private var returned: ((Bool) -> Void)?
  private var reported = SwipeState(side: nil, ready: false, blocked: false)
  private let cardElement: UIAccessibilityElement

  var label = "" {
    didSet { cardElement.accessibilityLabel = label }
  }

  required init(appContext: AppContext? = nil) {
    cardElement = UIAccessibilityElement(accessibilityContainer: NSNull())
    super.init(appContext: appContext)
    cardElement.accessibilityContainer = self
    accessibilityElements = [cardElement, content]
    card.layer.shadowColor = UIColor.black.cgColor
    card.layer.shadowOpacity = Look.shadowOpacity
    card.layer.shadowRadius = Look.shadowRadius
    card.layer.shadowOffset = CGSize(width: 0, height: Look.shadowDrop)
    content.clipsToBounds = true
    frozen.clipsToBounds = true
    frozen.isHidden = true
    card.addSubview(content)
    card.addSubview(frozen)
    for direction in [Direction.right, .left] {
      guard let tint = tints[direction], let mark = marks[direction] else { continue }
      tint.isUserInteractionEnabled = false
      tint.accessibilityElementsHidden = true
      mark.accessibilityElementsHidden = true
      tint.alpha = 0
      mark.alpha = 0
      card.addSubview(tint)
      card.addSubview(mark)
    }
    addSubview(card)
    pan.addTarget(self, action: #selector(panned(_:)))
    pan.onDown = { [weak self] in self?.caught() }
    pan.onLetGo = { [weak self] began in self?.letGo(began: began) }
    addGestureRecognizer(pan)
  }

  override func mountChildComponentView(_ childComponentView: UIView, index: Int) {
    content.insertSubview(childComponentView, at: min(max(index, 0), content.subviews.count))
  }

  override func unmountChildComponentView(_ childComponentView: UIView, index: Int) {
    childComponentView.removeFromSuperview()
  }

  override func hitTest(_ point: CGPoint, with event: UIEvent?) -> UIView? {
    guard phase.catchable || phase == .dragging else { return nil }
    return super.hitTest(point, with: event)
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    guard window == nil else { return }
    if clock.running { clock.stop() }
    finishMotion()
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    let size = bounds.size
    card.bounds = CGRect(origin: .zero, size: size)
    card.center = CGPoint(x: bounds.midX, y: bounds.midY)
    for view in [content, frozen] + Array(tints.values) {
      view.frame = card.bounds
      view.layer.cornerRadius = corner
      view.layer.cornerCurve = .continuous
    }
    frozen.subviews.forEach { $0.frame = frozen.bounds }
    card.layer.shadowPath = UIBezierPath(roundedRect: card.bounds, cornerRadius: corner).cgPath
    cardElement.accessibilityFrameInContainerSpace = bounds
    let markWidth = max(size.width / 2 - Look.inset, 0)
    let markHeight = max(size.height - 2 * Look.inset, 0)
    marks[.right]?.frame = CGRect(x: Look.inset, y: Look.inset, width: markWidth, height: markHeight)
    marks[.left]?.frame = CGRect(x: size.width - Look.inset - markWidth, y: Look.inset, width: markWidth, height: markHeight)
    render()
  }

  func take(_ side: Side, on direction: Direction) {
    sides[direction] = side
    showSides()
    cardElement.accessibilityCustomActions = customActions()
  }

  func commit(toward direction: Direction, by way: CommitWay) -> Bool {
    guard phase.catchable, canCommit(direction) else { return false }
    clock.stop()
    fly(direction, velocity: 0, by: way)
    return true
  }

  func bringBack(_ landed: @escaping (Bool) -> Void) {
    guard case .gone(let direction) = phase else {
      landed(false)
      return
    }
    returned = landed
    if frozenSize != content.bounds.size {
      card.transform = .identity
      thaw()
      content.layoutIfNeeded()
      freeze(afterUpdates: true)
    }
    heldFull = nil
    filled = nil
    quiet = true
    phase = .returning(direction)
    let width = Double(max(bounds.width, 1))
    let calm = UIAccessibility.isReduceMotionEnabled
    offset = calm ? 0 : direction.sign * CGFloat(width) * Feel.returnFrom
    card.alpha = calm ? 0 : 1
    render()
    let spring = calm
      ? Spring(from: 0, to: 1, velocity: 0)
      : Spring(from: Double(offset), to: 0, velocity: 0)
    clock.run { [weak self] time in
      guard let self else { return true }
      let now = spring.at(time)
      if calm {
        self.card.alpha = CGFloat(min(max(now.value, 0), 1))
      } else {
        self.offset = CGFloat(now.value)
        self.render()
      }
      let rest = calm ? 1 : 0
      let settled = abs(now.value - Double(rest)) * (calm ? width : 1) < Double(Feel.restDistance)
        && abs(now.velocity) * (calm ? width : 1) < Double(Feel.restSpeed)
      guard settled else { return false }
      self.land()
      return true
    }
  }

  private func land() {
    offset = 0
    quiet = false
    card.alpha = 1
    phase = .resting
    accessibilityElements = [cardElement, content]
    render()
    thaw()
    let landed = returned
    returned = nil
    landed?(true)
  }

  private func showSides() {
    marks[.right]?.show(blocked ?? sides[.right] ?? Side(), dashed: blocked != nil)
    marks[.left]?.show(sides[.left] ?? Side(), dashed: false)
    tints[.right]?.backgroundColor = (blocked ?? sides[.right])?.tint
    tints[.left]?.backgroundColor = sides[.left]?.tint
    render()
  }

  private func canCommit(_ direction: Direction) -> Bool {
    direction == .left || blocked == nil
  }

  private func customActions() -> [UIAccessibilityCustomAction] {
    [Direction.right, .left].compactMap { direction in
      guard let side = sides[direction], !side.title.isEmpty else { return nil }
      let name = [side.title, side.detail].compactMap { $0 }.joined(separator: ", ")
      return UIAccessibilityCustomAction(name: name) { [weak self] _ in
        self?.commit(toward: direction, by: .press) ?? false
      }
    }
  }

  private func caught() {
    guard phase == .settling else { return }
    clock.stop()
    phase = .held
  }

  private func letGo(began: Bool) {
    guard !began, phase == .held else { return }
    settle(velocity: 0)
  }

  @objc private func panned(_ recognizer: AxisPan) {
    switch recognizer.state {
    case .began:
      clock.stop()
      grabbedAt = offset
      leaned = nil
      phase = .dragging
      haptic.prepare()
      cancelReactTouches()
      freeze()
      follow(recognizer.translation)
    case .changed:
      follow(recognizer.translation)
    case .ended:
      follow(recognizer.translation)
      release(velocity: recognizer.velocity)
    case .failed, .cancelled:
      if phase == .dragging { settle(velocity: 0) }
    default:
      break
    }
  }

  private func follow(_ translation: CGFloat) {
    offset = grabbedAt + translation
    leaned = Direction(sign: offset) ?? leaned
    render()
  }

  private func release(velocity: CGFloat) {
    let width = max(bounds.width, 1)
    let reach = offset / width
    let flung = abs(velocity) >= Feel.flickSpeed
    let pastThreshold = abs(reach) >= Feel.threshold
    let side = (abs(offset) >= 1 ? Direction(sign: offset) : nil) ?? leaned
    let flungBack = flung && side != nil && Direction(sign: velocity) != side
    let direction: Direction? = {
      if pastThreshold && !flungBack { return Direction(sign: offset) }
      if flung && !flungBack { return Direction(sign: velocity) }
      return nil
    }()
    guard let direction, canCommit(direction) else {
      if let side = direction ?? side {
        onCancel(["side": side.rawValue, "blocked": direction != nil])
      }
      settle(velocity: velocity)
      return
    }
    fly(direction, velocity: velocity, by: .drag)
  }

  private func settle(velocity: CGFloat) {
    phase = .settling
    let spring = Spring(from: Double(offset), to: 0, velocity: Double(velocity))
    clock.run { [weak self] time in
      guard let self else { return true }
      let now = spring.at(time)
      self.offset = CGFloat(now.value)
      self.render()
      guard abs(now.value) < Double(Feel.restDistance), abs(now.velocity) < Double(Feel.restSpeed) else {
        return false
      }
      self.land()
      return true
    }
  }

  private func fly(_ direction: Direction, velocity: CGFloat, by way: CommitWay) {
    onCommit(["side": direction.rawValue, "by": way.rawValue])
    freeze()
    heldFull = direction
    phase = .flying(direction)
    filled = direction
    let width = max(bounds.width, 1)
    let calm = UIAccessibility.isReduceMotionEnabled
    let from = offset
    let target = calm ? from : direction.sign * width * Feel.flyReach
    let span = target - from
    let headway = calm || abs(span) < 1 ? 0 : Double(velocity / span)
    let beat = way == .press ? Feel.pressBeat : 0
    let fadeFrom: CGFloat = way == .press && !calm ? Feel.pressFadeFrom : 0
    let spring = way == .press
      ? Spring(
        from: 0,
        to: 1,
        velocity: max(headway, 0),
        response: Feel.pressResponse,
        damping: Feel.pressDamping
      )
      : Spring(from: 0, to: 1, velocity: max(headway, 0))
    render()
    clock.run { [weak self] time in
      guard let self else { return true }
      let elapsed = time - beat
      guard elapsed >= 0 else { return false }
      let progress = CGFloat(spring.at(elapsed).value)
      self.offset = from + span * progress
      let fade = fadeFrom > 0
        ? min(max((progress - fadeFrom) / (1 - fadeFrom), 0), 1)
        : min(max(progress, 0), 1)
      self.card.alpha = 1 - fade
      self.render()
      guard progress >= 1 else { return false }
      self.vanish(direction)
      return true
    }
  }

  private func vanish(_ direction: Direction) {
    card.alpha = 0
    accessibilityElements = []
    phase = .gone(direction)
    reportSwipe(reach: 0)
    onGone(["side": direction.rawValue])
  }

  private func finishMotion() {
    switch phase {
    case .flying(let direction):
      vanish(direction)
    case .held, .dragging, .settling, .returning:
      land()
    default:
      break
    }
  }

  private func freeze(afterUpdates: Bool = false) {
    guard !content.isHidden else { return }
    frozen.subviews.forEach { $0.removeFromSuperview() }
    guard let still = content.snapshotView(afterScreenUpdates: afterUpdates) else { return }
    still.frame = frozen.bounds
    frozen.addSubview(still)
    frozenSize = content.bounds.size
    frozen.isHidden = false
    content.isHidden = true
  }

  private func recaptureIfFrozen() {
    guard content.isHidden, phase == .dragging else { return }
    let saved = card.transform
    CATransaction.begin()
    CATransaction.setDisableActions(true)
    card.transform = .identity
    content.isHidden = false
    content.layoutIfNeeded()
    if let still = content.snapshotView(afterScreenUpdates: true) {
      frozen.subviews.forEach { $0.removeFromSuperview() }
      still.frame = frozen.bounds
      frozen.addSubview(still)
      frozenSize = content.bounds.size
    }
    content.isHidden = true
    card.transform = saved
    CATransaction.commit()
  }

  private func thaw() {
    frozen.subviews.forEach { $0.removeFromSuperview() }
    frozenSize = .zero
    frozen.isHidden = true
    content.isHidden = false
  }

  private func cancelReactTouches() {
    guard let reactTouchHandler else { return }
    var ancestor: UIView? = superview
    while let view = ancestor {
      for handler in view.gestureRecognizers ?? [] where handler.isKind(of: reactTouchHandler) {
        guard handler.state == .began || handler.state == .changed else { continue }
        handler.isEnabled = false
        handler.isEnabled = true
      }
      ancestor = view.superview
    }
  }

  private func tilt(_ reach: CGFloat) -> CGFloat {
    guard !UIAccessibility.isReduceMotionEnabled else { return 0 }
    let far = min(abs(reach), 1)
    let angle = Feel.tiltFar * (1 - pow(1 - far, Feel.tiltCurve))
    return reach < 0 ? -angle : angle
  }

  private func easeOut(_ along: CGFloat) -> CGFloat {
    1 - (1 - along) * (1 - along)
  }

  private func render() {
    let width = max(bounds.width, 1)
    let reach = offset / width
    let angle = tilt(reach)
    let pivot = bounds.height * Feel.pivotBelowCenter
    var turn = CGAffineTransform(rotationAngle: angle)
    turn.tx = offset + sin(angle) * pivot
    turn.ty = pivot - cos(angle) * pivot
    card.transform = turn

    var nowFilled: Direction?
    for direction in [Direction.right, .left] {
      let toward = max(reach * direction.sign, 0)
      let held = heldFull == direction
      let other = heldFull != nil && !held
      let fills = canCommit(direction) && (held || toward >= Feel.threshold)
      if fills && phase == .dragging { nowFilled = direction }
      let hideOverlay = direction == .right && !rightOverlay
      let wash: CGFloat =
        hideOverlay || quiet || other ? 0 : held ? 1 : easeOut(min(toward / Feel.fullTintAt, 1))
      tints[direction]?.alpha = wash * Feel.fullTint
      marks[direction]?.alpha = max(wash - Feel.labelFromWash, 0) / (1 - Feel.labelFromWash)
      marks[direction]?.draw(progress: held ? 1 : toward / Feel.threshold, filled: fills && !quiet)
    }

    reportSwipe(reach: reach)

    guard phase == .dragging else { return }
    if nowFilled != filled, nowFilled != nil { haptic.impactOccurred() }
    filled = nowFilled
  }

  private func reportSwipe(reach: CGFloat) {
    let next: SwipeState
    switch phase {
    case .dragging:
      if reach >= Feel.previewFrom {
        let allowed = canCommit(.right)
        next = SwipeState(side: .right, ready: allowed && reach >= Feel.threshold, blocked: !allowed)
      } else if reach <= -Feel.previewFrom {
        next = SwipeState(side: .left, ready: -reach >= Feel.threshold, blocked: false)
      } else {
        next = SwipeState(side: nil, ready: false, blocked: false)
      }
    case .flying(let direction):
      next = SwipeState(side: direction, ready: true, blocked: false)
    default:
      next = SwipeState(side: nil, ready: false, blocked: false)
    }
    guard next != reported else { return }
    reported = next
    onSwipe([
      "side": next.side?.rawValue ?? "none",
      "ready": next.ready,
      "blocked": next.blocked,
    ])
  }
}

public final class SwipeCardModule: Module {
  public func definition() -> ModuleDefinition {
    Name("SwipeCard")

    View(SwipeCardView.self) {
      Events("onCommit", "onCancel", "onGone", "onSwipe")

      Prop("rightOverlay") { (view: SwipeCardView, shown: Bool?) in
        view.rightOverlay = shown ?? true
      }

      Prop("highlightKey") { (view: SwipeCardView, key: Int?) in
        view.highlightKey = key ?? 0
      }

      Prop("right") { (view: SwipeCardView, side: SideRecord) in
        view.take(Side(side), on: .right)
      }

      Prop("left") { (view: SwipeCardView, side: SideRecord) in
        view.take(Side(side), on: .left)
      }

      Prop("blocked") { (view: SwipeCardView, side: SideRecord?) in
        view.blocked = side.map(Side.init)
      }

      Prop("corner") { (view: SwipeCardView, corner: Double?) in
        view.corner = CGFloat(corner ?? 0)
      }

      Prop("label") { (view: SwipeCardView, label: String?) in
        view.label = label ?? ""
      }

      Prop("swipeEnabled") { (view: SwipeCardView, enabled: Bool?) in
        view.swipeEnabled = enabled ?? true
      }

      Prop("horizontalActivation") { (view: SwipeCardView, distance: Double?) in
        if let distance, distance.isFinite, distance > 0 {
          view.horizontalActivation = CGFloat(distance)
        } else {
          view.horizontalActivation = AxisPan.defaultHorizontalActivation
        }
      }

      Prop("verticalFail") { (view: SwipeCardView, distance: Double?) in
        if let distance, distance.isFinite, distance > 0 {
          view.verticalFail = CGFloat(distance)
        } else {
          view.verticalFail = AxisPan.defaultVerticalFail
        }
      }

      Prop("horizontalSlope") { (view: SwipeCardView, slope: Double?) in
        if let slope, slope.isFinite, slope > 0 {
          view.horizontalSlope = CGFloat(slope)
        } else {
          view.horizontalSlope = AxisPan.defaultHorizontalSlope
        }
      }

      AsyncFunction("commit") { (view: SwipeCardView, side: String) -> Bool in
        guard let direction = Direction(rawValue: side) else { return false }
        return view.commit(toward: direction, by: .press)
      }

      AsyncFunction("bringBack") { (view: SwipeCardView, promise: Promise) in
        view.bringBack { landed in promise.resolve(landed) }
      }
    }
  }
}
