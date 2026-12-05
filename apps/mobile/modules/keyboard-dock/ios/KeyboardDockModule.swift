import ExpoModulesCore
import UIKit

public final class KeyboardDockModule: Module {
  public func definition() -> ModuleDefinition {
    Name("KeyboardDock")

    View(KeyboardDockView.self) {
      Events("onOverlap")
    }
  }
}

private let overlapStep: CGFloat = 0.5

private let edgeLooks = 20
private let edgeLookPause: TimeInterval = 0.5

private let scrollViewDepth = 8

private let regularWindowPoints: CGFloat = 600

final class KeyboardDockView: ExpoView {
  let onOverlap = EventDispatcher()

  private var told: CGFloat?

  private var toldInset: CGFloat?

  private var announcedLift: CGFloat?

  private var tracking = false

  private weak var lifted: UIView?

  private let edge = UIScrollEdgeElementContainerInteraction()

  private var looksLeft = edgeLooks
  private var lookPending = false

  private var tracker: KeyboardTracker?

  private var trackerMoves: NSKeyValueObservation?

  private weak var typing: UIResponder?

  private var mounted: [UIView] = []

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
    setNeedsLayout()
  }

  override func unmountChildComponentView(_ childComponentView: UIView, index: Int) {
    mounted.removeAll { $0 === childComponentView }
    super.unmountChildComponentView(childComponentView, index: index)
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
    scroller.topEdgeEffect.style = topEdgeStyle()
    bar.addInteraction(edge)
    looksLeft = edgeLooks
  }

  private func topEdgeStyle() -> UIScrollEdgeEffect.Style {
    guard let size = window?.bounds.size else { return .soft }
    let regular = size.width >= regularWindowPoints && size.height >= regularWindowPoints
    return regular ? .hard : .soft
  }

  private func keepTopEdge() {
    guard let held = edge.scrollView else { return }
    let style = topEdgeStyle()
    if held.topEdgeEffect.style != style { held.topEdgeEffect.style = style }
  }

  private func edgeStands() -> Bool {
    guard let bar = mounted.last, mounted.count > 1, let held = edge.scrollView, held.window != nil else {
      return false
    }

    return edge.view === bar && mounted.dropLast().contains(where: { held.isDescendant(of: $0) })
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

private func firstScrollView(in root: UIView) -> UIScrollView? {
  var level: [UIView] = [root]
  for _ in 0..<scrollViewDepth where !level.isEmpty {
    if let found = level.lazy.compactMap({ $0 as? UIScrollView }).first(where: { !($0 is UITextView) }) { return found }
    level = level.flatMap(\.subviews)
  }
  return nil
}
