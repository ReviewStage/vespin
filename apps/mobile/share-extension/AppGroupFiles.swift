import Foundation

struct ShareChief {
  let id: String
  let workspaceName: String
}

struct ShareSnapshot {
  let accountId: String
  let chief: ShareChief?
  let service: ShareService?
}

struct ShareDraft {
  let accountId: String
  let prompt: String
  let pictures: [SharedPicture]
}

enum AppGroupFiles {
  private static let snapshotFile = "share-snapshot.json"
  private static let draftFile = "share-draft.json"
  private static let pictureFiles = (1...SharedItems.maxPictures).map { "share-draft-picture-\($0).jpg" }
  private static let groupKey = "VespinAppGroup"

  static func snapshot() -> ShareSnapshot? {
    guard let url = file(snapshotFile), let data = try? Data(contentsOf: url),
      let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
      let accountId = json["accountId"] as? String
    else { return nil }
    return ShareSnapshot(
      accountId: accountId, chief: chief(json["chief"]), service: service(json["service"]))
  }

  private static func chief(_ value: Any?) -> ShareChief? {
    guard let json = value as? [String: Any], let id = json["id"] as? String, !id.isEmpty,
      id.allSatisfy({ $0.isLetter || $0.isNumber || $0 == "-" || $0 == "_" }),
      let workspaceName = json["workspaceName"] as? String
    else { return nil }
    return ShareChief(id: id, workspaceName: workspaceName)
  }

  private static func service(_ value: Any?) -> ShareService? {
    guard let json = value as? [String: Any], let origin = (json["origin"] as? String).flatMap({ URL(string: $0) }),
      origin.scheme == "https" || origin.host == "localhost"
    else { return nil }
    return ShareService(origin: origin, headers: json["headers"] as? [String: String] ?? [:])
  }

  static func keep(_ draft: ShareDraft) -> Bool {
    guard let url = file(draftFile) else { return false }
    for name in pictureFiles { if let old = file(name) { try? FileManager.default.removeItem(at: old) } }
    var pictures: [String] = []
    for (picture, name) in zip(draft.pictures, pictureFiles) {
      guard let pictureURL = file(name), (try? picture.jpeg.write(to: pictureURL, options: protection)) != nil
      else { return false }
      pictures.append(name)
    }
    var json: [String: Any] = [
      "accountId": draft.accountId, "prompt": draft.prompt,
      "keptAt": (Date().timeIntervalSince1970 * 1000).rounded(),
    ]
    if !pictures.isEmpty { json["pictures"] = pictures }
    guard let data = try? JSONSerialization.data(withJSONObject: json) else { return false }
    return (try? data.write(to: url, options: protection)) != nil
  }

  private static let protection: Data.WritingOptions = [.atomic, .completeFileProtectionUntilFirstUserAuthentication]

  private static func file(_ name: String) -> URL? {
    guard let group = Bundle.main.object(forInfoDictionaryKey: groupKey) as? String,
      let container = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group)
    else { return nil }
    return container.appendingPathComponent(name)
  }
}
