import ExpoModulesCore
import UIKit

final class ContextMenuView: ExpoView, UIContextMenuInteractionDelegate, UIGestureRecognizerDelegate {
  let onPressPlace = EventDispatcher()
  let onPressPreview = EventDispatcher()
  let onTap = EventDispatcher()

  var menu = "" {
    didSet { if menu != oldValue { checkSelection() } }
  }

  var selectsWords = false {
    didSet { if selectsWords != oldValue { listenForSelecting() } }
  }

  var selectAsk = 0 {
    didSet {
      guard selectAsk > oldValue else { return }
      owesSelecting = true
      startOwedSelecting()
    }
  }

  private var selecting: MessageSelectionView?
  private var selectingPress: UIGestureRecognizer?
  private var heldAt = CGPoint.zero
  private var menuOpen = false
  private var owesSelecting = false

  var corner: CGFloat = 0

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

  // Prototype: selecting words in place.

  private func listenForSelecting() {
    if let selectingPress { removeGestureRecognizer(selectingPress) }
    selectingPress = nil
    guard selectsWords, let gesture = InlineSelectionGesture.chosen else { return }
    let press: UIGestureRecognizer
    switch gesture {
    case .double:
      let double = UITapGestureRecognizer(target: self, action: #selector(doubleTapped(_:)))
      double.numberOfTapsRequired = 2
      press = double
    case .hold:
      let hold = UILongPressGestureRecognizer(target: self, action: #selector(heldWord(_:)))
      hold.minimumPressDuration = 0.4
      press = hold
    }
    press.delegate = self
    addGestureRecognizer(press)
    selectingPress = press
  }

  private func select(at point: CGPoint) -> Bool {
    selecting?.end()
    let view = MessageSelectionView(over: self)
    guard view.begin(nearest: point) else { return false }
    view.onEnd = { [weak self, weak view] in
      if self?.selecting === view { self?.selecting = nil }
    }
    selecting = view
    return true
  }

  @objc private func doubleTapped(_ tap: UITapGestureRecognizer) {
    guard select(at: tap.location(in: self)) else { return }
    cancelReactPresses(above: self)
    selecting?.raiseMenu()
  }

  @objc private func heldWord(_ hold: UILongPressGestureRecognizer) {
    switch hold.state {
    case .began:
      cancelReactPresses(above: self)
      _ = select(at: hold.location(in: self))
    case .changed:
      selecting?.slide(to: hold.location(in: self))
    case .ended, .cancelled:
      selecting?.raiseMenu()
    default:
      break
    }
  }

  private func startOwedSelecting() {
    guard owesSelecting, !menuOpen, window != nil else { return }
    owesSelecting = false
    if select(at: heldAt) { selecting?.raiseMenu() }
  }

  private func checkSelection() {
    if let selecting, !selecting.stillDrawn { selecting.end() }
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    checkSelection()
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    if window == nil { selecting?.end() }
  }

  override func gestureRecognizerShouldBegin(_ gestureRecognizer: UIGestureRecognizer) -> Bool {
    guard gestureRecognizer === selectingPress else {
      return super.gestureRecognizerShouldBegin(gestureRecognizer)
    }
    return selecting?.dragging != true
      && MessageSelectionView.word(at: gestureRecognizer.location(in: self), in: self)
  }

  func gestureRecognizer(
    _ gestureRecognizer: UIGestureRecognizer,
    shouldRecognizeSimultaneouslyWith otherGestureRecognizer: UIGestureRecognizer
  ) -> Bool {
    guard gestureRecognizer is UILongPressGestureRecognizer else { return true }
    if otherGestureRecognizer is UIPanGestureRecognizer { return false }
    return otherGestureRecognizer.view === self || otherGestureRecognizer.view?.isDescendant(of: self) != true
  }

  func contextMenuInteraction(
    _ interaction: UIContextMenuInteraction,
    willEndFor configuration: UIContextMenuConfiguration,
    animator: (any UIContextMenuInteractionAnimating)?
  ) {
    let ended = { [weak self] in
      self?.menuOpen = false
      self?.startOwedSelecting()
    }
    if let animator { animator.addCompletion { ended() } } else { ended() }
  }

  func contextMenuInteraction(
    _ interaction: UIContextMenuInteraction,
    configurationForMenuAtLocation location: CGPoint
  ) -> UIContextMenuConfiguration? {
    if selecting?.dragging == true { return nil }
    if selectsWords, InlineSelectionGesture.chosen == .hold,
      MessageSelectionView.word(at: location, in: self)
    {
      return nil
    }
    let built = treeUIMenu(menu) { [weak self] place in self?.onPressPlace(["path": place]) }
    guard built != nil || treeHasPreview(menu) else { return nil }
    InputWatch.menuBuilt()
    heldAt = location
    let json = menu
    let tall = treeHasPreview(json) || corner == 0 ? nil : tallPreviewController(self, menu: json)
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
    menuOpen = true
    selecting?.end()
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
    parameters.visiblePath = UIBezierPath(roundedRect: bounds, cornerRadius: corner)
    return UITargetedPreview(view: self, parameters: parameters)
  }
}
