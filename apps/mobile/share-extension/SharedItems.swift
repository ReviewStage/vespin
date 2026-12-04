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
      guard kept.count < maxPictures, let picture = await picture(from: provider),
        bytes + picture.jpeg.count <= maxBytes
      else {
        leftOut += 1
        continue
      }
      bytes += picture.jpeg.count
      kept.append(picture)
    }
    return SharedPictures(kept: kept, leftOut: leftOut)
  }

  private static func picture(from provider: NSItemProvider) async -> SharedPicture? {
    if let fromFile = await fileProvided(provider) { return fromFile }
    return await dataProvided(provider)
  }

  private static func fileProvided(_ provider: NSItemProvider) async -> SharedPicture?? {
    await withCheckedContinuation { continuation in
      _ = provider.loadFileRepresentation(forTypeIdentifier: UTType.image.identifier) { url, _ in
        let picture: SharedPicture?? = autoreleasepool {
          guard let url, let source = CGImageSourceCreateWithURL(url as CFURL, uncached)
          else { return .none }
          return .some(encoded(from: source))
        }
        continuation.resume(returning: picture)
      }
    }
  }

  private static func dataProvided(_ provider: NSItemProvider) async -> SharedPicture? {
    await withCheckedContinuation { continuation in
      _ = provider.loadDataRepresentation(forTypeIdentifier: UTType.image.identifier) { data, _ in
        let picture: SharedPicture? = autoreleasepool {
          guard let data, let source = CGImageSourceCreateWithData(data as CFData, uncached)
          else { return nil }
          return encoded(from: source)
        }
        continuation.resume(returning: picture)
      }
    }
  }

  private static func encoded(from source: CGImageSource) -> SharedPicture? {
    guard let jpeg = jpeg(source) else { return nil }
    return SharedPicture(jpeg: jpeg, preview: autoreleasepool { scaled(source, side: previewSide) })
  }

  private static let uncached = [kCGImageSourceShouldCache: false] as CFDictionary

  private static func scaled(_ source: CGImageSource, side: Int) -> CGImage? {
    let options: [CFString: Any] = [
      kCGImageSourceCreateThumbnailFromImageAlways: true,
      kCGImageSourceCreateThumbnailWithTransform: true,
      kCGImageSourceThumbnailMaxPixelSize: side,
      kCGImageSourceShouldCache: false,
      kCGImageSourceShouldCacheImmediately: false,
    ]
    return CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary)
  }

  private static func jpeg(_ source: CGImageSource) -> Data? {
    autoreleasepool {
      guard let largest = scaled(source, side: encodings[0].side) else { return nil }
      for encoding in encodings {
        let encoded: Data?? = autoreleasepool {
          guard let image = resized(largest, side: encoding.side) else { return .some(nil) }
          let out = NSMutableData()
          guard
            let destination = CGImageDestinationCreateWithData(
              out, UTType.jpeg.identifier as CFString, 1, nil)
          else { return .some(nil) }
          let quality: [CFString: Any] = [kCGImageDestinationLossyCompressionQuality: encoding.quality]
          CGImageDestinationAddImage(destination, image, quality as CFDictionary)
          guard CGImageDestinationFinalize(destination) else { return .some(nil) }
          return out.length <= maxImageBytes ? .some(out as Data) : nil
        }
        if let encoded { return encoded }
      }
      return nil
    }
  }

  private static func rgbSpace(of image: CGImage) -> CGColorSpace {
    if let space = image.colorSpace, space.model == .rgb { return space }
    return CGColorSpace(name: CGColorSpace.sRGB) ?? CGColorSpaceCreateDeviceRGB()
  }

  private static func resized(_ image: CGImage, side: Int) -> CGImage? {
    let longest = max(image.width, image.height)
    guard longest > side else { return image }
    let scale = Double(side) / Double(longest)
    let width = Int((Double(image.width) * scale).rounded())
    let height = Int((Double(image.height) * scale).rounded())
    guard
      let context = CGContext(
        data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: 0,
        space: rgbSpace(of: image),
        bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)
    else { return nil }
    context.interpolationQuality = .high
    context.draw(image, in: CGRect(x: 0, y: 0, width: width, height: height))
    return context.makeImage()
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
