import Foundation
import ImageIO
import UniformTypeIdentifiers

enum SharedItems {
  private static let maxImageBytes = 1_500_000
  private static let maxBytes = 3_000_000
  static let maxPictures = 4
  private static let encodings: [(side: Int, quality: Double)] = [(2048, 0.7), (1600, 0.6), (1200, 0.5)]
  private static let folder = FileManager.default.temporaryDirectory
    .appendingPathComponent("shared-pictures", isDirectory: true)
  private static let leftAfter: TimeInterval = 60 * 60

  static func read(_ items: [NSExtensionItem]) async -> [String: Any] {
    var texts: [String] = []
    var links: [String] = []
    var title: String?
    for item in items {
      if let content = item.attributedContentText?.string { texts.append(content) }
      if title == nil, let named = item.attributedTitle?.string, !named.isEmpty { title = named }
      for provider in item.attachments ?? [] {
        if provider.hasItemConformingToTypeIdentifier(UTType.url.identifier),
          let url = await load(NSURL.self, from: provider, as: .url) as URL?, !url.isFileURL
        {
          links.append(url.absoluteString)
        }
        if provider.hasItemConformingToTypeIdentifier(UTType.plainText.identifier),
          !provider.hasItemConformingToTypeIdentifier(UTType.fileURL.identifier),
          let text = await load(NSString.self, from: provider, as: .plainText)
        {
          texts.append(text as String)
        }
      }
    }
    let (pictures, leftOut) = await pictures(of: items)
    var read: [String: Any] = ["texts": texts, "links": links, "pictures": pictures, "leftOut": leftOut]
    if let title { read["title"] = title }
    return read
  }

  private static func pictures(of items: [NSExtensionItem]) async -> ([String], Int) {
    removeLeftOver()
    try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    var kept: [String] = []
    var leftOut = 0
    var bytes = 0
    for provider in items.flatMap({ $0.attachments ?? [] })
    where provider.hasItemConformingToTypeIdentifier(UTType.image.identifier) {
      guard !Task.isCancelled, kept.count < maxPictures,
        let data = await data(from: provider, as: .image),
        let source = CGImageSourceCreateWithData(data as CFData, nil),
        let jpeg = jpeg(source), bytes + jpeg.count <= maxBytes
      else {
        leftOut += 1
        continue
      }
      let file = folder.appendingPathComponent("\(UUID().uuidString).jpg")
      guard (try? jpeg.write(to: file, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])) != nil else {
        leftOut += 1
        continue
      }
      bytes += jpeg.count
      kept.append(file.absoluteString)
    }
    return (kept, leftOut)
  }

  static func picture(_ address: String) -> Data? {
    guard let named = URL(string: address), named.isFileURL else { return nil }
    let file = named.standardizedFileURL
    guard file.deletingLastPathComponent().path == folder.standardizedFileURL.path else { return nil }
    return try? Data(contentsOf: file)
  }

  static func removePictures() {
    try? FileManager.default.removeItem(at: folder)
  }

  private static func removeLeftOver() {
    let files = FileManager.default
    let left = (try? files.contentsOfDirectory(
      at: folder, includingPropertiesForKeys: [.creationDateKey])) ?? []
    let before = Date().addingTimeInterval(-leftAfter)
    for file in left {
      let made = try? file.resourceValues(forKeys: [.creationDateKey]).creationDate
      if let made, made < before { try? files.removeItem(at: file) }
    }
  }

  private static func scaled(_ source: CGImageSource, side: Int) -> CGImage? {
    let options: [CFString: Any] = [
      kCGImageSourceCreateThumbnailFromImageAlways: true,
      kCGImageSourceCreateThumbnailWithTransform: true,
      kCGImageSourceThumbnailMaxPixelSize: side,
    ]
    return CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary)
  }

  private static func jpeg(_ source: CGImageSource) -> Data? {
    for encoding in encodings {
      let out = NSMutableData()
      guard let image = scaled(source, side: encoding.side),
        let destination = CGImageDestinationCreateWithData(
          out, UTType.jpeg.identifier as CFString, 1, nil)
      else { return nil }
      let quality: [CFString: Any] = [kCGImageDestinationLossyCompressionQuality: encoding.quality]
      CGImageDestinationAddImage(destination, image, quality as CFDictionary)
      guard CGImageDestinationFinalize(destination) else { return nil }
      if out.length <= maxImageBytes { return out as Data }
    }
    return nil
  }

  private static func data(from provider: NSItemProvider, as type: UTType) async -> Data? {
    await withCheckedContinuation { continuation in
      _ = provider.loadDataRepresentation(forTypeIdentifier: type.identifier) { data, _ in
        continuation.resume(returning: data)
      }
    }
  }

  private static func load<Value: NSItemProviderReading>(
    _: Value.Type, from provider: NSItemProvider, as type: UTType
  ) async -> Value? {
    let item: Value? = await withCheckedContinuation { continuation in
      provider.loadItem(forTypeIdentifier: type.identifier, options: nil) { item, _ in
        continuation.resume(returning: item as? Value)
      }
    }
    if let item { return item }
    guard provider.canLoadObject(ofClass: Value.self) else { return nil }
    return await withCheckedContinuation { continuation in
      _ = provider.loadObject(ofClass: Value.self) { object, _ in
        continuation.resume(returning: object as? Value)
      }
    }
  }
}
