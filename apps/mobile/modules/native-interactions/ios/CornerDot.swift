import ExpoModulesCore
import ExpoUI
import SwiftUI

internal struct CornerDotModifier: ViewModifier, Record {
  static let name = "vespinCornerDot"

  @Field var color: Color = .clear
  @Field var size: Double = 0
  @Field var gap: Double = 0

  func body(content: Content) -> some View {
    content
      .mask { CornerHole(dot: size, gap: gap).fill(style: FillStyle(eoFill: true)) }
      .overlay(alignment: .topTrailing) {
        Circle().fill(color).frame(width: size, height: size)
      }
  }
}

private struct CornerHole: Shape {
  let dot: CGFloat
  let gap: CGFloat

  func path(in rect: CGRect) -> Path {
    var path = Path(rect)
    let corner = CGRect(x: rect.maxX - dot, y: rect.minY, width: dot, height: dot)
    path.addEllipse(in: corner.insetBy(dx: -gap, dy: -gap))
    return path
  }
}
