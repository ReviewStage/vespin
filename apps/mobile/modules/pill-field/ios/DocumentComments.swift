import ExpoModulesCore
import UIKit

struct CommentMarkRecord: Record {
  @Field var block: Int = 0
  @Field var count: Int = 0
  @Field var heard: String = ""
}

struct CommentMark: Equatable {
  let count: Int
  let heard: String
}

enum CommentSpace {
  static let width: CGFloat = 44
  static let gap: CGFloat = 4
  static let glyphGap: CGFloat = 3

  static var tail: CGFloat { width + gap }
}

struct BlockRoom {
  let middle: CGFloat
  let top: CGFloat
  let bottom: CGFloat

  func control(at x: CGFloat) -> CGRect {
    let upper = max(top, middle - CommentSpace.width / 2)
    let lower = min(bottom, middle + CommentSpace.width / 2)
    return CGRect(x: x, y: upper, width: CommentSpace.width, height: max(lower - upper, 1))
  }
}

final class CommentMarks {
  private(set) var marks: [Int: CommentMark] = [:]
  private var buttons: [Int: UIButton] = [:]
  private var ink: UIColor?
  private var glyphed = false

  var shown: [UIView] {
    buttons.values.filter { !$0.isHidden }
  }

  func take(_ records: [CommentMarkRecord]) -> Set<Int> {
    let before = Set(marks.keys)
    var next: [Int: CommentMark] = [:]
    for record in records where record.count > 0 {
      next[record.block] = CommentMark(count: record.count, heard: record.heard)
    }
    let changed = Set(next.keys).symmetricDifference(before)
    for (block, button) in buttons where next[block] != marks[block] {
      button.removeFromSuperview()
      buttons[block] = nil
    }
    marks = next
    return changed
  }

  func lay(
    in textView: UITextView,
    look: Look,
    glyph: UIImage?,
    place: (Int) -> CGRect?,
    open: @escaping (Int) -> Void
  ) {
    if ink != look.placeholder || glyphed != (glyph != nil) {
      ink = look.placeholder
      glyphed = glyph != nil
      for button in buttons.values { tint(button, look: look, glyph: glyph) }
    }

    for (block, mark) in marks {
      guard let frame = place(block) else {
        buttons[block]?.isHidden = true
        continue
      }
      let button = buttons[block] ?? makeButton(block, mark, look: look, glyph: glyph, open: open)
      if button.superview !== textView { textView.addSubview(button) }
      buttons[block] = button
      button.isHidden = false
      button.frame = frame
    }
  }

  private func makeButton(_ block: Int, _ mark: CommentMark, look: Look, glyph: UIImage?, open: @escaping (Int) -> Void) -> UIButton {
    var configuration = UIButton.Configuration.plain()
    configuration.imagePadding = CommentSpace.glyphGap
    configuration.contentInsets = .zero
    configuration.title = String(mark.count)
    configuration.titleTextAttributesTransformer = UIConfigurationTextAttributesTransformer { attributes in
      var shown = attributes
      let face = UIFont.preferredFont(forTextStyle: .footnote)
      shown.font = UIFont.monospacedDigitSystemFont(ofSize: face.pointSize, weight: .regular)
      return shown
    }
    let button = UIButton(configuration: configuration, primaryAction: UIAction { _ in open(block) })
    button.contentHorizontalAlignment = .trailing
    button.accessibilityLabel = mark.heard
    tint(button, look: look, glyph: glyph)
    return button
  }

  private func tint(_ button: UIButton, look: Look, glyph: UIImage?) {
    button.configuration?.image = glyph?.withTintColor(look.placeholder, renderingMode: .alwaysOriginal)
    button.configuration?.baseForegroundColor = look.placeholder
  }
}
