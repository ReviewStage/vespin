import UIKit

let overlapStep: CGFloat = 0.5

@MainActor
public protocol KeyboardDockCarrier: UIView {}

@MainActor
private func carried(_ view: UIView) -> CGFloat {
  sequence(first: view, next: { $0.superview }).reduce(0) { down, each in
    each is any KeyboardDockCarrier ? down + each.transform.ty : down
  }
}

@MainActor
final class KeyboardFollower {
  var onMove: () -> Void = {}

  private(set) var tracking = false

  private var tracker: KeyboardTracker?

  private var trackerMoves: NSKeyValueObservation?

  private weak var typing: UIResponder?

  func readTyping() {
    typing = FirstResponder.current()
  }

  func stand(in window: UIWindow) {
    letGo()
    readTyping()
    let view = KeyboardTracker(frame: .zero)
    view.attach(in: window)
    tracker = view
    window.layoutIfNeeded()
    trackerMoves = view.observe(\.center, options: [.new]) { [weak self] _, _ in
      MainActor.assumeIsolated { self?.trackerMoved() }
    }
  }

  func letGo() {
    trackerMoves?.invalidate()
    trackerMoves = nil
    tracker?.letGo()
    tracker = nil
  }

  func keyboardTop(in view: UIView) -> CGFloat {
    guard let window = view.window, let tracker, tracker.window === window else { return view.bounds.maxY }
    let down = carried(view)
    let guideTop = view.convert(tracker.bounds, from: tracker).maxY + down
    guard let accessory = typing?.inputAccessoryView, accessory.window != nil, !accessory.isHidden else {
      return guideTop
    }

    let placed = accessory.convert(accessory.bounds, to: view).offsetBy(dx: 0, dy: down)
    return placed.maxY >= guideTop - overlapStep ? min(guideTop, placed.minY) : guideTop
  }

  private func trackerMoved() {
    tracking = true
    onMove()
    tracking = false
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
