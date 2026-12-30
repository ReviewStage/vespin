import UIKit

private let buttonSize = CGSize(width: 44, height: 40)

private let edgeGap: CGFloat = 8

/// The actions of one message, over its top trailing corner. It lies over the list's rows and stays
/// on screen for as long as any of its message does.
@MainActor
final class MessageBar: UIView {
  private(set) static weak var standing: MessageBar?

  private(set) weak var host: ContextMenuView?
  private weak var scroll: UIScrollView?
  private let glass = UIVisualEffectView(effect: UIGlassEffect(style: .regular))
  private let row = UIStackView()
  private var watches: [NSKeyValueObservation] = []
  private var outsideTap: UITapGestureRecognizer?

  static func toggle(on host: ContextMenuView) {
    let stood = standing?.host === host
    standing?.leave()
    guard !stood, let scroll = listScroll(above: host), let window = scroll.window,
      let content = listContent(of: scroll, above: host)
    else { return }
    let bar = MessageBar(host: host, scroll: scroll)
    guard bar.fill() else { return }
    standing = bar
    content.addSubview(bar)
    bar.watch(scroll, window)
    bar.follow()
    bar.alpha = 0
    UIView.animate(withDuration: 0.18) { bar.alpha = 1 }
  }

  private init(host: ContextMenuView, scroll: UIScrollView) {
    self.host = host
    self.scroll = scroll
    super.init(frame: .zero)
    accessibilityIdentifier = "message-bar"
    layer.zPosition = 2
    glass.cornerConfiguration = .capsule()
    glass.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    row.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    row.distribution = .fillEqually
    addSubview(glass)
    glass.contentView.addSubview(row)
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) {
    fatalError("init(coder:) is not used")
  }

  /// The host's menu changed while the bar stood.
  func refill() {
    if fill() { follow() } else { leave() }
  }

  private func fill() -> Bool {
    guard let host else { return false }
    let press = { [weak self, weak host] (place: [Int]) in
      self?.leave()
      host?.onPressPlace(["path": place])
    }
    guard let menu = treeUIMenu(host.menu, press: press) else { return false }
    let acts = menu.children.compactMap { $0 as? UIMenu }.flatMap(\.children).compactMap { $0 as? UIAction }

    row.arrangedSubviews.forEach { $0.removeFromSuperview() }
    for label in host.barLabels {
      guard let act = acts.first(where: { $0.title == label }) else { continue }
      let button = self.button(label, act.image)
      button.addAction(act, for: .touchUpInside)
      row.addArrangedSubview(button)
    }
    let more = button("More", UIImage(systemName: "ellipsis"))
    more.accessibilityIdentifier = "message-bar-more"
    more.menu = menu
    more.showsMenuAsPrimaryAction = true
    row.addArrangedSubview(more)

    bounds.size = CGSize(
      width: buttonSize.width * CGFloat(row.arrangedSubviews.count), height: buttonSize.height)
    glass.frame = bounds
    row.frame = bounds
    return true
  }

  private func button(_ label: String, _ image: UIImage?) -> UIButton {
    let button = UIButton(type: .system)
    button.setImage(image?.withRenderingMode(.alwaysTemplate), for: .normal)
    button.setPreferredSymbolConfiguration(UIImage.SymbolConfiguration(pointSize: 16, weight: .medium), forImageIn: .normal)
    button.tintColor = .label
    button.accessibilityLabel = label
    return button
  }

  private func watch(_ scroll: UIScrollView, _ window: UIWindow) {
    watches = [
      scroll.observe(\.contentOffset) { [weak self] _, _ in
        MainActor.assumeIsolated { self?.follow() }
      },
      scroll.observe(\.contentSize) { [weak self] _, _ in
        MainActor.assumeIsolated { self?.follow() }
      },
    ]
    let tap = UITapGestureRecognizer(target: self, action: #selector(tappedWindow(_:)))
    tap.cancelsTouchesInView = false
    tap.delegate = self
    window.addGestureRecognizer(tap)
    outsideTap = tap
  }

  func follow() {
    guard let host, let scroll, let content = superview else { return leave() }
    let message = host.convert(host.bounds, to: scroll)
    let band = visibleBand(of: scroll)
    let rest = message.minY - bounds.height / 2
    let lowest = max(rest, message.maxY - bounds.height)
    let top = min(max(rest, band.lowerBound + edgeGap), lowest)
    let right = min(message.maxX, scroll.bounds.width - edgeGap * 2)
    frame.origin = content.convert(CGPoint(x: max(edgeGap * 2, right - bounds.width), y: top), from: scroll)
  }

  func leave() {
    if MessageBar.standing === self { MessageBar.standing = nil }
    watches = []
    if let outsideTap { outsideTap.view?.removeGestureRecognizer(outsideTap) }
    outsideTap = nil
    isUserInteractionEnabled = false
    UIView.animate(withDuration: 0.15, animations: { self.alpha = 0 }) { _ in self.removeFromSuperview() }
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    guard window == nil, MessageBar.standing === self else { return }
    DispatchQueue.main.async { self.leave() }
  }

  @objc private func tappedWindow(_ tap: UITapGestureRecognizer) {
    guard let host, !bounds.contains(tap.location(in: self)),
      !host.bounds.contains(tap.location(in: host))
    else { return }
    leave()
  }
}

extension MessageBar: UIGestureRecognizerDelegate {
  func gestureRecognizer(
    _ gestureRecognizer: UIGestureRecognizer,
    shouldRecognizeSimultaneouslyWith otherGestureRecognizer: UIGestureRecognizer
  ) -> Bool {
    true
  }
}
