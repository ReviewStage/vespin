// ProbeGlassModifier.swift -- a bar's glass read from its parameters by hand, the native rows probe's stand-in for `@expo/ui`'s `glassEffect` (STAG-6494), a proof never merged as is.
//
// Note that `@expo/ui` builds each modifier as a `Record`, read field by field
// through Mirror and dynamic casts, again on every body. On a page's first
// open that missed Swift's conformance cache for each type it met: `glassEffect`
// alone took 15–23 ms of a Manager chat's first open on the simulator. This
// one reads the same parameters with plain casts to concrete types, so it
// meets no protocol at run time.

import ExpoModulesCore
import SwiftUI

/// The shapes the probe's glass takes, as `@expo/ui`'s `glassEffect` names them.
private enum ProbeGlassShape: String {
  case capsule, circle, containerRelativeShape, ellipse, rectangle, roundedRectangle
}

internal struct ProbeGlassModifier: ViewModifier {
  static let name = "vespinProbeGlass"

  private var shape: ProbeGlassShape = .capsule
  private var cornerRadius: CGFloat = 0
  private var variant = "regular"
  private var interactive = false

  /// The modifier read from its parameters: `shape`, `cornerRadius`, and `glass`'s `variant` and `interactive`, as `glassEffect` takes them; a capsule of regular glass where they say nothing.
  init(params: [String: Any]) {
    if let raw = params["shape"] as? String, let shape = ProbeGlassShape(rawValue: raw) { self.shape = shape }
    if let radius = params["cornerRadius"] as? Double { cornerRadius = CGFloat(radius) }
    if let glass = params["glass"] as? [String: Any] {
      if let variant = glass["variant"] as? String { self.variant = variant }
      if let interactive = glass["interactive"] as? Bool { self.interactive = interactive }
    }
  }

  @ViewBuilder
  func body(content: Content) -> some View {
    if #available(iOS 26.0, *) {
      let glass = glassOf(variant).interactive(interactive)
      switch shape {
      case .capsule: content.glassEffect(glass, in: Capsule())
      case .circle: content.glassEffect(glass, in: Circle())
      case .containerRelativeShape: content.glassEffect(glass, in: ContainerRelativeShape())
      case .ellipse: content.glassEffect(glass, in: Ellipse())
      case .rectangle: content.glassEffect(glass, in: Rectangle())
      case .roundedRectangle: content.glassEffect(glass, in: RoundedRectangle(cornerRadius: cornerRadius))
      }
    } else {
      content
    }
  }

  @available(iOS 26.0, *)
  private func glassOf(_ variant: String) -> Glass {
    switch variant {
    case "clear": return .clear
    case "identity": return .identity
    default: return .regular
    }
  }
}
