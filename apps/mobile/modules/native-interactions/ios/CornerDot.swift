import ExpoModulesCore
import ExpoUI
import SwiftUI

internal struct CornerDotModifier: ViewModifier, Record {
  static let name = "vespinCornerDot"

  @Field var color: Color = .clear
  @Field var size: Double = 0
  @Field var gap: Double = 0
  @Field var bottom: Bool = false

  func body(content: Content) -> some View {
    content.modifier(CornerDot(color: color, size: size, gap: gap, bottom: bottom))
  }
}

internal struct CornerDot: ViewModifier {
  let color: Color
  let size: CGFloat
  let gap: CGFloat
  let bottom: Bool

  func body(content: Content) -> some View {
    content
      .mask { CornerHole(dot: size, gap: gap, bottom: bottom).fill(style: FillStyle(eoFill: true)) }
      .overlay(alignment: bottom ? .bottomTrailing : .topTrailing) {
        Circle().fill(color).frame(width: size, height: size)
      }
  }
}

private struct CornerHole: Shape {
  let dot: CGFloat
  let gap: CGFloat
  let bottom: Bool

  func path(in rect: CGRect) -> Path {
    var path = Path(rect)
    let corner = CGRect(x: rect.maxX - dot, y: bottom ? rect.maxY - dot : rect.minY, width: dot, height: dot)
    path.addEllipse(in: corner.insetBy(dx: -gap, dy: -gap))
    return path
  }
}
