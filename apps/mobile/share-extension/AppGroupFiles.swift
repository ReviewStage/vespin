import Foundation

enum AppGroupFiles {
  private static let snapshotFile = "share-snapshot.json"
  private static let draftFile = "share-draft.json"
  private static let pictureFiles = (1...SharedItems.maxPictures).map { "share-draft-picture-\($0).jpg" }
  private static let groupKey = "VespinAppGroup"

  static func snapshot() -> String? {
    guard let url = file(snapshotFile), let data = try? Data(contentsOf: url) else { return nil }
    return String(data: data, encoding: .utf8)
  }

  static func keep(_ json: String, pictures: [Data]) -> Bool {
    guard let url = file(draftFile), pictures.count <= pictureFiles.count else { return false }
    try? FileManager.default.removeItem(at: url)
    for name in pictureFiles { if let old = file(name) { try? FileManager.default.removeItem(at: old) } }
    for (picture, name) in zip(pictures, pictureFiles) {
      guard let kept = file(name), (try? picture.write(to: kept, options: protection)) != nil
      else { return false }
    }
    return (try? Data(json.utf8).write(to: url, options: protection)) != nil
  }

  private static let protection: Data.WritingOptions = [.atomic, .completeFileProtectionUntilFirstUserAuthentication]

  private static func file(_ name: String) -> URL? {
    guard let group = Bundle.main.object(forInfoDictionaryKey: groupKey) as? String,
      let container = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group)
    else { return nil }
    return container.appendingPathComponent(name)
  }
}
