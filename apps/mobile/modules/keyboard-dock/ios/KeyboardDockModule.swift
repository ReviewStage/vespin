import ExpoModulesCore
import UIKit

public final class KeyboardDockModule: Module {
  public func definition() -> ModuleDefinition {
    Name("KeyboardDock")

    View(KeyboardDockView.self) {
      Events("onOverlap")
    }

    View(KeyboardDockScrollView.self) {
      Prop("follows") { (view: KeyboardDockScrollView, follows: Bool) in
        view.follows = follows
      }
    }

    View(KeyboardDeckView.self) {
      Events("onOverlap")

      Prop("active") { (view: KeyboardDeckView, active: Bool?) in
        view.active = active ?? true
      }

      Prop("restingTop") { (view: KeyboardDeckView, value: Double?) in
        view.restingTop = CGFloat(value ?? 0)
      }

      Prop("raisedTop") { (view: KeyboardDeckView, value: Double?) in
        view.raisedTop = CGFloat(value ?? 0)
      }

      Prop("sideInset") { (view: KeyboardDeckView, value: Double?) in
        view.sideInset = CGFloat(value ?? 0)
      }

      Prop("deckGap") { (view: KeyboardDeckView, value: Double?) in
        view.deckGap = CGFloat(value ?? 0)
      }

      Prop("keyboardGap") { (view: KeyboardDeckView, value: Double?) in
        view.keyboardGap = CGFloat(value ?? 0)
      }
    }
  }
}

private let overlapStep: CGFloat = 0.5

private let edgeLooks = 20
private let edgeLookPause: TimeInterval = 0.5

private let scrollViewDepth = 8

private let endReach: CGFloat = 48

final class KeyboardDockView: ExpoView {
  let onOverlap = EventDispatcher()

  private var told: CGFloat?

  private var toldInset: CGFloat?

  private var announcedLift: CGFloat?

  private var tracking = false

  private weak var lifted: UIView?

  private let edge = UIScrollEdgeElementContainerInteraction()

  private let edgeSpan = EdgeSpan()

  private var looksLeft = edgeLooks
  private var lookPending = false

  private var tracker: KeyboardTracker?

  private var trackerMoves: NSKeyValueObservation?

  private weak var typing: UIResponder?

  private var mounted: [UIView] = []

  private weak var roomed: UIScrollView?

  private weak var roomer: KeyboardDockScrollView?

  private var barMoves: NSKeyValueObservation?

  private var sizeMoves: NSKeyValueObservation?

  private weak var watchedBar: UIView?

  private var lastLift: CGFloat = 0

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    let center = NotificationCenter.default
    center.addObserver(self, selector: #selector(keyboardWillMove), name: UIResponder.keyboardWillChangeFrameNotification, object: nil)
    center.addObserver(self, selector: #selector(keyboardDidMove), name: UIResponder.keyboardDidChangeFrameNotification, object: nil)
    center.addObserver(self, selector: #selector(keyboardDidHide), name: UIResponder.keyboardDidHideNotification, object: nil)
  }

  deinit {
    NotificationCenter.default.removeObserver(self)
  }

  @objc private func keyboardWillMove() {
    typing = FirstResponder.current()
    window?.layoutIfNeeded()
    follow()
  }

  @objc private func keyboardDidMove() {
    typing = FirstResponder.current()
    follow()
  }

  @objc private func keyboardDidHide() {
    follow()
  }

  private func trackerMoved() {
    tracking = true
    follow()
    tracking = false
  }

  private func standTracker(in window: UIWindow) {
    letTrackerGo()
    let view = KeyboardTracker(frame: .zero)
    view.attach(in: window)
    tracker = view
    window.layoutIfNeeded()
    trackerMoves = view.observe(\.center, options: [.new]) { [weak self] _, _ in
      MainActor.assumeIsolated { self?.trackerMoved() }
    }
  }

  private func letTrackerGo() {
    trackerMoves?.invalidate()
    trackerMoves = nil
    tracker?.letGo()
    tracker = nil
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    guard let window else {
      letTrackerGo()
      setDown()
      return
    }
    looksLeft = edgeLooks
    typing = FirstResponder.current()
    standTracker(in: window)
    follow()
  }

  override func mountChildComponentView(_ childComponentView: UIView, index: Int) {
    super.mountChildComponentView(childComponentView, index: index)
    mounted.insert(childComponentView, at: min(max(index, 0), mounted.count))
    watchBar()
    setNeedsLayout()
  }

  override func unmountChildComponentView(_ childComponentView: UIView, index: Int) {
    mounted.removeAll { $0 === childComponentView }
    super.unmountChildComponentView(childComponentView, index: index)
    watchBar()
  }

  func room(_ scroller: UIScrollView?, for marker: KeyboardDockScrollView?) {
    roomer = marker
    if scroller !== roomed {
      sizeMoves?.invalidate()
      sizeMoves = scroller?.observe(\.contentSize, options: [.old, .new]) { [weak self] _, change in
        let old = change.oldValue
        MainActor.assumeIsolated { self?.contentGrew(from: old) }
      }
    }
    roomed = scroller
    roomScroll()
  }

  private func contentGrew(from old: CGSize?) {
    guard let scroller = roomed, let old, roomer?.follows == true, !scroller.isTracking, !scroller.isDecelerating else { return }
    guard scroller.contentSize.height - old.height >= overlapStep else { return }
    let wasEnd = old.height - scroller.bounds.height + scroller.contentInset.bottom
    guard wasEnd > -scroller.adjustedContentInset.top, scroller.contentOffset.y >= wasEnd - endReach else { return }
    let end = endOffset(of: scroller)
    if end - scroller.contentOffset.y >= overlapStep {
      scroller.contentOffset = CGPoint(x: scroller.contentOffset.x, y: end)
    }
  }

  func isRooming(_ scroller: UIScrollView?) -> Bool {
    roomed === scroller
  }

  private func watchBar() {
    let bar = mounted.count > 1 ? mounted.last : nil
    guard bar !== watchedBar else { return }
    barMoves?.invalidate()
    barMoves = nil
    watchedBar = bar
    barMoves = bar?.observe(\.bounds, options: [.new]) { [weak self] _, _ in
      MainActor.assumeIsolated { self?.roomScroll() }
    }
  }

  private func roomScroll() {
    guard let scroller = roomed, scroller.window != nil, let bar = mounted.last, mounted.count > 1 else { return }
    let barTop = bar.center.y - bar.bounds.height / 2 - lastLift
    let scrollerBottom = scroller.convert(CGPoint(x: 0, y: scroller.bounds.maxY), to: self).y
    let room = max(0, scrollerBottom - barTop)
    var inset = scroller.contentInset
    guard abs(inset.bottom - room) >= overlapStep else { return }
    let reading = scroller.isTracking || scroller.isDecelerating
    let atEnd = roomer?.follows == true && !reading && scroller.contentOffset.y >= endOffset(of: scroller) - endReach
    inset.bottom = room
    scroller.contentInset = inset
    var indicator = scroller.verticalScrollIndicatorInsets
    indicator.bottom = room
    scroller.verticalScrollIndicatorInsets = indicator
    guard atEnd else { return }
    let end = endOffset(of: scroller)
    if abs(scroller.contentOffset.y - end) >= overlapStep {
      scroller.contentOffset = CGPoint(x: scroller.contentOffset.x, y: end)
    }
  }

  override func willRemoveSubview(_ subview: UIView) {
    super.willRemoveSubview(subview)
    if subview === lifted { setDown() }
    if subview === edge.view {
      subview.removeInteraction(edge)
      edgeSpan.removeFromSuperview()
    }
  }

  private func setDown() {
    lifted?.transform = .identity
    lifted = nil
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    follow()
    keepTopEdge()
  }

  override func safeAreaInsetsDidChange() {
    super.safeAreaInsetsDidChange()
    follow()
  }

  private func standAsEdge() {
    if edgeStands() { return }
    letEdgeGo()
    findEdge()
  }

  private func findEdge() {
    guard let bar = mounted.last, mounted.count > 1 else { return }

    guard let scroller = mounted.dropLast().lazy.compactMap({ firstScrollView(in: $0) }).first else {
      lookAgainSoon()
      return
    }

    letEdgeGo()
    edge.edge = .bottom
    edge.scrollView = scroller
    scroller.bottomEdgeEffect.style = .soft
    scroller.topEdgeEffect.style = .soft
    edgeSpan.frame = bar.bounds
    bar.addSubview(edgeSpan)
    bar.addInteraction(edge)
    looksLeft = edgeLooks
  }

  private func keepTopEdge() {
    guard let held = edge.scrollView, held.topEdgeEffect.style != .soft else { return }
    held.topEdgeEffect.style = .soft
  }

  private func edgeStands() -> Bool {
    guard let bar = mounted.last, mounted.count > 1, let held = edge.scrollView, held.window != nil else {
      return false
    }

    return edge.view === bar && edgeSpan.superview === bar && mounted.dropLast().contains(where: { held.isDescendant(of: $0) })
  }

  private func keepEdge() {
    guard !edgeStands() else { return }
    letEdgeGo()
    lookAgainSoon()
  }

  private func letEdgeGo() {
    guard let held = edge.scrollView else { return }
    held.bottomEdgeEffect.style = .automatic
    held.topEdgeEffect.style = .automatic
    edge.view?.removeInteraction(edge)
    edgeSpan.removeFromSuperview()
    edge.scrollView = nil
    looksLeft = edgeLooks
  }

  private func lookAgainSoon() {
    guard looksLeft > 0, !lookPending, window != nil else { return }
    looksLeft -= 1
    lookPending = true
    DispatchQueue.main.asyncAfter(deadline: .now() + edgeLookPause) { [weak self] in
      guard let self else { return }
      self.lookPending = false
      if self.window != nil, !self.edgeStands() { self.findEdge() }
    }
  }

  @discardableResult
  private func follow() -> CGFloat {
    guard window != nil else { return 0 }
    let overlap = max(0, bounds.maxY - keyboardTop())
    let lift = max(0, overlap - safeAreaInsets.bottom)

    if let bar = mounted.last, mounted.count > 1 {
      if bar !== lifted { setDown() }
      bar.transform = lift > 0 ? CGAffineTransform(translationX: 0, y: -lift) : .identity
      lifted = bar
    }
    lastLift = lift
    roomScroll()

    if tracking { keepEdge() } else { standAsEdge() }

    guard !tracking else { return overlap }

    if abs((announcedLift ?? 0) - lift) >= overlapStep {
      announcedLift = lift
      UIAccessibility.post(notification: .layoutChanged, argument: nil)
    }

    let inset = safeAreaInsets.bottom
    let insetMoved = toldInset.map { abs($0 - inset) >= overlapStep } ?? true

    if !insetMoved, let was = told, abs(was - overlap) < overlapStep, (was == 0) == (overlap == 0) { return overlap }
    told = overlap
    toldInset = inset
    onOverlap(["overlap": overlap, "inset": inset])
    return overlap
  }
}

extension KeyboardDockView {
  fileprivate func keyboardTop() -> CGFloat {
    guard let window, let tracker, tracker.window === window else { return bounds.maxY }
    let guideTop = convert(tracker.bounds, from: tracker).maxY
    guard let accessory = typing?.inputAccessoryView, accessory.window != nil, !accessory.isHidden else {
      return guideTop
    }

    let placed = accessory.convert(accessory.bounds, to: self)
    return placed.maxY >= guideTop - overlapStep ? min(guideTop, placed.minY) : guideTop
  }
}

private final class EdgeSpan: UIControl {
  override init(frame: CGRect) {
    super.init(frame: frame)
    autoresizingMask = [.flexibleWidth, .flexibleHeight]
    backgroundColor = .clear
    isUserInteractionEnabled = false
    isAccessibilityElement = false
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) {
    fatalError("init(coder:) is not used")
  }
}

private final class KeyboardTracker: UIView {
  private var held = true
  private var attaching = false

  override init(frame: CGRect) {
    super.init(frame: frame)
    isHidden = true
    isUserInteractionEnabled = false
    translatesAutoresizingMaskIntoConstraints = false
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) {
    fatalError("init(coder:) is not used")
  }

  func attach(in window: UIWindow, passingOver leaving: UIView? = nil) {
    guard held, let host = trackerHost(in: window, passingOver: leaving), host !== superview else { return }
    attaching = true
    defer { attaching = false }
    host.addSubview(self)
    let guide = host.keyboardLayoutGuide
    guide.followsUndockedKeyboard = false
    guide.usesBottomSafeArea = false
    NSLayoutConstraint.activate([
      leadingAnchor.constraint(equalTo: host.leadingAnchor),
      widthAnchor.constraint(equalToConstant: 0),
      heightAnchor.constraint(equalToConstant: 0),
      bottomAnchor.constraint(equalTo: guide.topAnchor),
    ])
  }

  func letGo() {
    held = false
    removeFromSuperview()
  }

  override func willMove(toWindow newWindow: UIWindow?) {
    super.willMove(toWindow: newWindow)
    guard newWindow == nil, held, !attaching, let window else { return }
    attach(in: window, passingOver: superview)
  }
}

@MainActor
private func trackerHost(in window: UIWindow, passingOver leaving: UIView?) -> UIView? {
  guard let root = window.rootViewController else { return nil }
  let standing = sequence(first: root, next: { $0.presentedViewController })
    .compactMap(\.viewIfLoaded)
    .filter { $0.window === window && $0 !== leaving }
  guard let first = standing.first else { return nil }

  return first === root.viewIfLoaded ? first : standing.last
}

private final class FirstResponder: NSObject {
  static weak var found: UIResponder?

  static func current() -> UIResponder? {
    found = nil
    UIApplication.shared.sendAction(#selector(UIResponder.vespinDockClaimFirstResponder), to: nil, from: nil, for: nil)
    return found
  }
}

extension UIResponder {
  @objc fileprivate func vespinDockClaimFirstResponder() {
    FirstResponder.found = self
  }
}

@MainActor
private func endOffset(of scroller: UIScrollView) -> CGFloat {
  max(
    -scroller.adjustedContentInset.top,
    scroller.contentSize.height - scroller.bounds.height + scroller.contentInset.bottom
  )
}

final class KeyboardDockScrollView: ExpoView {
  var follows = true

  private weak var dock: KeyboardDockView?

  private weak var found: UIScrollView?

  override func didMoveToWindow() {
    super.didMoveToWindow()
    guard window != nil else {
      if let dock, dock.isRooming(found) { dock.room(nil, for: nil) }
      dock = nil
      found = nil
      return
    }
    tell()
  }

  override func mountChildComponentView(_ childComponentView: UIView, index: Int) {
    super.mountChildComponentView(childComponentView, index: index)
    tell()
    DispatchQueue.main.async { [weak self] in self?.tell() }
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    tell()
  }

  private func tell() {
    guard window != nil else { return }
    var above = superview
    while let view = above, !(view is KeyboardDockView) { above = view.superview }
    let holder = above as? KeyboardDockView
    let scroller = firstScrollView(in: self)
    if holder === dock, scroller === found, holder?.isRooming(scroller) != false { return }
    dock = holder
    found = scroller
    holder?.room(scroller, for: self)
  }
}

private func firstScrollView(in root: UIView) -> UIScrollView? {
  var level: [UIView] = [root]
  for _ in 0..<scrollViewDepth where !level.isEmpty {
    if let found = level.lazy.compactMap({ $0 as? UIScrollView }).first(where: { !($0 is UITextView) }) { return found }
    level = level.flatMap(\.subviews)
  }
  return nil
}

final class KeyboardDeckView: ExpoView {
  let onOverlap = EventDispatcher()

  var active = true {
    didSet {
      if !active { restoreBar() } else { follow() }
    }
  }

  var restingTop: CGFloat = 0 {
    didSet { setNeedsLayout() }
  }

  var raisedTop: CGFloat = 0 {
    didSet { setNeedsLayout() }
  }

  var sideInset: CGFloat = 0 {
    didSet { setNeedsLayout() }
  }

  var deckGap: CGFloat = 0 {
    didSet { setNeedsLayout() }
  }

  var keyboardGap: CGFloat = 0 {
    didSet { setNeedsLayout() }
  }

  private var told: CGFloat?
  private var toldInset: CGFloat?
  private var announced: CGFloat?
  private var fullOverlap: CGFloat = 0
  private var tracking = false
  private var tracker: KeyboardTracker?
  private var trackerMoves: NSKeyValueObservation?
  private weak var typing: UIResponder?
  private weak var dimmedBar: UINavigationBar?
  private var mounted: [UIView] = []

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    let center = NotificationCenter.default
    center.addObserver(self, selector: #selector(keyboardWillMove(_:)), name: UIResponder.keyboardWillChangeFrameNotification, object: nil)
    center.addObserver(self, selector: #selector(keyboardDidMove), name: UIResponder.keyboardDidChangeFrameNotification, object: nil)
    center.addObserver(self, selector: #selector(keyboardDidHide), name: UIResponder.keyboardDidHideNotification, object: nil)
  }

  deinit {
    NotificationCenter.default.removeObserver(self)
  }

  @objc private func keyboardWillMove(_ note: Notification) {
    typing = FirstResponder.current()
    if let raw = note.userInfo?[UIResponder.keyboardFrameEndUserInfoKey] as? CGRect, let window {
      let local = convert(raw, from: window)
      let nextOverlap = max(0, bounds.maxY - local.minY)
      if nextOverlap > overlapStep { fullOverlap = nextOverlap }
    }
    window?.layoutIfNeeded()
    follow()
  }

  @objc private func keyboardDidMove() {
    typing = FirstResponder.current()
    follow()
  }

  @objc private func keyboardDidHide() {
    follow()
  }

  private func trackerMoved() {
    tracking = true
    follow()
    tracking = false
  }

  private func standTracker(in window: UIWindow) {
    letTrackerGo()
    let view = KeyboardTracker(frame: .zero)
    view.attach(in: window)
    tracker = view
    window.layoutIfNeeded()
    trackerMoves = view.observe(\.center, options: [.new]) { [weak self] _, _ in
      MainActor.assumeIsolated { self?.trackerMoved() }
    }
  }

  private func letTrackerGo() {
    trackerMoves?.invalidate()
    trackerMoves = nil
    tracker?.letGo()
    tracker = nil
  }

  override func willMove(toWindow newWindow: UIWindow?) {
    super.willMove(toWindow: newWindow)
    if newWindow == nil { restoreBar() }
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    guard let window else {
      letTrackerGo()
      restoreBar()
      return
    }
    typing = FirstResponder.current()
    standTracker(in: window)
    follow()
  }

  override func mountChildComponentView(_ childComponentView: UIView, index: Int) {
    super.mountChildComponentView(childComponentView, index: index)
    mounted.insert(childComponentView, at: min(max(index, 0), mounted.count))
    setNeedsLayout()
  }

  override func unmountChildComponentView(_ childComponentView: UIView, index: Int) {
    mounted.removeAll { $0 === childComponentView }
    super.unmountChildComponentView(childComponentView, index: index)
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    follow()
  }

  override func safeAreaInsetsDidChange() {
    super.safeAreaInsetsDidChange()
    follow()
  }

  private func ownerController() -> UIViewController? {
    var current: UIResponder? = next
    while let responder = current {
      if let controller = responder as? UIViewController { return controller }
      current = responder.next
    }
    return nil
  }

  private func restoreBar() {
    guard let bar = dimmedBar else { return }
    bar.alpha = 1
    bar.isUserInteractionEnabled = true
    dimmedBar = nil
  }

  private func applyBar(progress: CGFloat) {
    guard active, window != nil,
      let owner = ownerController(),
      let nav = owner.navigationController,
      nav.topViewController === owner
    else {
      restoreBar()
      return
    }
    let bar = nav.navigationBar
    if dimmedBar !== bar { restoreBar() }
    bar.alpha = 1 - progress
    bar.isUserInteractionEnabled = progress < 0.5
    dimmedBar = progress > 0 ? bar : nil
  }

  private func keyboardTop() -> CGFloat {
    guard let window, let tracker, tracker.window === window else { return bounds.maxY }
    let guideTop = convert(tracker.bounds, from: tracker).maxY
    guard let accessory = typing?.inputAccessoryView, accessory.window != nil, !accessory.isHidden else {
      return guideTop
    }
    let placed = accessory.convert(accessory.bounds, to: self)
    return placed.maxY >= guideTop - overlapStep ? min(guideTop, placed.minY) : guideTop
  }

  private func fitCardTree(in deck: UIView, size: CGSize) {
    let deckBounds = CGRect(origin: .zero, size: size)
    for slot in deck.subviews {
      if slot.frame != deckBounds {
        slot.frame = deckBounds
        slot.layoutIfNeeded()
      }
      for cardHost in slot.subviews {
        let isSwipeCard = String(describing: type(of: cardHost)) == "SwipeCardView"
        guard isSwipeCard || slot.subviews.count == 1 else { continue }
        if cardHost.frame != deckBounds {
          cardHost.frame = deckBounds
          cardHost.layoutIfNeeded()
        }
        guard isSwipeCard else { continue }
        if let card = cardHost.subviews.first,
          let content = card.subviews.first,
          let face = content.subviews.first,
          face.frame != content.bounds
        {
          face.frame = content.bounds
          face.layoutIfNeeded()
        }
      }
    }
  }

  @discardableResult
  private func follow() -> CGFloat {
    guard window != nil else { return 0 }
    let overlap = max(0, bounds.maxY - keyboardTop())
    if overlap > fullOverlap { fullOverlap = overlap }
    let progress: CGFloat = overlap <= overlapStep ? 0 : fullOverlap > overlapStep ? min(max(overlap / fullOverlap, 0), 1) : 1

    applyBar(progress: progress)

    if mounted.count > 1, bounds.width > 0, bounds.height > 0 {
      let foot = mounted[0]
      let deck = mounted[1]
      let restingBottom = foot.frame.height > 0 ? foot.frame.minY - deckGap : bounds.maxY - max(safeAreaInsets.bottom, sideInset)
      let keyboardEdge = overlap > overlapStep ? bounds.maxY - overlap - keyboardGap : restingBottom
      let top = restingTop + (raisedTop - restingTop) * progress
      let bottom = min(restingBottom, keyboardEdge)
      let target = CGRect(
        x: sideInset,
        y: top,
        width: max(0, bounds.width - sideInset * 2),
        height: max(0, bottom - top)
      )
      if deck.frame != target {
        let place = {
          deck.frame = target
          self.fitCardTree(in: deck, size: target.size)
        }
        if deck.frame.width != target.width {
          UIView.performWithoutAnimation(place)
        } else {
          place()
        }
      }
    }

    guard !tracking else { return overlap }

    if abs((announced ?? 0) - overlap) >= overlapStep {
      announced = overlap
      UIAccessibility.post(notification: .layoutChanged, argument: nil)
    }

    let inset = safeAreaInsets.bottom
    let insetMoved = toldInset.map { abs($0 - inset) >= overlapStep } ?? true
    if !insetMoved, let was = told, abs(was - overlap) < overlapStep, (was == 0) == (overlap == 0) {
      return overlap
    }
    told = overlap
    toldInset = inset
    onOverlap(["overlap": overlap, "inset": inset, "progress": progress])
    return overlap
  }
}
