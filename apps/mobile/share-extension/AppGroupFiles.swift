import Foundation

struct ShareWorkspace: Identifiable, Hashable {
  let id: String
  let name: String
  let repositories: [String]
}

struct ShareSnapshot {
  let accountId: String
  let chosenWorkspaceId: String?
  let workspaces: [ShareWorkspace]
  let service: ShareService?
}

struct ShareDraft {
  let accountId: String
  let prompt: String
  let pictures: [SharedPicture]
  let workspaceId: String?
  let repository: String?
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
    let workspaces = (json["workspaces"] as? [[String: Any]] ?? []).compactMap { entry -> ShareWorkspace? in
      guard let id = entry["id"] as? String, let name = entry["name"] as? String else { return nil }
      return ShareWorkspace(id: id, name: name, repositories: entry["repositories"] as? [String] ?? [])
    }
    return ShareSnapshot(
      accountId: accountId, chosenWorkspaceId: json["chosenWorkspaceId"] as? String,
      workspaces: workspaces, service: service(json["service"]))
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
    if let workspaceId = draft.workspaceId { json["workspaceId"] = workspaceId }
    if let repository = draft.repository { json["repository"] = repository }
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
