// SharePage.swift -- the share sheet's page, drawn in SwiftUI: the places a share may go, from the snapshot the app left, over a composer that holds what was shared, each place ticked sent under the access token read as it sends.
//
// It is the app's own share page (`src/share/share-page.tsx`) drawn natively,
// since a share extension is held to a small memory and a quick start, and
// React Native in it was neither (STAG-5860): New task first, then the five
// places last worked in as Recent, then Managers, the Inbox's threads, tasks
// and agents, each newest first, narrowed by the bar's search. A tap ticks a
// place, and the composer's "To" names it, or counts several. Send sends each
// place ticked (`ShareSends`) and ends the sheet once every place took it.
// Where any did not, or no token stood, the share is kept as a draft naming
// the places it did not reach, under the keys they were sent under, its
// pictures beside it, which the app opens its share page on the next time it
// comes forward (`src/share-sheet.tsx`); the page says so and sends nothing
// more, since the app's own send of the draft is the one that goes. A task
// New task made is told in a notification whose tap opens it.

import SwiftUI
import UIKit

private enum Words {
  static let title = "Send to"
  static let search = "Managers, tasks, agents, threads"
  static let placeholder = "Add a message"
  static let newTask = "New task"
  static let recent = "Recent"
  static let noMatch = "No matches"
  static let close = "Cancel"
  static let send = "Send"
  static let remove = "Remove picture"
  static let signedOut = "Open Vespin and sign in to share from here."
  static let leftOut = "Some pictures couldn't be attached."
  static let notKept = "It didn't go, and it couldn't be saved for Vespin. Try again."
  static let noticeTitle = "Task started"
  static let noticeAgent = "Tap to open its agent in Vespin."
  static let noticeTask = "Its agent didn't start. Tap to open the task in Vespin."
  static func places(_ count: Int) -> String { "\(count) places" }
  static func picture(_ number: Int) -> String { "Picture \(number)" }
  static func kept(_ count: Int) -> String {
    count == 1
      ? "It didn't go to one place. Open Vespin to send it from there."
      : "It didn't go to \(count) places. Open Vespin to send it from there."
  }
  static func heading(_ kind: SharePlaceKind) -> String {
    switch kind {
    case .manager: "Managers"
    case .thread: "Inbox"
    case .task: "Tasks"
    case .agent: "Agents"
    }
  }
}

/// The ids the share-extension flow finds the page's parts by (`maestro/share-extension.yaml`).
enum ShareTestId {
  static let field = "share-field"
  static let to = "share-to"
  static let close = "share-close"
}

/// How many places Recent names.
private let recentCount = 5
private let thumbnailSide: CGFloat = 56
/// The thumbnail's longest side in pixels, three times its points for the sharpest screen.
private let thumbnailPixels = 168
private let markSide: CGFloat = 24

/// A kind's places, under its heading.
struct ShareKindSection: Identifiable {
  let kind: SharePlaceKind
  let rows: [SharePlace]
  var id: SharePlaceKind { kind }
}

/// A picture shared, by its marker's name and the JPEG file the extension wrote.
struct SharedPictureFile: Identifiable {
  let name: String
  let file: String
  /// Its thumbnail, decoded small once as it is read.
  let thumbnail: CGImage?
  var id: String { file }
}

@MainActor
final class SharePageModel: ObservableObject {
  enum Phase { case reading, ready, sending, kept }

  @Published private(set) var snapshot: ShareSnapshot?
  @Published var words = ""
  @Published private(set) var pictures: [SharedPictureFile] = []
  @Published private(set) var chosen: [String] = []
  @Published var search = ""
  @Published private(set) var phase = Phase.reading
  @Published private(set) var note: String?
  private let finish: () -> Void
  /// The words the sends went out with, the key each place went under with them, and New task's task id: the same while the words are, so a send again is the same write.
  private var keyed = (words: "", keys: [String: String](), taskId: UUID().uuidString.lowercased())

  init(finish: @escaping () -> Void) {
    self.finish = finish
  }

  /// Lays what was shared into the field, and reads the snapshot.
  func read(_ shared: SharedRead, snapshot json: String?) {
    snapshot = json.flatMap(ShareWire.snapshot)
    let texts = distinct(shared.texts)
    let link = distinct(shared.links).first { link in !texts.contains { $0.contains(link) } }
    words = (texts + (link.map { [$0] } ?? [])).joined(separator: "\n\n")
    pictures = shared.pictures.enumerated().map { index, file in
      SharedPictureFile(
        name: Words.picture(index + 1), file: file,
        thumbnail: SharedItems.thumbnail(file, side: thumbnailPixels))
    }
    phase = .ready
    if snapshot == nil { note = Words.signedOut } else if shared.leftOut > 0 { note = Words.leftOut }
  }

  var held: Bool { phase != .ready || snapshot == nil }

  var places: [SharePlace] { snapshot?.places ?? [] }

  /// The places drawn: Recent, then each kind, newest first, narrowed by the search.
  var sections: (recent: [SharePlace], kinds: [ShareKindSection]) {
    let tokens = search.lowercased().split(whereSeparator: \.isWhitespace).map(String.init)
    let found = tokens.isEmpty ? places : places.filter { place in
      let lines = [place.name, place.detail ?? ""].map { $0.lowercased() }
      return tokens.allSatisfy { token in lines.contains { $0.contains(token) } }
    }
    let newest = found.sorted { $0.at > $1.at }
    let recent = tokens.isEmpty ? Array(newest.prefix(recentCount)) : []
    let shown = Set(recent.map(\.id))
    let kinds = SharePlaceKind.allCases.compactMap { kind -> ShareKindSection? in
      let rows = newest.filter { $0.kind == kind && !shown.contains($0.id) }
      return rows.isEmpty ? nil : ShareKindSection(kind: kind, rows: rows)
    }
    return (recent, kinds)
  }

  /// What the composer's To names: the one place ticked, or how many.
  var toLabel: String? {
    let names = chosen.compactMap { id in
      id == ShareSends.newTaskId ? Words.newTask : places.first { $0.id == id }?.name
    }
    guard let only = names.first else { return nil }
    return names.count == 1 ? only : Words.places(names.count)
  }

  var sendable: Bool {
    !held && !chosen.isEmpty
      && (!words.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || !pictures.isEmpty)
  }

  func toggle(_ id: String) {
    guard !held else { return }
    if chosen.contains(id) { chosen.removeAll { $0 == id } } else { chosen.append(id) }
  }

  func remove(_ picture: SharedPictureFile) {
    guard !held else { return }
    pictures.removeAll { $0.id == picture.id }
  }

  func send() async {
    guard sendable, let snapshot else { return }
    phase = .sending
    note = nil
    let sent = words.trimmingCharacters(in: .whitespacesAndNewlines)
    // Note that edited words are a new message, sent under keys of their own, since a key the service already took answers as that write again and drops the edit.
    if sent != keyed.words {
      keyed = (sent, [:], UUID().uuidString.lowercased())
    }
    let renamed = pictures.enumerated().map { index, picture in
      SharedPictureFile(name: Words.picture(index + 1), file: picture.file, thumbnail: nil)
    }
    let attached = renamed.compactMap { picture in
      SharedItems.picture(picture.file).map { SharePicture(name: picture.name, jpeg: $0) }
    }
    guard attached.count == renamed.count else {
      note = Words.notKept
      phase = .ready
      return
    }
    let text = Self.withMarkers(sent, renamed)
    let to = chosen
    let place = newTaskPlace(snapshot)
    // Note that the token is read here, as the share is sent, and handed to nothing but the sends; one that could not be read is none, so the share is kept for the app.
    let result: ShareSent
    if let token = ShareToken.read() {
      result = await ShareSends.send(
        to, places: places, text: text, pictures: attached,
        keys: Dictionary(uniqueKeysWithValues: to.map { ($0, keyOf($0)) }),
        newTask: ShareNewTask(taskId: keyed.taskId, workspaceId: place.workspaceId, repository: place.repository),
        service: snapshot.service, token: token)
    } else {
      result = ShareSent(failed: to, started: nil)
    }
    if let started = result.started {
      _ = await ShareNotice.post(
        id: started.taskId, title: Words.noticeTitle,
        body: started.agentId == nil ? Words.noticeTask : Words.noticeAgent,
        payload: ["kind": "share-started", "taskId": started.taskId]
          .merging(started.agentId.map { ["agentId": $0] } ?? [:]) { first, _ in first })
    }
    guard !result.failed.isEmpty else {
      finish()
      return
    }
    // Note that the places the send reached are unticked, so a send again never goes again to a place that took it.
    chosen.removeAll { to.contains($0) && !result.failed.contains($0) }
    let kept = keep(result.failed, words: text, pictures: renamed, attached: attached, snapshot, place)
    note = kept ? Words.kept(result.failed.count) : Words.notKept
    phase = kept ? .kept : .ready
  }

  private func keyOf(_ id: String) -> String {
    if let key = keyed.keys[id] { return key }
    let key = UUID().uuidString.lowercased()
    keyed.keys[id] = key
    return key
  }

  /// The draft for the app: the places not reached, under the keys they went under, and New task's id where it was not reached.
  private func keep(
    _ failed: [String], words: String, pictures: [SharedPictureFile], attached: [SharePicture],
    _ snapshot: ShareSnapshot, _ place: (workspaceId: String, repository: String?)
  ) -> Bool {
    let draft = ShareDraft(
      accountId: snapshot.accountId, prompt: words,
      pictures: pictures.isEmpty ? nil : Array(ShareWire.draftPictureFiles.prefix(pictures.count)),
      workspaceId: place.workspaceId.isEmpty ? nil : place.workspaceId,
      repository: place.repository, destinations: failed,
      keys: Dictionary(uniqueKeysWithValues: failed.map { ($0, keyOf($0)) }),
      taskId: failed.contains(ShareSends.newTaskId) ? keyed.taskId : nil,
      keptAt: (Date().timeIntervalSince1970 * 1000).rounded())
    guard let json = ShareWire.json(draft) else { return false }
    return AppGroupFiles.keep(json, pictures: attached.map(\.jpeg))
  }

  /// Where New task starts: the workspace the places were read for, else the one the phone works in, and the repository a task there starts in first.
  private func newTaskPlace(_ snapshot: ShareSnapshot) -> (workspaceId: String, repository: String?) {
    let workspaceId =
      snapshot.placesWorkspaceId ?? snapshot.chosenWorkspaceId ?? snapshot.workspaces.first?.id ?? ""
    return (workspaceId, snapshot.workspaces.first { $0.id == workspaceId }?.repositories.first)
  }

  /// `words` with each picture's marker after them, as the app's page writes a share's pictures into its words (`fileMarker`).
  private static func withMarkers(_ words: String, _ pictures: [SharedPictureFile]) -> String {
    guard !pictures.isEmpty else { return words }
    let markers = pictures.map { "[\($0.name)]" }.joined(separator: " ")
    return words.isEmpty ? markers : "\(words)\n\n\(markers)"
  }

  private func distinct(_ values: [String]) -> [String] {
    var seen = Set<String>()
    return values.map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
      .filter { !$0.isEmpty && seen.insert($0).inserted }
  }
}

struct SharePage: View {
  @ObservedObject var model: SharePageModel

  var body: some View {
    List {
      if model.search.isEmpty {
        Section {
          placeRow(id: ShareSends.newTaskId) {
            Image(systemName: "square.and.pencil").frame(width: markSide, height: markSide)
          } label: {
            Text(Words.newTask)
          }
        }
      }
      let sections = model.sections
      if !sections.recent.isEmpty {
        Section(Words.recent) { ForEach(sections.recent) { row($0) } }
      }
      ForEach(sections.kinds) { section in
        Section(Words.heading(section.kind)) { ForEach(section.rows) { row($0) } }
      }
      if !model.search.isEmpty && sections.kinds.isEmpty {
        Text(Words.noMatch).foregroundStyle(.secondary)
      }
    }
    .listStyle(.insetGrouped)
    // Note that the headers stand in the words' own case, as the app's page draws them, rather than the list's upper case.
    .textCase(nil)
    .safeAreaInset(edge: .bottom) { composer }
    .tint(Color("AccentColor"))
  }

  private func row(_ place: SharePlace) -> some View {
    placeRow(id: place.id) {
      mark(place)
    } label: {
      VStack(alignment: .leading, spacing: 2) {
        Text(place.name).lineLimit(1)
        if let detail = place.detail {
          Text(detail).font(.subheadline).foregroundStyle(.secondary).lineLimit(1)
        }
      }
    }
  }

  private func placeRow<Mark: View, Name: View>(
    id: String, @ViewBuilder mark: () -> Mark, @ViewBuilder label: () -> Name
  ) -> some View {
    Button {
      model.toggle(id)
    } label: {
      HStack(spacing: 12) {
        mark()
        label().frame(maxWidth: .infinity, alignment: .leading)
        if model.chosen.contains(id) {
          Image(systemName: "checkmark").foregroundStyle(Color("AccentColor"))
        }
      }
      .contentShape(Rectangle())
    }
    .buttonStyle(.plain)
    .accessibilityAddTraits(model.chosen.contains(id) ? .isSelected : [])
  }

  @ViewBuilder private func mark(_ place: SharePlace) -> some View {
    switch place.kind {
    case .manager:
      face(place.face).frame(width: markSide, height: markSide)
    case .thread:
      Image("Inbox").renderingMode(.template).foregroundStyle(.secondary)
        .frame(width: markSide, height: markSide)
    case .task:
      Image(Self.statusSymbol(place.status)).renderingMode(.template).foregroundStyle(.secondary)
        .frame(width: markSide, height: markSide)
    case .agent:
      harness(place.harness).frame(width: markSide, height: markSide)
    }
  }

  @ViewBuilder private func face(_ face: ShareFace?) -> some View {
    if let face, let emoji = face.emoji {
      Text(emoji).font(.system(size: 14))
        .frame(width: markSide, height: markSide)
        .background(Color(Self.held("ManagerFaces/fill-\(face.color)", "ManagerFaces/fill-yellow")), in: Circle())
    } else if let face {
      Image(Self.held("ManagerFaces/\(face.character)-rest-\(face.color)", "ManagerFaces/ghost-rest-yellow"))
        .resizable().scaledToFit()
    } else {
      Image("HardHat").renderingMode(.template).foregroundStyle(.secondary)
    }
  }

  @ViewBuilder private func harness(_ harness: String?) -> some View {
    switch harness {
    case "anthropic": Image("ClaudeMark").resizable().scaledToFit()
    case "openai": Image("OpenAIMark").resizable().scaledToFit()
    case "cursor": Image("CursorMark").resizable().scaledToFit()
    case "google": Image("GeminiMark").resizable().scaledToFit()
    default: Image("HardHat").renderingMode(.template).foregroundStyle(.secondary)
    }
  }

  /// `name` where the catalog holds it, else `fallback`, since a newer app may name a face this build's catalog lacks.
  private static func held(_ name: String, _ fallback: String) -> String {
    UIImage(named: name) != nil || UIColor(named: name) != nil ? name : fallback
  }

  private static func statusSymbol(_ status: String?) -> String {
    switch status {
    case "backlog": "TaskStatusBacklog"
    case "in-progress": "TaskStatusInProgress"
    case "done": "TaskStatusDone"
    case "canceled": "TaskStatusCanceled"
    default: "TaskStatusTodo"
    }
  }

  private var composer: some View {
    VStack(alignment: .leading, spacing: 8) {
      if let note = model.note {
        Text(note).font(.footnote).foregroundStyle(Color("DangerText"))
      }
      if !model.pictures.isEmpty {
        ScrollView(.horizontal, showsIndicators: false) {
          HStack(spacing: 8) {
            ForEach(Array(model.pictures.enumerated()), id: \.element.id) { index, picture in
              thumbnail(picture, number: index + 1)
            }
          }
        }
      }
      TextField(Words.placeholder, text: $model.words, axis: .vertical)
        .lineLimit(1...6)
        .disabled(model.held)
        .accessibilityIdentifier(ShareTestId.field)
      HStack {
        if let to = model.toLabel {
          Text(to).font(.subheadline).lineLimit(1).accessibilityIdentifier(ShareTestId.to)
        }
        Spacer()
        Button {
          Task { await model.send() }
        } label: {
          Image(systemName: "arrow.up.circle.fill").font(.title)
        }
        .disabled(!model.sendable)
        .accessibilityLabel(Words.send)
      }
    }
    .padding(12)
    .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 20, style: .continuous))
    .padding(.horizontal, 12)
    .padding(.bottom, 8)
  }

  private func thumbnail(_ picture: SharedPictureFile, number: Int) -> some View {
    ZStack(alignment: .topTrailing) {
      Group {
        if let thumbnail = picture.thumbnail {
          Image(decorative: thumbnail, scale: 1).resizable().scaledToFill()
        } else {
          Color.secondary.opacity(0.2)
        }
      }
      .frame(width: thumbnailSide, height: thumbnailSide)
      .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
      .accessibilityLabel(Words.picture(number))
      if !model.held {
        Button {
          model.remove(picture)
        } label: {
          Image(systemName: "xmark").font(.caption2.weight(.semibold)).foregroundStyle(.white)
            .frame(width: 20, height: 20)
            .background(.black.opacity(0.6), in: Circle())
        }
        .buttonStyle(.plain)
        .padding(3)
        .accessibilityLabel(Words.remove)
      }
    }
  }
}

extension SharePage {
  /// The page's bar words, for the controller that stands the system's bar.
  static let barTitle = Words.title
  static let searchPrompt = Words.search
  static let closeLabel = Words.close
}
