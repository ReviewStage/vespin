import ExpoModulesCore
import ExpoUI
import UIKit
import VespinKeyboardDock

private let sheetCornerRadius: CGFloat = 28

private let sheetSpare: CGFloat = 24

private let grabberSize = CGSize(width: 36, height: 5)

private let grabberTop: CGFloat = 6

private let grabberRow: CGFloat = 20

private let previewLeastHeight: CGFloat = 150

private let previewShare: CGFloat = 0.17

private let previewMargin: CGFloat = 16

private let previewTopGap: CGFloat = 4

private let previewGap: CGFloat = 12

private let besideMostWidth: CGFloat = 420

private let besideShare: CGFloat = 0.55

private let springResponse: CGFloat = 0.42

private let springDamping: CGFloat = 0.88

func commentSpring(velocity: CGFloat) -> UIViewPropertyAnimator {
  let turns = 2 * CGFloat.pi / springResponse
  let timing = UISpringTimingParameters(
    mass: 1, stiffness: turns * turns, damping: 2 * springDamping * turns,
    initialVelocity: CGVector(dx: velocity, dy: velocity))
  return UIViewPropertyAnimator(duration: 0, timingParameters: timing)
}

struct CommentRoom {
  let sheet: CGRect
  let picture: CGRect
  let trailing: CGFloat

  init(bounds: CGRect, safe: UIEdgeInsets, keyboardTop: CGFloat) {
    guard bounds.width > bounds.height else {
      let top = safe.top + previewTopGap
      let height = max(previewLeastHeight, bounds.height * previewShare)
      picture = CGRect(x: previewMargin, y: top, width: bounds.width - previewMargin * 2, height: height)
      sheet = CGRect(x: 0, y: picture.maxY + previewGap, width: bounds.width, height: bounds.height - picture.maxY - previewGap)
      trailing = 0
      return
    }
    let width = min(besideMostWidth, (bounds.width - safe.left - safe.right) * besideShare) + safe.right
    let top = max(safe.top, previewGap)
    let left = max(safe.left, previewMargin)
    let bottom = min(bounds.height - max(safe.bottom, previewGap), keyboardTop - previewGap)
    sheet = CGRect(x: bounds.width - width, y: top, width: width, height: bounds.height - top)
    picture = CGRect(x: left, y: top, width: sheet.minX - previewGap - left, height: max(0, bottom - top))
    trailing = safe.right
  }
}

private final class CommentSheetGround: UIView, KeyboardDockCarrier {}

final class CommentSheetController: UIViewController {
  private let grabber = UIView()
  private let slot = UIView()
  private var trailing: CGFloat = 0
  private var placed: CGRect = .null
  private weak var hosted: UIView?

  override func loadView() { view = CommentSheetGround() }

  override func viewDidLoad() {
    super.viewDidLoad()
    view.accessibilityIdentifier = "picture-viewer-comment-sheet"
    view.backgroundColor = .secondarySystemBackground
    view.layer.cornerRadius = sheetCornerRadius
    view.layer.cornerCurve = .continuous
    view.layer.maskedCorners = [.layerMinXMinYCorner, .layerMaxXMinYCorner]
    view.clipsToBounds = true
    grabber.layer.cornerRadius = grabberSize.height / 2
    grabber.backgroundColor = .tertiaryLabel
    view.addSubview(grabber)
    view.addSubview(slot)
  }

  func place(_ room: CommentRoom) {
    guard room.sheet != placed || room.trailing != trailing else { return }
    placed = room.sheet
    let moved = view.transform
    view.transform = .identity
    trailing = room.trailing
    view.frame = CGRect(
      x: room.sheet.minX, y: room.sheet.minY, width: room.sheet.width, height: room.sheet.height + sheetSpare)
    view.setNeedsLayout()
    view.layoutIfNeeded()
    view.transform = moved
  }

  func host(_ content: UIView, ground: UIColor?, grabberColor: UIColor?) {
    loadViewIfNeeded()
    if let ground { view.backgroundColor = ground }
    if let grabberColor { grabber.backgroundColor = grabberColor }
    guard hosted !== content else { return }
    hosted?.removeFromSuperview()
    hosted = content
    content.frame = slot.bounds
    content.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    slot.addSubview(content)
  }

  override func viewDidLayoutSubviews() {
    super.viewDidLayoutSubviews()
    let width = view.bounds.width - trailing
    grabber.frame = CGRect(
      x: (width - grabberSize.width) / 2, y: grabberTop, width: grabberSize.width, height: grabberSize.height)
    slot.frame = CGRect(
      x: 0, y: grabberRow, width: width, height: max(0, view.bounds.height - sheetSpare - grabberRow))
  }

  func scrolled(from touched: UIView?) -> Bool {
    var node = touched
    while let current = node, current !== view {
      if let scroller = current as? UIScrollView,
         scroller.contentOffset.y > 0.5 - scroller.adjustedContentInset.top { return true }
      node = current.superview
    }
    return false
  }
}

private final class SheetContent: UIView {
  var onSize: (CGSize) -> Void = { _ in }
  private var told: CGSize = .zero

  override func layoutSubviews() {
    super.layoutSubviews()
    guard !bounds.isEmpty, bounds.size != told else { return }
    told = bounds.size
    onSize(told)
  }
}

final class MediaCommentsView: ExpoView {
  var viewer = ""
  var counts: [String: Int] = [:]
  var ground: UIColor?
  var grabber: UIColor?
  private let content = SheetContent()

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    content.onSize = { [weak self] size in self?.setViewSize(size) }
    ExpoUITouchHandlerHelper.createAndAttachTouchHandler(for: content)
  }

  override func mountChildComponentView(_ childComponentView: UIView, index: Int) {
    content.insertSubview(childComponentView, at: index)
  }

  override func unmountChildComponentView(_ childComponentView: UIView, index: Int) {
    childComponentView.removeFromSuperview()
  }

  override func hitTest(_ point: CGPoint, with event: UIEvent?) -> UIView? { nil }

  func standInViewer() {
    guard let shown = PictureViewerController.commented, shown.id == viewer else { return }
    shown.counts = counts
    shown.hostComments(content, ground: ground, grabber: grabber)
  }
}
