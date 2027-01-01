import UIKit

private let menuHold: TimeInterval = 0.35

private let touchHandlerClass: AnyClass? = NSClassFromString("RCTSurfaceTouchHandler")

@MainActor
func cancelReactPresses(above view: UIView?) {
  guard let handlerClass = touchHandlerClass else { return }
  var ancestor = view
  while let current = ancestor {
    for handler in current.gestureRecognizers ?? [] where handler.isKind(of: handlerClass) {
      guard handler.state == .began || handler.state == .changed else { continue }
      handler.isEnabled = false
      handler.isEnabled = true
    }
    ancestor = current.superview
  }
}

@MainActor
func sharesLayer(_ touch: UITouch, with view: UIView) -> Bool {
  guard let window = view.window, let touched = touch.view,
    let layer = window.subviews.first(where: { view.isDescendant(of: $0) })
  else { return true }
  return touched === window || touched.isDescendant(of: layer)
}

@MainActor
final class MenuHoldGuard: NSObject, UIGestureRecognizerDelegate {
  private static var key: UInt8 = 0

  private weak var hold: UILongPressGestureRecognizer?

  static func guarding(_ view: UIView) {
    if objc_getAssociatedObject(view, &key) != nil { return }
    let guarded = MenuHoldGuard()
    let hold = UILongPressGestureRecognizer(target: guarded, action: #selector(held(_:)))
    hold.minimumPressDuration = menuHold
    hold.cancelsTouchesInView = false
    hold.delaysTouchesBegan = false
    hold.delaysTouchesEnded = false
    hold.requiresExclusiveTouchType = false
    hold.delegate = guarded
    guarded.hold = hold
    view.addGestureRecognizer(hold)
    objc_setAssociatedObject(view, &key, guarded, .OBJC_ASSOCIATION_RETAIN_NONATOMIC)
  }

  static func release(_ view: UIView) {
    guard let guarded = objc_getAssociatedObject(view, &key) as? MenuHoldGuard else { return }
    if let hold = guarded.hold { view.removeGestureRecognizer(hold) }
    objc_setAssociatedObject(view, &key, nil, .OBJC_ASSOCIATION_RETAIN_NONATOMIC)
  }

  @objc private func held(_ hold: UILongPressGestureRecognizer) {
    guard hold.state == .began else { return }
    cancelReactPresses(above: hold.view)
  }

  func gestureRecognizer(
    _ gestureRecognizer: UIGestureRecognizer,
    shouldRecognizeSimultaneouslyWith otherGestureRecognizer: UIGestureRecognizer
  ) -> Bool {
    true
  }
}
