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
