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

final class DottedGlyphView: ExpoView {
  var glyph = "" {
    didSet { image.image = UIImage(systemName: glyph) ?? UIImage(named: glyph) }
  }

  var ink: UIColor? {
    didSet { image.tintColor = ink }
  }

  var dotInk: UIColor? {
    didSet { dot.backgroundColor = dotInk }
  }

  var dotSize: CGFloat = 0 {
    didSet { setNeedsLayout() }
  }

  var gap: CGFloat = 0 {
    didSet { setNeedsLayout() }
  }

  private let image = UIImageView()
  private let dot = UIView()
  private let hole = CAShapeLayer()

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    image.contentMode = .scaleAspectFit
    hole.fillRule = .evenOdd
    image.layer.mask = hole
    addSubview(image)
    addSubview(dot)
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    image.frame = bounds
    hole.frame = bounds
    hole.path = CornerHole(dot: dotSize, gap: gap, bottom: true).path(in: bounds).cgPath
    dot.frame = CGRect(x: bounds.maxX - dotSize, y: bounds.maxY - dotSize, width: dotSize, height: dotSize)
    dot.layer.cornerRadius = dotSize / 2
  }
}
