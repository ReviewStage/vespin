import AVKit
import ExpoModulesCore
import ExpoUI
import SwiftUI
import UIKit

internal struct ReplayPrivateModifier: ViewModifier, Record {
  static let name = "vespinReplayPrivate"
  static let noCapture = "ph-no-capture"

  func body(content: Content) -> some View {
    content.background(ReplayPrivateMark())
  }
}

internal struct ReplayShownGlyphModifier: ViewModifier, Record {
  static let name = "vespinReplayShownGlyph"

  @Field var systemName: String? = nil
  @Field var assetName: String? = nil
  @Field var color: UIColor? = nil

  func body(content: Content) -> some View {
    content.hidden().overlay(ReplayShownGlyph(image: image, color: color ?? .label))
  }

  private var image: UIImage? {
    if let systemName { return UIImage(systemName: systemName) }
    if let assetName { return UIImage(named: assetName) }
    return nil
  }
}

private struct ReplayShownGlyph: UIViewRepresentable {
  let image: UIImage?
  let color: UIColor

  func makeUIView(context: Context) -> UIImageView {
    let view = UIImageView()
    view.contentMode = .scaleAspectFit
    view.accessibilityIdentifier = ReplayChrome.noMask
    view.isAccessibilityElement = false
    view.isUserInteractionEnabled = false
    return view
  }

  func updateUIView(_ view: UIImageView, context: Context) {
    view.image = image
    view.tintColor = color
  }

  func sizeThatFits(_ proposal: ProposedViewSize, uiView: UIImageView, context: Context) -> CGSize? {
    proposal.replacingUnspecifiedDimensions()
  }
}

private struct ReplayPrivateMark: UIViewRepresentable {
  func makeUIView(context: Context) -> UIView {
    let view = UIView()
    view.accessibilityIdentifier = ReplayPrivateModifier.noCapture
    view.isAccessibilityElement = false
    view.isUserInteractionEnabled = false
    return view
  }

  func updateUIView(_ view: UIView, context: Context) {}
}

internal enum ReplayPrivateFields {
  nonisolated(unsafe) private static var started = false

  static func start() {
    guard !started else { return }
    started = true
    NotificationCenter.default.addObserver(
      forName: UITextField.textDidBeginEditingNotification, object: nil, queue: .main
    ) { notice in
      guard let field = notice.object as? UITextField, field.accessibilityIdentifier?.isEmpty ?? true else { return }
      field.accessibilityIdentifier = ReplayPrivateModifier.noCapture
    }
  }
}

internal enum ReplayChrome {
  static let noMask = "ph-no-mask"
  static let menuClass = "ContextMenu"
  static let playerControllerPrefix = "AV"
  nonisolated(unsafe) private static var started = false

  static func start() {
    guard !started else { return }
    started = true
    exchange(UILabel.self, #selector(UIView.didMoveToWindow), #selector(UILabel.vespinReplayChromeDidMoveToWindow))
    exchange(
      UIViewController.self,
      #selector(UIViewController.viewDidLoad),
      #selector(UIViewController.vespinReplayPrivateViewDidLoad)
    )
  }

  private static func exchange(_ type: AnyClass, _ originalSelector: Selector, _ markedSelector: Selector) {
    guard
      let original = class_getInstanceMethod(type, originalSelector),
      let marked = class_getInstanceMethod(type, markedSelector)
    else { return }
    if class_addMethod(type, originalSelector, method_getImplementation(marked), method_getTypeEncoding(marked)) {
      class_replaceMethod(type, markedSelector, method_getImplementation(original), method_getTypeEncoding(original))
    } else {
      method_exchangeImplementations(original, marked)
    }
  }

  @MainActor static func mark(_ label: UILabel) {
    if let menu = outermostMenu(above: label) {
      if menu.accessibilityIdentifier != ReplayPrivateModifier.noCapture {
        menu.accessibilityIdentifier = ReplayPrivateModifier.noCapture
      }
      return
    }
    var chain: [UIView] = [label]
    var ancestor = label.superview
    while let view = ancestor {
      if view is UISearchBar || view is UITextField || view is UITextView { return }
      if view is UINavigationBar || view is UIToolbar { return }
      if view is UITabBar { break }
      chain.append(view)
      ancestor = view.superview
    }
    guard ancestor != nil else { return }
    let control = chain.firstIndex { $0 is UIControl }
    let leaves = control.map { chain[...$0] } ?? chain[...0]
    for view in leaves where view.accessibilityIdentifier?.isEmpty ?? true {
      view.accessibilityIdentifier = noMask
    }
  }

  @MainActor private static func outermostMenu(above label: UILabel) -> UIView? {
    var found: UIView?
    var ancestor = label.superview
    while let view = ancestor {
      if NSStringFromClass(type(of: view)).contains(menuClass) { found = view }
      ancestor = view.superview
    }
    return found
  }
}

extension UILabel {
  @objc func vespinReplayChromeDidMoveToWindow() {
    vespinReplayChromeDidMoveToWindow()
    if window != nil {
      ReplayChrome.mark(self)
    }
  }
}

extension UIViewController {
  @objc func vespinReplayPrivateViewDidLoad() {
    vespinReplayPrivateViewDidLoad()
    if self is AVPlayerViewController || NSStringFromClass(type(of: self)).hasPrefix(ReplayChrome.playerControllerPrefix) {
      view.accessibilityIdentifier = ReplayPrivateModifier.noCapture
    }
  }
}
