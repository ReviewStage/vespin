// ShareWire.swift -- what the share extension reads of the snapshot the app keeps in their App Group, and the draft it keeps for the app, in the shapes `@repo/features/ios-share-wire` reads and writes.
//
// The app writes the snapshot (`shareSnapshotOf`) and reads the draft back
// (`shareDraftOf`); this file is the extension's side of both, so a key named
// here is named there. The snapshot is read loosely: a list of places this
// build cannot read, such as one a newer app wrote with a kind it does not
// know, leaves New task alone rather than refusing the snapshot whole, and a
// snapshot that names no service the token may go to, over HTTPS or to a
// development server on this machine, reads as none, so the token never
// travels in the clear.

import Foundation

/// A workspace the account works in, and the repositories a task there may start in.
struct ShareWorkspace: Decodable, Identifiable {
  let id: String
  let name: String
  let repositories: [String]
}

/// Where a share is sent: the service's origin and the headers the app names itself in.
struct ShareService {
  let origin: URL
  let headers: [String: String]
}

/// A Manager's face, as the app's catalog draws it (`ManagerFaces/<character>-<color>`), or an emoji on its color's fill.
struct ShareFace: Decodable {
  let character: String
  let color: String
  let emoji: String?
}

/// The kinds of place a share may go, as the snapshot names them (`SHARE_DESTINATION_KIND`).
enum SharePlaceKind: String, CaseIterable {
  case manager, thread, task, agent
}

/// A place a share may go, as the snapshot names it.
struct SharePlace: Identifiable {
  let id: String
  let kind: SharePlaceKind
  /// The name its row stands under: a thread's title, every other place's name.
  let name: String
  /// What its row says under its name: an agent's task, a thread's holder.
  let detail: String?
  let at: Double
  let face: ShareFace?
  /// A task's status, as `TASK_STATUS` names it.
  let status: String?
  /// An agent's harness, as `MODEL_PROVIDER` names it.
  let harness: String?
}

/// The snapshot as the sheet reads it.
struct ShareSnapshot {
  let accountId: String
  let chosenWorkspaceId: String?
  let workspaces: [ShareWorkspace]
  let service: ShareService
  /// The workspace the places were read for, and the places; none where the app wrote none or wrote a list this build does not read.
  let placesWorkspaceId: String?
  let places: [SharePlace]
}

/// A share kept for the app, in the shape `shareDraftOf` reads.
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
  /// The files a draft's pictures are kept in, in order (`SHARE_DRAFT_PICTURE_FILES`).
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

  /// The snapshot's text read, or none where it does not read or names no service the token may go to.
  static func snapshot(_ json: String) -> ShareSnapshot? {
    let data = Data(json.utf8)
    guard let read = try? JSONDecoder().decode(SnapshotRead.self, from: data),
      let origin = URL(string: read.service.origin), safe(origin)
    else { return nil }
    // Note that the places are read apart, so a list this build cannot read leaves New task alone.
    let places = (try? JSONDecoder().decode(PlacesHolder.self, from: data))?.destinations
    let rows = places.map { $0.rows.compactMap(place) } ?? []
    let readWhole = places.map { rows.count == $0.rows.count } ?? false
    return ShareSnapshot(
      accountId: read.accountId, chosenWorkspaceId: read.chosenWorkspaceId,
      workspaces: read.workspaces, service: ShareService(origin: origin, headers: read.service.headers),
      placesWorkspaceId: readWhole ? places?.workspaceId : nil, places: readWhole ? rows : [])
  }

  /// `draft` as the draft file's text.
  static func json(_ draft: ShareDraft) -> String? {
    guard let data = try? JSONEncoder().encode(draft) else { return nil }
    return String(data: data, encoding: .utf8)
  }

  /// Whether `origin` is one the token may go to: over HTTPS, or to a development server on this machine.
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
