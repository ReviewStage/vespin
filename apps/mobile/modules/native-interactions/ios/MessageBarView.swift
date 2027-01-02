import ExpoModulesCore
import UIKit

private let buttonSize = CGSize(width: 44, height: 40)

private let edgeGap: CGFloat = 8

private let sideGap: CGFloat = 16

final class MessageBarView: ExpoView {
  let onPressQuick = EventDispatcher()
  let onPressMore = EventDispatcher()

  var quick = "" {
    didSet { if quick != oldValue { bar?.fill() } }
  }

  var more = "" {
    didSet { if more != oldValue { bar?.fill() } }
  }

  var row = "" {
    didSet { if row != oldValue { bar?.leave() } }
  }

  fileprivate weak var bar: MessageBar?

  private var endsSelection = false

  static func dismissBar() {
    MessageBar.standing?.leave()
  }

  override func touchesBegan(_ touches: Set<UITouch>, with event: UIEvent?) {
    endsSelection = MessageSelectionView.standing != nil
    super.touchesBegan(touches, with: event)
  }

  func toggle() {
    if endsSelection { return }
    if let bar { bar.leave() } else { MessageBar.stand(over: self) }
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    bar?.follow()
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    if window == nil { bar?.leave() }
  }
}

@MainActor
private final class MessageBar: UIView, UIGestureRecognizerDelegate {
  fileprivate static weak var standing: MessageBar?

  private weak var message: MessageBarView?
  private weak var scroll: UIScrollView?
  private let glass = UIVisualEffectView()
  private let buttons = UIStackView()
  private let more = MessageBar.button("More", UIImage(systemName: "ellipsis"))
  private let outsideTap = UITapGestureRecognizer()
  private var watches: [NSKeyValueObservation] = []

  static func stand(over message: MessageBarView) {
    standing?.leave()
    var content: UIView = message
    while let above = content.superview, !(above is UIScrollView) { content = above }
    guard let scroll = content.superview as? UIScrollView, let window = scroll.window else { return }

    let bar = MessageBar(over: message, in: scroll)
    message.bar = bar
    standing = bar
    content.addSubview(bar)
    window.addGestureRecognizer(bar.outsideTap)
    bar.fill()
    guard message.bar === bar else { return }
    bar.show()
    UIAccessibility.post(notification: .layoutChanged, argument: bar.buttons.arrangedSubviews.first)
  }

  private init(over message: MessageBarView, in scroll: UIScrollView) {
    self.message = message
    self.scroll = scroll
    super.init(frame: .zero)
    accessibilityIdentifier = "message-bar"
    layer.zPosition = 1
    glass.cornerConfiguration = .capsule()
    glass.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    buttons.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    buttons.distribution = .fillEqually
    more.accessibilityIdentifier = "message-bar-more"
    more.showsMenuAsPrimaryAction = true
    addSubview(glass)
    glass.contentView.addSubview(buttons)
    outsideTap.addTarget(self, action: #selector(tappedWindow(_:)))
    outsideTap.cancelsTouchesInView = false
    outsideTap.delegate = self
    watches = [
      scroll.observe(\.contentOffset) { [weak self] _, _ in
        MainActor.assumeIsolated { self?.follow() }
      },
      scroll.observe(\.contentSize) { [weak self] _, _ in
        MainActor.assumeIsolated { self?.follow() }
      },
    ]
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) {
    fatalError("init(coder:) is not used")
  }

  func fill() {
    guard let message else { return leave() }
    let quick = treeUIMenu(message.quick) { [weak self, weak message] place in
      self?.leave()
      message?.onPressQuick(["path": place])
    }
    let acts = (quick?.children ?? []).compactMap { $0 as? UIMenu }.flatMap(\.children).compactMap { $0 as? UIAction }
    more.menu = treeUIMenu(message.more) { [weak self, weak message] place in
      self?.leave()
      message?.onPressMore(["path": place])
    }

    for button in buttons.arrangedSubviews where button !== more { button.removeFromSuperview() }
    for (index, act) in acts.enumerated() {
      let button = MessageBar.button(act.title, act.image)
      button.addAction(act, for: .touchUpInside)
      buttons.insertArrangedSubview(button, at: index)
    }
    if more.menu == nil { more.removeFromSuperview() } else { buttons.addArrangedSubview(more) }

    let count = buttons.arrangedSubviews.count
    guard count > 0 else { return leave() }
    bounds.size = CGSize(width: buttonSize.width * CGFloat(count), height: buttonSize.height)
    glass.frame = bounds
    buttons.frame = bounds
    follow()
  }

  // UIKit draws no glass under an ancestor whose alpha is below 1, so the glass
  // animates by its effect and only the buttons fade.
  private func show() {
    buttons.alpha = 0
    layoutIfNeeded()
    UIView.animate(withDuration: 0.18) {
      self.glass.effect = UIGlassEffect(style: .regular)
      self.buttons.alpha = 1
    }
  }

  func follow() {
    guard let message, let scroll, let content = superview else { return leave() }
    let place = message.convert(message.bounds, to: scroll)
    let top = scroll.bounds.minY + max(scroll.safeAreaInsets.top, scroll.adjustedContentInset.top)
    let bottom = scroll.bounds.maxY - max(scroll.safeAreaInsets.bottom, scroll.adjustedContentInset.bottom)
    guard place.maxY > top, place.minY < bottom else { return leave() }

    let right = min(place.maxX, scroll.bounds.maxX - scroll.safeAreaInsets.right - sideGap)
    let left = max(scroll.bounds.minX + scroll.safeAreaInsets.left + sideGap, right - bounds.width)
    let y = max(min(place.minY - bounds.height / 2, bottom - bounds.height - edgeGap), top + edgeGap)
    frame.origin = content.convert(CGPoint(x: left, y: y), from: scroll)
  }

  func leave() {
    guard !watches.isEmpty else { return }
    message?.bar = nil
    watches = []
    outsideTap.view?.removeGestureRecognizer(outsideTap)
    isUserInteractionEnabled = false
    UIView.animate(
      withDuration: 0.15,
      animations: {
        self.glass.effect = nil
        self.buttons.alpha = 0
      }
    ) { _ in self.removeFromSuperview() }
  }

  private static func button(_ label: String, _ image: UIImage?) -> UIButton {
    let button = UIButton(type: .system)
    button.setImage(image?.withRenderingMode(.alwaysTemplate), for: .normal)
    button.setPreferredSymbolConfiguration(UIImage.SymbolConfiguration(pointSize: 16, weight: .medium), forImageIn: .normal)
    button.tintColor = .label
    button.accessibilityLabel = label
    return button
  }

  @objc private func tappedWindow(_ tap: UITapGestureRecognizer) {
    guard let message, !bounds.contains(tap.location(in: self)),
      !message.bounds.contains(tap.location(in: message))
    else { return }
    leave()
  }

  func gestureRecognizer(_ gestureRecognizer: UIGestureRecognizer, shouldReceive touch: UITouch) -> Bool {
    sharesLayer(touch, with: self)
  }

  func gestureRecognizer(
    _ gestureRecognizer: UIGestureRecognizer,
    shouldRecognizeSimultaneouslyWith otherGestureRecognizer: UIGestureRecognizer
  ) -> Bool {
    true
  }
}
