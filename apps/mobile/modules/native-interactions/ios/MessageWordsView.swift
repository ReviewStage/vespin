import ExpoModulesCore
import UIKit

final class MessageWordsView: ExpoView, UIGestureRecognizerDelegate {
  let onCopyMarkdown = EventDispatcher()

  private static let all = NSHashTable<MessageWordsView>.weakObjects()

  static func standing(in scroll: UIScrollView) -> [MessageWordsView] {
    all.allObjects
      .filter { $0.window != nil && $0.bounds.height > 0 && $0.isDescendant(of: scroll) }
      .map { ($0, $0.convert(CGPoint.zero, to: scroll)) }
      .sorted { ($0.1.y, $0.1.x) < ($1.1.y, $1.1.x) }
      .map(\.0)
  }

  static func holdsWord(at point: CGPoint, in view: UIView) -> Bool {
    all.allObjects.contains {
      $0.isDescendant(of: view) && MessageSelectionView.word(at: $0.convert(point, from: view), in: $0)
    }
  }

  var row = "" {
    didSet { if row != oldValue { MessageSelectionView.standing?.changed() } }
  }

  var markdown = "" {
    didSet { if markdown != oldValue { MessageSelectionView.standing?.changed() } }
  }

  private let hold = UILongPressGestureRecognizer()

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    hold.minimumPressDuration = 0.4
    hold.addTarget(self, action: #selector(heldWord(_:)))
    hold.delegate = self
    addGestureRecognizer(hold)
    MessageWordsView.all.add(self)
  }

  @objc private func heldWord(_ hold: UILongPressGestureRecognizer) {
    switch hold.state {
    case .began:
      cancelReactPresses(above: self)
      MessageSelectionView.begin(at: hold.location(in: self), in: self)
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
    MessageSelectionView.standing?.changed()
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    MessageSelectionView.standing?.changed()
  }

  override func gestureRecognizerShouldBegin(_ gestureRecognizer: UIGestureRecognizer) -> Bool {
    guard gestureRecognizer === hold else { return super.gestureRecognizerShouldBegin(gestureRecognizer) }
    return MessageSelectionView.standing?.dragging != true
      && MessageSelectionView.word(at: gestureRecognizer.location(in: self), in: self)
  }

  func gestureRecognizer(
    _ gestureRecognizer: UIGestureRecognizer,
    shouldRecognizeSimultaneouslyWith otherGestureRecognizer: UIGestureRecognizer
  ) -> Bool {
    if otherGestureRecognizer is UIPanGestureRecognizer { return false }
    return otherGestureRecognizer.view?.isDescendant(of: self) != true
  }
}
