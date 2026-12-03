// ContextMenuView.swift -- a view of React Native views that a long press opens UIKit's own context menu on, built from the same tree a row's menu is (`treeUIMenu`), so a mention's chip held in a message opens its own menu and never the message's too, lifting the tree's preview in its place where it has one, as a pull request's chip lifts its card.
//
// Note that it is UIKit's `UIContextMenuInteraction` on the chip's own view
// rather than SwiftUI's `contextMenu` or `@expo/ui`'s `ContextMenu`, because
// those wrap a SwiftUI view, and a chip stands laid inline in a React
// Native `<Text>` line, which no SwiftUI view can wrap. UIKit gives a hold
// to the innermost interaction under the finger, as a link held in a
// Messages bubble opens its own menu rather than the bubble's, so the
// message's menu (`RowMenuModifier`, the same interaction on the view SwiftUI
// hosts it in) never opens with the chip's; no timing between JavaScript and
// SwiftUI decides it. A press sends the place of the item pressed, as a row's
// menu sends it, and its handler stays in JavaScript (`ContextMenu` in
// `@repo/ui-native`).
//
// A preview is UIKit's own, as Safari lifts a held link's page: the
// configuration's preview provider hands it the row previews' SwiftUI card
// (`treePreviewController`), which UIKit grows out of the chip as the menu
// opens, and a tap on it sends `onPressPreview` once the menu has gone, as a
// tap on a link's preview opens the link. The chip lifts, and settles back,
// inside its own rounded corners (`corner`), so neither the morph nor a chip
// with no preview shows the line's words around it.

import ExpoModulesCore
import UIKit

final class ContextMenuView: ExpoView, UIContextMenuInteractionDelegate {
  let onPressPlace = EventDispatcher()
  let onPressPreview = EventDispatcher()

  /// The menu's tree as JSON, its preview's among it, read only as a long press opens it.
  var menu = ""

  /// The corners the views are rounded at, which they lift inside; 0 for their own bounds.
  var corner: CGFloat = 0

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    addInteraction(UIContextMenuInteraction(delegate: self))
  }

  func contextMenuInteraction(
    _ interaction: UIContextMenuInteraction,
    configurationForMenuAtLocation location: CGPoint
  ) -> UIContextMenuConfiguration? {
    let built = treeUIMenu(menu) { [weak self] place in self?.onPressPlace(["path": place]) }
    guard let built else { return nil }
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
    willPerformPreviewActionForMenuWith configuration: UIContextMenuConfiguration,
    animator: any UIContextMenuInteractionCommitAnimating
  ) {
    // Note that only a preview of the tree's own opens anything, since the chip lifted alone is what the menu acts on, as a held link's text is.
    guard treeHasPreview(menu) else { return }
    animator.preferredCommitStyle = .dismiss
    animator.addCompletion { [weak self] in self?.onPressPreview() }
  }

  /// The views as the menu lifts them and settles them back: inside their rounded corners where `corner` names them, else UIKit's own.
  private func rounded() -> UITargetedPreview? {
    guard corner > 0, window != nil else { return nil }
    let parameters = UIPreviewParameters()
    parameters.visiblePath = UIBezierPath(roundedRect: bounds, cornerRadius: corner)
    return UITargetedPreview(view: self, parameters: parameters)
  }
}
