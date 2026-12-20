import ExpoModulesCore
import UIKit

private let pressedAlpha: CGFloat = 0.35

private let pressDrift: CGFloat = 10

final class ContextMenuView: ExpoView, UIContextMenuInteractionDelegate,
  UIGestureRecognizerDelegate
{
  let onPressPlace = EventDispatcher()
  let onPressPreview = EventDispatcher()
  let onTap = EventDispatcher()

  var menu = ""

  var corner: CGFloat = 0

  var taps = false {
    didSet {
      tap.isEnabled = taps
      press.isEnabled = taps
    }
  }

  private let tap = UITapGestureRecognizer()

  private let press = UILongPressGestureRecognizer()

  private var pressedAt: CGPoint?

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    addInteraction(UIContextMenuInteraction(delegate: self))
    tap.addTarget(self, action: #selector(tapped))
    tap.isEnabled = false
    addGestureRecognizer(tap)
    press.addTarget(self, action: #selector(pressed(_:)))
    press.minimumPressDuration = 0
    press.cancelsTouchesInView = false
    press.delaysTouchesBegan = false
    press.delaysTouchesEnded = false
    press.delegate = self
    press.isEnabled = false
    addGestureRecognizer(press)
    MenuHoldGuard.guarding(self)
  }

  @objc private func tapped() {
    onTap()
  }

  @objc private func pressed(_ press: UILongPressGestureRecognizer) {
    switch press.state {
    case .began:
      pressedAt = press.location(in: self)
      alpha = pressedAlpha
    case .changed:
      guard let start = pressedAt else { return }
      let now = press.location(in: self)
      if hypot(now.x - start.x, now.y - start.y) > pressDrift { lift() }
    default:
      lift()
    }
  }

  private func lift() {
    pressedAt = nil
    alpha = 1
  }

  func gestureRecognizer(
    _ gestureRecognizer: UIGestureRecognizer,
    shouldRecognizeSimultaneouslyWith otherGestureRecognizer: UIGestureRecognizer
  ) -> Bool {
    gestureRecognizer === press
  }

  func contextMenuInteraction(
    _ interaction: UIContextMenuInteraction,
    configurationForMenuAtLocation location: CGPoint
  ) -> UIContextMenuConfiguration? {
    let built = treeUIMenu(menu) { [weak self] place in self?.onPressPlace(["path": place]) }
    guard let built else { return nil }
    InputWatch.menuBuilt()
    let json = menu
    let preview: UIContextMenuContentPreviewProvider? =
      treeHasPreview(json) ? { treePreviewController(json) } : nil
    return UIContextMenuConfiguration(identifier: nil, previewProvider: preview) { _ in built }
  }

  func contextMenuInteraction(
    _ interaction: UIContextMenuInteraction,
    configuration: UIContextMenuConfiguration,
    highlightPreviewForItemWithIdentifier identifier: any NSCopying
  ) -> UITargetedPreview? {
    lift()
    return rounded()
  }

  func contextMenuInteraction(
    _ interaction: UIContextMenuInteraction,
    configuration: UIContextMenuConfiguration,
    dismissalPreviewForItemWithIdentifier identifier: any NSCopying
  ) -> UITargetedPreview? {
    rounded()
  }

  func contextMenuInteraction(
    _ interaction: UIContextMenuInteraction,
    willDisplayMenuFor configuration: UIContextMenuConfiguration,
    animator: (any UIContextMenuInteractionAnimating)?
  ) {
    lift()
    cancelReactPresses(above: self)
  }

  func contextMenuInteraction(
    _ interaction: UIContextMenuInteraction,
    willPerformPreviewActionForMenuWith configuration: UIContextMenuConfiguration,
    animator: any UIContextMenuInteractionCommitAnimating
  ) {
    guard treeHasPreview(menu) else { return }
    animator.preferredCommitStyle = .dismiss
    animator.addCompletion { [weak self] in self?.onPressPreview() }
  }

  private func rounded() -> UITargetedPreview? {
    guard corner > 0, window != nil else { return nil }
    let parameters = UIPreviewParameters()
    parameters.backgroundColor = .clear
    let shown = CGRect(x: 0, y: 0, width: bounds.width, height: min(bounds.height, liftRoom()))
    parameters.visiblePath = UIBezierPath(roundedRect: shown, cornerRadius: corner)
    return UITargetedPreview(view: self, parameters: parameters)
  }
}
