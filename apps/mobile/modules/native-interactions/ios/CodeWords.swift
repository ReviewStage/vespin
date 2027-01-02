import ExpoModulesCore
import ExpoUI
import SwiftUI

internal struct CodePieceRecord: Record {
  @Field var text: String = ""
  @Field var ink: Color?
}

internal struct CodeWordsModifier: ViewModifier, Record {
  static let name = "vespinCodeWords"

  @Field var pieces: [CodePieceRecord] = []

  func body(content: Content) -> some View {
    Text(words)
  }

  private var words: AttributedString {
    pieces.reduce(into: AttributedString()) { words, piece in
      var drawn = AttributedString(piece.text)
      drawn.foregroundColor = piece.ink
      words.append(drawn)
    }
  }
}
