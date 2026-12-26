import Foundation
import UniformTypeIdentifiers
import XCTest

@testable import SharedItems

final class SharedItemsTests: XCTestCase {
  private static let pixel = Data(
    base64Encoded:
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==")!

  override func tearDown() {
    SharedItems.removePictures()
  }

  private func picture() -> NSItemProvider {
    let provider = NSItemProvider()
    provider.suggestedName = "IMG_0001.png"
    provider.registerDataRepresentation(forTypeIdentifier: UTType.png.identifier, visibility: .all) { done in
      done(Self.pixel, nil)
      return nil
    }
    return provider
  }

  private func item(_ attachments: [NSItemProvider], text: String? = nil) -> NSExtensionItem {
    let item = NSExtensionItem()
    if let text { item.attributedContentText = NSAttributedString(string: text) }
    item.attachments = attachments
    return item
  }

  private func assertRead(
    _ items: [NSExtensionItem], texts: [String], links: [String] = [], pictures: Int,
    line: UInt = #line
  ) async {
    let read = await SharedItems.read(items)
    XCTAssertEqual(read["texts"] as? [String], texts, line: line)
    XCTAssertEqual(read["links"] as? [String], links, line: line)
    XCTAssertEqual((read["pictures"] as? [String])?.count, pictures, line: line)
  }

  func testReadsTextBesideAPicture() async {
    let words = "Is this the bug? 🐛"
    let object = { NSItemProvider(object: words as NSString) }
    let coded = NSItemProvider(item: words as NSString, typeIdentifier: UTType.plainText.identifier)

    await assertRead([item([picture(), object()])], texts: [words], pictures: 1)
    await assertRead([item([picture()]), item([object()])], texts: [words], pictures: 1)
    await assertRead([item([picture(), coded])], texts: [words], pictures: 1)
    await assertRead([item([picture()], text: words)], texts: [words], pictures: 1)
  }

  func testReadsALinkBesideAPicture() async {
    let link = "https://vespin.test/task/1"
    let object = NSItemProvider(object: NSURL(string: link)!)

    await assertRead([item([picture(), object])], texts: [], links: [link], pictures: 1)
  }

  func testReadsNoTextFromFiles() async throws {
    let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    defer { try? FileManager.default.removeItem(at: folder) }
    let photo = folder.appendingPathComponent("IMG_0001.png")
    let notes = folder.appendingPathComponent("notes.txt")
    try Self.pixel.write(to: photo)
    try Data("notes".utf8).write(to: notes)

    await assertRead([item([picture()])], texts: [], pictures: 1)
    await assertRead(
      [item([NSItemProvider(contentsOf: photo)!, NSItemProvider(contentsOf: notes)!])],
      texts: [], pictures: 1)
  }
}
