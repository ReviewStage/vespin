import Foundation
import ImageIO
import UniformTypeIdentifiers

struct SharedPicture: Identifiable {
  let id = UUID()
  let jpeg: Data
  let preview: CGImage?
}

struct SharedPictures {
  let kept: [SharedPicture]
  let leftOut: Int
}

enum SharedItems {
  private static let maxImageBytes = 1_500_000
  private static let maxBytes = 3_000_000
  static let maxPictures = 4
  private static let encodings: [(side: Int, quality: Double)] = [(2048, 0.7), (1600, 0.6), (1200, 0.5)]
  private static let previewSide = 240

  static func words(of items: [NSExtensionItem]) async -> String {
    var texts: [String] = []
    var links: [String] = []
    for item in items {
      if let content = item.attributedContentText?.string { texts.append(content) }
      for provider in item.attachments ?? [] {
        if provider.hasItemConformingToTypeIdentifier(UTType.url.identifier),
          let url = await load(URL.self, from: provider, as: .url), !url.isFileURL
        {
          links.append(url.absoluteString)
        }
        if provider.hasItemConformingToTypeIdentifier(UTType.plainText.identifier),
          let text = await load(String.self, from: provider, as: .plainText)
        {
          texts.append(text)
        }
      }
    }
    let kept = unique(texts.map(trimmed)) + unique(links).filter { link in
      !texts.contains { $0.contains(link) }
    }
    return kept.filter { !$0.isEmpty }.joined(separator: "\n\n")
  }

  static func pictures(of items: [NSExtensionItem]) async -> SharedPictures {
    var kept: [SharedPicture] = []
    var leftOut = 0
    var bytes = 0
    for provider in items.flatMap({ $0.attachments ?? [] })
    where provider.hasItemConformingToTypeIdentifier(UTType.image.identifier) {
      guard kept.count < maxPictures, let data = await data(from: provider, as: .image),
        let source = CGImageSourceCreateWithData(data as CFData, nil),
        let jpeg = jpeg(source), bytes + jpeg.count <= maxBytes
      else {
        leftOut += 1
        continue
      }
      bytes += jpeg.count
      kept.append(SharedPicture(jpeg: jpeg, preview: scaled(source, side: previewSide)))
    }
    return SharedPictures(kept: kept, leftOut: leftOut)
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

  private static func load<Value>(_: Value.Type, from provider: NSItemProvider, as type: UTType) async
    -> Value?
  {
    await withCheckedContinuation { continuation in
      provider.loadItem(forTypeIdentifier: type.identifier, options: nil) { item, _ in
        continuation.resume(returning: item as? Value)
      }
    }
  }

  private static func trimmed(_ text: String) -> String {
    text.trimmingCharacters(in: .whitespacesAndNewlines)
  }

  private static func unique(_ values: [String]) -> [String] {
    var seen = Set<String>()
    return values.filter { seen.insert($0).inserted }
  }
}
