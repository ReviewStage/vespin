import UIKit
import UniformTypeIdentifiers

private let pastedPictureQuality: CGFloat = 0.7

struct PastedItem {
  let types: [String]
  let words: String?
}

struct PastePlan {
  let pictures: [Int]
  let paths: Int
  let words: String
}

private func conforms(_ type: String, to kind: UTType) -> Bool {
  UTType(type)?.conforms(to: kind) == true
}

private func bareLink(_ words: String) -> URL? {
  let trimmed = words.trimmingCharacters(in: .whitespacesAndNewlines)
  guard !trimmed.isEmpty, trimmed.rangeOfCharacter(from: .whitespacesAndNewlines) == nil,
    let url = URL(string: trimmed), url.scheme != nil
  else { return nil }

  return url
}

private func picturePath(_ words: String) -> Bool {
  guard let url = bareLink(words), url.isFileURL else { return false }

  return UTType(filenameExtension: url.pathExtension)?.conforms(to: .image) == true
}

private func textType(of types: [String]) -> String? {
  types.first { $0 == UTType.utf8PlainText.identifier }
    ?? types.first { conforms($0, to: .plainText) }
    ?? types.first { conforms($0, to: .url) }
}

private func decoded(_ data: Data, as type: String) -> String? {
  let encoding: String.Encoding = conforms(type, to: .utf16PlainText) ? .utf16 : .utf8

  return String(data: data, encoding: encoding)
}

private func wordsOf(_ board: UIPasteboard, item: Int, types: [String]) -> String? {
  guard let type = textType(of: types),
    let value = board.values(forPasteboardType: type, inItemSet: IndexSet(integer: item))?.first
  else { return nil }

  switch value {
  case let words as String: return words
  case let url as URL: return url.absoluteString
  case let data as Data: return decoded(data, as: type)
  default: return nil
  }
}

private func write(_ data: Data, as fileExtension: String) -> String? {
  let kept = FileManager.default.temporaryDirectory
    .appendingPathComponent(UUID().uuidString)
    .appendingPathExtension(fileExtension)

  do {
    try data.write(to: kept)
    return kept.absoluteString
  } catch {
    return nil
  }
}

private func bytes(of provider: NSItemProvider, as type: String) async -> Data? {
  await withCheckedContinuation { continuation in
    _ = provider.loadDataRepresentation(forTypeIdentifier: type) { data, _ in
      continuation.resume(returning: data)
    }
  }
}

private func jpeg(of provider: NSItemProvider) async -> Data? {
  guard provider.canLoadObject(ofClass: UIImage.self) else { return nil }

  return await withCheckedContinuation { continuation in
    _ = provider.loadObject(ofClass: UIImage.self) { image, _ in
      continuation.resume(returning: (image as? UIImage)?.jpegData(compressionQuality: pastedPictureQuality))
    }
  }
}

private func keptPicture(_ provider: NSItemProvider) async -> String? {
  for type in provider.registeredTypeIdentifiers where conforms(type, to: .image) {
    if let data = await bytes(of: provider, as: type), UIImage(data: data) != nil {
      return write(data, as: UTType(type)?.preferredFilenameExtension ?? "png")
    }
  }

  return await jpeg(of: provider).flatMap { write($0, as: "jpg") }
}

func pastePlan(_ items: [PastedItem]) -> PastePlan? {
  let pictures = items.indices.filter { index in items[index].types.contains { type in conforms(type, to: .image) } }
  let paths = items.indices
    .filter { index in !pictures.contains(index) && items[index].words.map(picturePath) == true }
  guard !pictures.isEmpty || !paths.isEmpty else { return nil }

  let words = items.indices.compactMap { index -> String? in
    guard let words = items[index].words else { return nil }
    let drops = pictures.contains(index) ? bareLink(words) != nil : picturePath(words)

    return drops ? nil : words
  }

  return PastePlan(pictures: pictures, paths: pictures.isEmpty ? paths.count : 0, words: words.joined(separator: "\n"))
}

func pastedItems(_ board: UIPasteboard) -> [PastedItem] {
  let typesByItem = board.types(forItemSet: nil) ?? []

  return typesByItem.enumerated().map { item, types in
    PastedItem(types: types, words: wordsOf(board, item: item, types: types))
  }
}

func pastedProviders(_ plan: PastePlan, from board: UIPasteboard) -> [NSItemProvider] {
  guard !plan.pictures.isEmpty else { return [] }

  let providers = board.itemProviders
  return plan.pictures.filter(providers.indices.contains).map { providers[$0] }
}

func keepingPictures(_ providers: [NSItemProvider]) -> Task<[String], Never> {
  Task.detached(priority: .userInitiated) {
    await withTaskGroup(of: (Int, String?).self) { group in
      for (index, provider) in providers.enumerated() {
        group.addTask { (index, await keptPicture(provider)) }
      }

      var kept: [Int: String] = [:]
      for await (index, uri) in group { kept[index] = uri }

      return kept.sorted { $0.key < $1.key }.map(\.value)
    }
  }
}
