import Foundation

struct ShareWorkspace: Decodable, Identifiable {
  let id: String
  let name: String
  let repositories: [String]
}

struct ShareService {
  let origin: URL
  let headers: [String: String]
}

struct ShareFace: Decodable {
  let character: String
  let color: String
  let emoji: String?
}

enum SharePlaceKind: String, CaseIterable {
  case manager, thread, task, agent
}

struct SharePlace: Identifiable {
  let id: String
  let kind: SharePlaceKind
  let name: String
  let detail: String?
  let at: Double
  let face: ShareFace?
  let status: String?
  let harness: String?
}

struct ShareSnapshot {
  let accountId: String
  let chosenWorkspaceId: String?
  let workspaces: [ShareWorkspace]
  let service: ShareService
  let placesWorkspaceId: String?
  let places: [SharePlace]
}

struct ShareDraft: Encodable {
  let accountId: String
  let prompt: String
  let pictures: [String]?
  let workspaceId: String?
  let repository: String?
  let destinations: [String]
  let keys: [String: String]
  let taskId: String?
  let keptAt: Double
}

enum ShareWire {
  static let draftPictureFiles = (1...4).map { "share-draft-picture-\($0).jpg" }

  private struct SnapshotRead: Decodable {
    struct Service: Decodable {
      let origin: String
      let headers: [String: String]
    }

    let accountId: String
    let chosenWorkspaceId: String?
    let workspaces: [ShareWorkspace]
    let service: Service
  }

  private struct PlacesRead: Decodable {
    struct Row: Decodable {
      let kind: String
      let id: String
      let name: String?
      let title: String?
      let task: String?
      let holder: String?
      let status: String?
      let holderStatus: String?
      let harness: String?
      let face: ShareFace?
      let holderFace: ShareFace?
      let at: Double
    }

    let workspaceId: String
    let rows: [Row]
  }

  private struct PlacesHolder: Decodable {
    let destinations: PlacesRead?
  }

  static func snapshot(_ json: String) -> ShareSnapshot? {
    let data = Data(json.utf8)
    guard let read = try? JSONDecoder().decode(SnapshotRead.self, from: data),
      let origin = URL(string: read.service.origin), safe(origin)
    else { return nil }
    let places = (try? JSONDecoder().decode(PlacesHolder.self, from: data))?.destinations
    let rows = places.map { $0.rows.compactMap(place) } ?? []
    let readWhole = places.map { rows.count == $0.rows.count } ?? false
    return ShareSnapshot(
      accountId: read.accountId, chosenWorkspaceId: read.chosenWorkspaceId,
      workspaces: read.workspaces, service: ShareService(origin: origin, headers: read.service.headers),
      placesWorkspaceId: readWhole ? places?.workspaceId : nil, places: readWhole ? rows : [])
  }

  static func json(_ draft: ShareDraft) -> String? {
    guard let data = try? JSONEncoder().encode(draft) else { return nil }
    return String(data: data, encoding: .utf8)
  }

  private static func safe(_ origin: URL) -> Bool {
    origin.scheme == "https" || origin.host == "localhost"
  }

  private static func place(_ row: PlacesRead.Row) -> SharePlace? {
    guard let kind = SharePlaceKind(rawValue: row.kind) else { return nil }
    switch kind {
    case .manager:
      guard let name = row.name else { return nil }
      return SharePlace(
        id: row.id, kind: kind, name: name, detail: nil, at: row.at, face: row.face, status: nil,
        harness: nil)
    case .agent:
      guard let name = row.name, let task = row.task else { return nil }
      return SharePlace(
        id: row.id, kind: kind, name: name, detail: task, at: row.at, face: nil, status: nil,
        harness: row.harness)
    case .thread:
      guard let title = row.title, let holder = row.holder else { return nil }
      return SharePlace(
        id: row.id, kind: kind, name: title, detail: holder, at: row.at, face: row.holderFace,
        status: row.holderStatus, harness: nil)
    case .task:
      guard let name = row.name, let status = row.status else { return nil }
      return SharePlace(
        id: row.id, kind: kind, name: name, detail: nil, at: row.at, face: nil, status: status,
        harness: nil)
    }
  }
}
