import ExpoModulesCore
import UIKit

final class ContextMenuView: ExpoView, UIContextMenuInteractionDelegate, UIGestureRecognizerDelegate {
  let onPressPlace = EventDispatcher()
  let onPressPreview = EventDispatcher()
  let onTap = EventDispatcher()

  var menu = "" {
    didSet {
      if menu != oldValue, MessageBar.standing?.host === self { MessageBar.standing?.refill() }
    }
  }

  /// The words a chip stands for where the text around it is copied.
  var says = ""

  /// The list row this message is drawn in, which outlives this view.
  var row = "" {
    didSet {
      guard row != oldValue else { return }
      if MessageBar.standing?.host === self { MessageBar.standing?.leave() }
      MessageSelectionView.standing?.changed()
    }
  }

  var selectsWords = false {
    didSet {
      hold.isEnabled = selectsWords
      if selectsWords { ContextMenuView.selecting.add(self) } else { ContextMenuView.selecting.remove(self) }
    }
  }

  var showsBar = false {
    didSet { barTap.isEnabled = showsBar }
  }

  var barLabels: [String] = []

  private static let selecting = NSHashTable<ContextMenuView>.weakObjects()

  static func hosts(in scroll: UIScrollView) -> [ContextMenuView] {
    selecting.allObjects
      .filter { $0.window != nil && $0.bounds.height > 0 && $0.isDescendant(of: scroll) }
      .map { ($0, $0.convert(CGPoint.zero, to: scroll)) }
      .sorted { ($0.1.y, $0.1.x) < ($1.1.y, $1.1.x) }
      .map(\.0)
  }

  private let hold = UILongPressGestureRecognizer()
  private let barTap = UITapGestureRecognizer()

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
    hold.minimumPressDuration = 0.4
    hold.addTarget(self, action: #selector(heldWord(_:)))
    hold.isEnabled = false
    hold.delegate = self
    addGestureRecognizer(hold)
    barTap.addTarget(self, action: #selector(tappedMessage))
    barTap.isEnabled = false
    barTap.delegate = self
    addGestureRecognizer(barTap)
  }

  @objc private func tapped() {
    onTap()
  }

  @objc private func tappedMessage() {
    MessageBar.toggle(on: self)
  }

  @objc private func heldWord(_ hold: UILongPressGestureRecognizer) {
    switch hold.state {
    case .began:
      cancelReactPresses(above: self)
      _ = MessageSelectionView.begin(at: hold.location(in: self), in: self)
    case .changed:
      MessageSelectionView.standing?.slide(to: hold.location(in: nil))
    case .ended, .cancelled:
      MessageSelectionView.standing?.settle()
    default:
      break
    }
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    if selectsWords { MessageSelectionView.standing?.changed() }
    if MessageBar.standing?.host === self { MessageBar.standing?.follow() }
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    if selectsWords { MessageSelectionView.standing?.changed() }
    if window == nil, MessageBar.standing?.host === self { MessageBar.standing?.leave() }
  }

  override func gestureRecognizerShouldBegin(_ gestureRecognizer: UIGestureRecognizer) -> Bool {
    let point = gestureRecognizer.location(in: self)
    if gestureRecognizer === hold {
      return MessageSelectionView.standing?.dragging != true && MessageSelectionView.word(at: point, in: self)
    }
    if gestureRecognizer === barTap {
      return MessageSelectionView.standing == nil && isBare(at: point)
    }
    return super.gestureRecognizerShouldBegin(gestureRecognizer)
  }

  /// Whether nothing under a tap has a press of its own: a link, a chip, a picture, or a button.
  private func isBare(at point: CGPoint) -> Bool {
    var under = hitTest(point, with: nil)
    while let view = under, view !== self {
      if view is UIControl { return false }
      if let held = view as? ContextMenuView {
        if !held.selectsWords { return false }
        if MessageSelectionView.link(at: held.convert(point, from: self), in: held) { return false }
      }
      if !view.accessibilityTraits.isDisjoint(with: [.button, .link]) { return false }
      under = view.superview
    }
    return !MessageSelectionView.link(at: point, in: self)
  }

  func gestureRecognizer(
    _ gestureRecognizer: UIGestureRecognizer,
    shouldRecognizeSimultaneouslyWith otherGestureRecognizer: UIGestureRecognizer
  ) -> Bool {
    if gestureRecognizer === hold {
      if otherGestureRecognizer is UIPanGestureRecognizer { return false }
      return otherGestureRecognizer.view === self || otherGestureRecognizer.view?.isDescendant(of: self) != true
    }
    return gestureRecognizer === barTap
  }

  func contextMenuInteraction(
    _ interaction: UIContextMenuInteraction,
    configurationForMenuAtLocation location: CGPoint
  ) -> UIContextMenuConfiguration? {
    if selectsWords || showsBar { return nil }
    let built = treeUIMenu(menu) { [weak self] place in self?.onPressPlace(["path": place]) }
    guard built != nil || treeHasPreview(menu) else { return nil }
    InputWatch.menuBuilt()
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
