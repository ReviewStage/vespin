import UIKit
import UniformTypeIdentifiers

private let pastedPictureQuality: CGFloat = 0.7

struct PastedItem {
  let types: [String]
  let words: String?
}

struct PastePlan {
  let pictures: [Int]
  let files: [URL]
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

private func pictureFile(_ words: String) -> URL? {
  guard let url = bareLink(words), url.isFileURL,
    UTType(filenameExtension: url.pathExtension)?.conforms(to: .image) == true
  else { return nil }

  return url
}

func pastePlan(_ items: [PastedItem]) -> PastePlan? {
  let pictures = items.indices.filter { index in items[index].types.contains { type in conforms(type, to: .image) } }
  let files = items.indices
    .filter { index in !pictures.contains(index) }
    .compactMap { index in items[index].words.flatMap(pictureFile) }
  guard !pictures.isEmpty || !files.isEmpty else { return nil }

  let words = items.indices.compactMap { index -> String? in
    guard let words = items[index].words else { return nil }
    let drops = pictures.contains(index) ? bareLink(words) != nil : pictureFile(words) != nil

    return drops ? nil : words
  }

  return PastePlan(pictures: pictures, files: pictures.isEmpty ? files : [], words: words.joined(separator: "\n"))
}

private func wordsOf(_ board: UIPasteboard, item: Int, types: [String]) -> String? {
  let type = types.first { conforms($0, to: .plainText) } ?? types.first { conforms($0, to: .url) }
  guard let type, let value = board.values(forPasteboardType: type, inItemSet: IndexSet(integer: item))?.first
  else { return nil }

  switch value {
  case let words as String: return words
  case let url as URL: return url.absoluteString
  case let data as Data: return String(data: data, encoding: .utf8)
  default: return nil
  }
}

func pastedItems(_ board: UIPasteboard) -> [PastedItem] {
  let typesByItem = board.types(forItemSet: nil) ?? []

  return typesByItem.enumerated().map { item, types in
    PastedItem(types: types, words: wordsOf(board, item: item, types: types))
  }
}

private func pictureOf(_ board: UIPasteboard, item: Int) -> UIImage? {
  let set = IndexSet(integer: item)
  let types = board.types(forItemSet: set)?.first ?? []

  for type in types where conforms(type, to: .image) {
    if let data = board.data(forPasteboardType: type, inItemSet: set)?.first, let image = UIImage(data: data) {
      return image
    }
    if let image = board.values(forPasteboardType: type, inItemSet: set)?.first as? UIImage {
      return image
    }
  }

  return nil
}

private func keep(_ image: UIImage) -> String? {
  guard let jpeg = image.jpegData(compressionQuality: pastedPictureQuality) else { return nil }
  let kept = FileManager.default.temporaryDirectory
    .appendingPathComponent(UUID().uuidString)
    .appendingPathExtension("jpg")

  do {
    try jpeg.write(to: kept)
    return kept.absoluteString
  } catch {
    return nil
  }
}

func keepPastedPictures(
  _ plan: PastePlan,
  from board: UIPasteboard,
  then tell: @escaping (_ uris: [String], _ pasted: Int) -> Void
) {
  let images = plan.pictures.map { pictureOf(board, item: $0) }
  let files = plan.files
  let pasted = images.count + files.count

  DispatchQueue.global(qos: .userInitiated).async {
    let read = images + files.map { UIImage(contentsOfFile: $0.path) }
    let uris = read.compactMap { $0.flatMap(keep) }
    DispatchQueue.main.async { tell(uris, pasted) }
  }
}
