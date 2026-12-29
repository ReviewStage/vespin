import ExpoModulesCore
import UIKit

public final class KeyboardDockModule: Module {
  public func definition() -> ModuleDefinition {
    Name("KeyboardDock")

    View(KeyboardDockView.self) {
      Events("onOverlap")

      Prop("bottomEdge") { (view: KeyboardDockView, value: Bool?) in
        view.bottomEdge = value ?? true
      }

      Prop("dismissPadding") { (view: KeyboardDockView, value: Double?) in
        view.keyboardLayoutGuide.keyboardDismissPadding = CGFloat(value ?? 0)
      }

      Prop("riseDuration") { (view: KeyboardDockView, value: Double?) in
        view.riseDuration = value ?? 0
      }

      Prop("riseBounce") { (view: KeyboardDockView, value: Double?) in
        view.riseBounce = CGFloat(value ?? 0)
      }

      Prop("rise") { (view: KeyboardDockView, value: Double?) in
        view.rise = CGFloat(value ?? 0)
      }
    }

    View(KeyboardDockScrollView.self) {
      Prop("follows") { (view: KeyboardDockScrollView, follows: Bool) in
        view.follows = follows
      }

      Prop("arrivals") { (view: KeyboardDockScrollView, arrivals: Int) in
        view.arrivals = arrivals
      }
    }

    View(KeyboardDockHeadView.self) {
      Prop("stands") { (view: KeyboardDockHeadView, stands: Bool) in
        view.stands = stands
      }
    }

    View(KeyboardDeckView.self) {
      Events("onOverlap")

      Prop("active") { (view: KeyboardDeckView, active: Bool?) in
        view.active = active ?? true
      }

      Prop("dismissPadding") { (view: KeyboardDeckView, value: Double?) in
        view.keyboardLayoutGuide.keyboardDismissPadding = CGFloat(value ?? 0)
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

private let edgeLooks = 20
private let edgeLookPause: TimeInterval = 0.5

private let scrollViewDepth = 8

private let endReach: CGFloat = 48

private let glideDuration: TimeInterval = 0.35
private let glideBounce: CGFloat = 0.1

final class KeyboardDockView: ExpoView {
  let onOverlap = EventDispatcher()

  private var told: CGFloat?

  private var toldInset: CGFloat?

  private var announcedLift: CGFloat?

  private let follower = KeyboardFollower()

  private weak var lifted: UIView?

  private let edge = UIScrollEdgeElementContainerInteraction()

  private let headEdge = UIScrollEdgeElementContainerInteraction()

  private weak var head: UIView?

  private var looksLeft = edgeLooks
  private var lookPending = false

  private var mounted: [UIView] = []

  private weak var roomed: UIScrollView?

  private weak var roomer: KeyboardDockScrollView?

  private var barMoves: NSKeyValueObservation?

  private var sizeMoves: NSKeyValueObservation?

  private weak var watchedBar: UIView?

  private var lastLift: CGFloat = 0

  var riseDuration: TimeInterval = 0

  var riseBounce: CGFloat = 0

  var rise: CGFloat = 0 {
    didSet {
      guard rise != oldValue else { return }
      guard window != nil, lifted != nil, !UIAccessibility.isReduceMotionEnabled else {
        follow()
        return
      }
      UIView.animate(
        springDuration: riseDuration, bounce: riseBounce, options: [.allowUserInteraction, .beginFromCurrentState],
        animations: { self.follow() })
    }
  }

  var bottomEdge = true {
    didSet {
      guard bottomEdge != oldValue else { return }
      letEdgeGo()
      findEdge()
    }
  }

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    follower.onMove = { [weak self] in self?.follow() }
    let center = NotificationCenter.default
    center.addObserver(self, selector: #selector(keyboardWillMove), name: UIResponder.keyboardWillChangeFrameNotification, object: nil)
    center.addObserver(self, selector: #selector(keyboardDidMove), name: UIResponder.keyboardDidChangeFrameNotification, object: nil)
    center.addObserver(self, selector: #selector(keyboardDidHide), name: UIResponder.keyboardDidHideNotification, object: nil)
  }

  deinit {
    NotificationCenter.default.removeObserver(self)
  }

  @objc private func keyboardWillMove() {
    follower.readTyping()
    window?.layoutIfNeeded()
    follow()
  }

  @objc private func keyboardDidMove() {
    follower.readTyping()
    follow()
  }

  @objc private func keyboardDidHide() {
    follow()
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    guard let window else {
      follower.letGo()
      setDown()
      return
    }
    looksLeft = edgeLooks
    follower.stand(in: window)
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
    let distance = end - scroller.contentOffset.y
    guard distance >= overlapStep else { return }
    let place = { scroller.contentOffset = CGPoint(x: scroller.contentOffset.x, y: end) }
    if roomer?.isArriving == true, distance <= scroller.bounds.height {
      UIView.animate(
        springDuration: glideDuration, bounce: glideBounce, options: [.allowUserInteraction, .beginFromCurrentState],
        animations: place)
    } else {
      place()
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
    let indicatorRoom = max(0, room - safeAreaInsets.bottom)
    if abs(scroller.verticalScrollIndicatorInsets.bottom - indicatorRoom) >= overlapStep {
      scroller.verticalScrollIndicatorInsets.bottom = indicatorRoom
    }
    var inset = scroller.contentInset
    guard abs(inset.bottom - room) >= overlapStep else { return }
    let reading = scroller.isTracking || scroller.isDecelerating
    let atEnd = roomer?.follows == true && !reading && scroller.contentOffset.y >= endOffset(of: scroller) - endReach
    inset.bottom = room
    scroller.contentInset = inset
    guard atEnd else { return }
    let end = endOffset(of: scroller)
    if abs(scroller.contentOffset.y - end) >= overlapStep {
      scroller.contentOffset = CGPoint(x: scroller.contentOffset.x, y: end)
    }
  }

  override func willRemoveSubview(_ subview: UIView) {
    super.willRemoveSubview(subview)
    if subview === lifted { setDown() }
    if subview === edge.view { subview.removeInteraction(edge) }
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

  private var pages: ArraySlice<UIView> {
    mounted.count > 1 ? mounted.dropLast() : mounted[...]
  }

  private func findEdge() {
    let bar = mounted.count > 1 ? mounted.last : nil

    guard let scroller = pages.lazy.compactMap({ firstScrollView(in: $0) }).first else {
      lookAgainSoon()
      return
    }

    letEdgeGo()
    edge.edge = .bottom
    edge.scrollView = scroller
    scroller.topEdgeEffect.style = .soft
    if bottomEdge, let bar {
      scroller.bottomEdgeEffect.style = .soft
      bar.addInteraction(edge)
    }
    standHead()
    looksLeft = edgeLooks
  }

  func stand(head view: UIView) {
    head = view
    standHead()
  }

  func letGo(head view: UIView) {
    guard head === view else { return }
    head = nil
    standHead()
  }

  private func standHead() {
    if let was = headEdge.view, was !== head { was.removeInteraction(headEdge) }
    headEdge.edge = .top
    headEdge.scrollView = head == nil ? nil : edge.scrollView
    if let head, headEdge.view !== head { head.addInteraction(headEdge) }
  }

  private func keepTopEdge() {
    guard let held = edge.scrollView, held.topEdgeEffect.style != .soft else { return }
    held.topEdgeEffect.style = .soft
  }

  private func edgeStands() -> Bool {
    guard let held = edge.scrollView, held.window != nil else { return false }
    let bar = mounted.count > 1 ? mounted.last : nil

    return edge.view === (bottomEdge ? bar : nil) && pages.contains(where: { held.isDescendant(of: $0) })
  }

  private func keepEdge() {
    guard !edgeStands() else { return }
    letEdgeGo()
    lookAgainSoon()
  }

  private func letEdgeGo() {
    guard let held = edge.scrollView else { return }
    held.bottomEdgeEffect.style = .automatic
    edge.view?.removeInteraction(edge)
    edge.scrollView = nil
    standHead()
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
    let overlap = max(0, bounds.maxY - follower.keyboardTop(in: self))
    let lift = max(0, overlap - safeAreaInsets.bottom)

    if let bar = mounted.last, mounted.count > 1 {
      if bar !== lifted { setDown() }
      let raised = lift + rise
      bar.transform = raised > 0 ? CGAffineTransform(translationX: 0, y: -raised) : .identity
      lifted = bar
    }
    lastLift = lift + rise
    roomScroll()

    if follower.tracking { keepEdge() } else { standAsEdge() }

    guard !follower.tracking else { return overlap }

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

@MainActor
private func endOffset(of scroller: UIScrollView) -> CGFloat {
  max(
    -scroller.adjustedContentInset.top,
    scroller.contentSize.height - scroller.bounds.height + scroller.contentInset.bottom
  )
}

final class KeyboardDockScrollView: ExpoView {
  var follows = true

  var arrivals = 0 {
    didSet {
      if arrivals > oldValue { arrivedAt = CACurrentMediaTime() }
    }
  }

  private var arrivedAt: CFTimeInterval?

  var isArriving: Bool {
    arrivedAt.map { CACurrentMediaTime() - $0 < glideDuration } ?? false
  }

  private weak var dock: KeyboardDockView?

  private weak var found: UIScrollView?

  override func didMoveToWindow() {
    super.didMoveToWindow()
    guard window != nil else { return letGo() }
    tell()
  }

  override func mountChildComponentView(_ childComponentView: UIView, index: Int) {
    super.mountChildComponentView(childComponentView, index: index)
    tell()
    DispatchQueue.main.async { [weak self] in self?.tell() }
  }

  override func unmountChildComponentView(_ childComponentView: UIView, index: Int) {
    super.unmountChildComponentView(childComponentView, index: index)
    letGo()
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    tell()
  }

  private func letGo() {
    if let dock, dock.isRooming(found) { dock.room(nil, for: nil) }
    dock = nil
    found = nil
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

final class KeyboardDockHeadView: ExpoView {
  var stands = false {
    didSet {
      if stands != oldValue { tell() }
    }
  }

  private weak var dock: KeyboardDockView?

  override func didMoveToWindow() {
    super.didMoveToWindow()
    tell()
  }

  private func tell() {
    dock?.letGo(head: self)
    dock = nil
    guard stands, window != nil else { return }
    var above = superview
    while let view = above, !(view is KeyboardDockView) { above = view.superview }
    dock = above as? KeyboardDockView
    dock?.stand(head: self)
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
  private let follower = KeyboardFollower()
  private weak var dimmedBar: UINavigationBar?
  private var mounted: [UIView] = []

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    follower.onMove = { [weak self] in self?.follow() }
    let center = NotificationCenter.default
    center.addObserver(self, selector: #selector(keyboardWillMove(_:)), name: UIResponder.keyboardWillChangeFrameNotification, object: nil)
    center.addObserver(self, selector: #selector(keyboardDidMove), name: UIResponder.keyboardDidChangeFrameNotification, object: nil)
    center.addObserver(self, selector: #selector(keyboardDidHide), name: UIResponder.keyboardDidHideNotification, object: nil)
  }

  deinit {
    NotificationCenter.default.removeObserver(self)
  }

  @objc private func keyboardWillMove(_ note: Notification) {
    follower.readTyping()
    if let raw = note.userInfo?[UIResponder.keyboardFrameEndUserInfoKey] as? CGRect, let window {
      let local = convert(raw, from: window)
      let nextOverlap = max(0, bounds.maxY - local.minY)
      if nextOverlap > overlapStep { fullOverlap = nextOverlap }
    }
    window?.layoutIfNeeded()
    follow()
  }

  @objc private func keyboardDidMove() {
    follower.readTyping()
    follow()
  }

  @objc private func keyboardDidHide() {
    follow()
  }

  override func willMove(toWindow newWindow: UIWindow?) {
    super.willMove(toWindow: newWindow)
    if newWindow == nil { restoreBar() }
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    guard let window else {
      follower.letGo()
      restoreBar()
      return
    }
    follower.stand(in: window)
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

  private func fitSlots(in deck: UIView) {
    for slot in deck.subviews where slot.frame != deck.bounds {
      let filling = slot.subviews.filter { $0.frame == slot.bounds }
      slot.frame = deck.bounds
      filling.forEach { $0.frame = slot.bounds }
      slot.layoutIfNeeded()
    }
  }

  @discardableResult
  private func follow() -> CGFloat {
    guard window != nil else { return 0 }
    let overlap = max(0, bounds.maxY - follower.keyboardTop(in: self))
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
          self.fitSlots(in: deck)
        }
        if deck.frame.width != target.width {
          UIView.performWithoutAnimation(place)
        } else {
          place()
        }
      }
    }

    guard !follower.tracking else { return overlap }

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
