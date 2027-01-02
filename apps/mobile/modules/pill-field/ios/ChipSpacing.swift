import UIKit

private let space: unichar = 0x20

private let takesTheSpace: Set<String> = [".", ",", ";", ":", "!", "?", ")", "]", "}", "\u{2026}", "'", "\u{2019}", "\u{201D}"]

@MainActor
final class ChipSpacing {
  private var laidSpace: Int?

  func lay(_ count: Int, over range: NSRange, in textView: UITextView, place: (_ words: String, _ caret: Int) -> Void) {
    let string = textView.textStorage.string as NSString
    let end = NSMaxRange(range)
    let spaced = end < string.length && string.character(at: end) == space
    let words = Array(repeating: "\u{FFFC}", count: count).joined(separator: " ") + (spaced ? "" : " ")
    let caret = range.location + (words as NSString).length + (spaced ? 1 : 0)
    place(words, caret)
    laidSpace = spaced ? nil : caret - 1
  }

  func takes(_ text: String, in range: NSRange, of textView: UITextView, rewrite: (_ text: String, _ word: Word) -> Void) -> Bool {
    guard let at = laidSpace, range == NSRange(location: at + 1, length: 0), text == " " || takesTheSpace.contains(text),
      (textView.textStorage.string as NSString).character(at: at) == space
    else { return false }
    laidSpace = nil
    if text != " " { rewrite(text, Word(start: at, text: " ")) }
    return true
  }

  func caretMoved(in textView: UITextView) {
    if let at = laidSpace, textView.selectedRange != NSRange(location: at + 1, length: 0) { laidSpace = nil }
  }
}

extension UITextView {
  func pickRange(over word: Word?) -> NSRange {
    let string = textStorage.string as NSString
    let caret = selectedRange
    guard let word, !word.text.isEmpty else { return caret }
    let length = (word.text as NSString).length
    let read = NSRange(location: word.start, length: length)

    if word.start >= 0, NSMaxRange(read) <= string.length, string.substring(with: read) == word.text {
      return read
    }

    let lineStart = string.lineRange(for: NSRange(location: min(caret.location, string.length), length: 0)).location
    let reach = min(NSMaxRange(caret) + length, string.length)
    let found = string.range(of: word.text, options: .backwards, range: NSRange(location: lineStart, length: reach - lineStart))

    return found.location == NSNotFound ? caret : found
  }
}
