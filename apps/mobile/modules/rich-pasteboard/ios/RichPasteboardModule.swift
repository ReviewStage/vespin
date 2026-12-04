import ExpoModulesCore
import UIKit
import UniformTypeIdentifiers

private func richText(_ html: String) -> Data? {
  guard
    let read = try? NSAttributedString(
      data: Data(html.utf8),
      options: [
        .documentType: NSAttributedString.DocumentType.html,
        .characterEncoding: String.Encoding.utf8.rawValue,
      ],
      documentAttributes: nil
    )
  else { return nil }
  return try? read.data(
    from: NSRange(location: 0, length: read.length),
    documentAttributes: [.documentType: NSAttributedString.DocumentType.rtf]
  )
}

public final class RichPasteboardModule: Module {
  public func definition() -> ModuleDefinition {
    Name("RichPasteboard")

    AsyncFunction("copy") { (html: String, text: String) -> Void in
      var item: [String: Any] = [
        UTType.html.identifier: html,
        UTType.utf8PlainText.identifier: text,
      ]
      if let rtf = richText(html) { item[UTType.rtf.identifier] = rtf }
      UIPasteboard.general.setItems([item])
    }.runOnQueue(.main)
  }
}
