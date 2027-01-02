import ExpoModulesCore
import UIKit

final class ContextMenuView: ExpoView, UIContextMenuInteractionDelegate {
  let onPressPlace = EventDispatcher()
  let onPressPreview = EventDispatcher()
  let onTap = EventDispatcher()

  var menu = ""

  var corner: CGFloat = 0

  var liftGround: UIColor = .clear

  var taps = false {
    didSet { tap.isEnabled = taps }
  }

  private let tap = UITapGestureRecognizer()

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    addInteraction(UIContextMenuInteraction(delegate: self))
    tap.addTarget(self, action: #selector(tapped))
    tap.isEnabled = false
    addGestureRecognizer(tap)
    MenuHoldGuard.guarding(self)
  }

  @objc private func tapped() {
    onTap()
  }

  func contextMenuInteraction(
    _ interaction: UIContextMenuInteraction,
    configurationForMenuAtLocation location: CGPoint
  ) -> UIContextMenuConfiguration? {
    if MessageWordsView.holdsWord(at: location, in: self) { return nil }
    let built = treeUIMenu(menu) { [weak self] place in self?.onPressPlace(["path": place]) }
    guard built != nil || treeHasPreview(menu) else { return nil }
    InputWatch.menuBuilt()
    let json = menu
    let tall = treeHasPreview(json) || corner == 0 ? nil : tallPreviewController(self, menu: json)
    tall?.view.backgroundColor = liftGround
    let preview: UIContextMenuContentPreviewProvider? =
      treeHasPreview(json) ? { treePreviewController(json) } : tall.map { held in { held } }
    return UIContextMenuConfiguration(identifier: nil, previewProvider: preview) { _ in built }
  }

  func contextMenuInteraction(
    _ interaction: UIContextMenuInteraction,
    configuration: UIContextMenuConfiguration,
    highlightPreviewForItemWithIdentifier identifier: any NSCopying
  ) -> UITargetedPreview? {
    rounded()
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
    parameters.backgroundColor = liftGround
    parameters.visiblePath = UIBezierPath(roundedRect: bounds, cornerRadius: corner)
    return UITargetedPreview(view: self, parameters: parameters)
  }
}
