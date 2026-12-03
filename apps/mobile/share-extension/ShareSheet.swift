import SwiftUI
import UIKit

private enum Words {
  static let title = "New task"
  static let placeholder = "Describe the task"
  static let workspace = "Workspace"
  static let repository = "Repository"
  static let start = "Start"
  static let cancel = "Cancel"
  static let done = "Done"
  static let starting = "Starting…"
  static let started = "Started. It's in Tasks in Vespin."
  static let startedNoticed = "Started. Tap its notification to open it in Vespin."
  static let agentRefused = "The task is in Vespin, but its agent didn't start. Open it in Vespin to start one."
  static let agentRefusedNoticed = "The task is in Vespin, but its agent didn't start. Tap its notification to open it and start one."
  static let kept = "Open Vespin to start it. New task opens with this draft."
  static let notKept = "This draft couldn't be saved. Try again, or copy it into Vespin."
  static let signedOut = "Open Vespin and sign in to start tasks from here."
  static let leftOut = "Some pictures couldn't be attached."
  static let remove = "Remove picture"
  static func picture(_ number: Int) -> String { "Picture \(number)" }
}

private let thumbnailSide: CGFloat = 72

private struct BrandForm: ViewModifier {
  @Environment(\.colorScheme) private var scheme

  func body(content: Content) -> some View {
    content
      .scrollContentBackground(.hidden)
      .background(Color(scheme == .dark ? "Sidebar" : "ChipHover"))
  }
}

private struct RaisedRows: ViewModifier {
  func body(content: Content) -> some View {
    content.listRowBackground(Color("Raised"))
  }
}

@MainActor
final class ShareSheetModel: ObservableObject {
  enum Standing {
    case drafting, starting, started, agentRefused, kept, notKept

    var settled: Bool { self == .started || self == .agentRefused || self == .kept }
  }

  let snapshot: ShareSnapshot?
  @Published var prompt = ""
  @Published var workspaceId: String? {
    didSet { if workspaceId != oldValue { repository = workspace?.repositories.first } }
  }
  @Published var repository: String?
  @Published var pictures: [SharedPicture] = []
  @Published var leftOut = 0
  @Published var reading = true
  let idempotencyKey = UUID().uuidString
  @Published private(set) var standing = Standing.drafting
  @Published private(set) var started: StartedTask?
  @Published private(set) var noticed = false

  init(snapshot: ShareSnapshot?) {
    self.snapshot = snapshot
    let workspaces = snapshot?.workspaces ?? []
    let chosen = workspaces.first { $0.id == snapshot?.chosenWorkspaceId } ?? workspaces.first
    workspaceId = chosen?.id
    repository = chosen?.repositories.first
  }

  var workspace: ShareWorkspace? { snapshot?.workspaces.first { $0.id == workspaceId } }

  var words: String { prompt.trimmingCharacters(in: .whitespacesAndNewlines) }

  var drafted: Bool { !words.isEmpty || !pictures.isEmpty }

  func remove(_ picture: SharedPicture) {
    guard standing == .drafting else { return }
    pictures.removeAll { $0.id == picture.id }
  }

  func start() async {
    guard let snapshot, drafted, standing != .starting else { return }
    let draft = ShareDraft(
      accountId: snapshot.accountId, prompt: words, pictures: pictures, workspaceId: workspaceId,
      repository: repository)
    if let service = snapshot.service, let token = ShareToken.read() {
      standing = .starting
      if case .started(let task) = await ShareStart.start(
        draft, service: service, token: token, idempotencyKey: idempotencyKey)
      {
        noticed = await ShareNotice.post(task)
        started = task
        standing = task.agentRefused ? .agentRefused : .started
        return
      }
    }
    standing = AppGroupFiles.keep(draft) ? .kept : .notKept
  }
}

struct ShareSheet: View {
  @StateObject var model: ShareSheetModel
  let items: [NSExtensionItem]
  let finish: () -> Void
  let cancel: () -> Void

  init(
    model: ShareSheetModel, items: [NSExtensionItem], finish: @escaping () -> Void,
    cancel: @escaping () -> Void
  ) {
    _model = StateObject(wrappedValue: model)
    self.items = items
    self.finish = finish
    self.cancel = cancel
  }

  var body: some View {
    NavigationStack {
      Form {
        if let snapshot = model.snapshot {
          draft(snapshot).modifier(RaisedRows())
        } else {
          Section { Text(Words.signedOut).foregroundStyle(.secondary) }
            .modifier(RaisedRows())
        }
      }
      .modifier(BrandForm())
      .navigationTitle(Words.title)
      .navigationBarTitleDisplayMode(.inline)
      .toolbar { toolbar }
    }
    .tint(Color("Text"))
    .task {
      model.prompt = await SharedItems.words(of: items)
      let pictures = await SharedItems.pictures(of: items)
      model.pictures = pictures.kept
      model.leftOut = pictures.leftOut
      model.reading = false
    }
  }

  @ViewBuilder private func draft(_ snapshot: ShareSnapshot) -> some View {
    if let started = model.started {
      Section {
        Label {
          Text(started.name ?? model.words).lineLimit(3)
        } icon: {
          Image("CircleCheck").foregroundStyle(.secondary)
        }
      } footer: {
        Text(
          model.standing == .agentRefused
            ? (model.noticed ? Words.agentRefusedNoticed : Words.agentRefused)
            : (model.noticed ? Words.startedNoticed : Words.started))
      }
    } else {
      if !model.pictures.isEmpty || model.leftOut > 0 {
        Section {
          thumbnails
        } footer: {
          if model.leftOut > 0 { Text(Words.leftOut) }
        }
      }
      Section {
        TextField(Words.placeholder, text: $model.prompt, axis: .vertical)
          .lineLimit(4...12)
          .disabled(model.reading || model.standing == .starting || model.standing.settled)
      } footer: {
        switch model.standing {
        case .drafting, .started, .agentRefused: EmptyView()
        case .starting: Text(Words.starting)
        case .kept: Text(Words.kept)
        case .notKept: Text(Words.notKept).foregroundStyle(Color("DangerText"))
        }
      }
    }
    if !model.standing.settled {
      Section {
        if snapshot.workspaces.count > 1 {
          Picker(Words.workspace, selection: $model.workspaceId) {
            ForEach(snapshot.workspaces) { workspace in
              Text(workspace.name).tag(Optional(workspace.id))
            }
          }
        }
        if let repositories = model.workspace?.repositories, !repositories.isEmpty {
          Picker(Words.repository, selection: $model.repository) {
            ForEach(repositories, id: \.self) { repository in
              Text(repository).tag(Optional(repository))
            }
          }
        }
      }
      .disabled(model.standing == .starting)
    }
  }

  @ViewBuilder private var thumbnails: some View {
    ScrollView(.horizontal, showsIndicators: false) {
      HStack(spacing: 8) {
        ForEach(Array(model.pictures.enumerated()), id: \.element.id) { index, picture in
          thumbnail(picture, number: index + 1)
        }
      }
    }
  }

  private func thumbnail(_ picture: SharedPicture, number: Int) -> some View {
    ZStack(alignment: .topTrailing) {
      Group {
        if let preview = picture.preview {
          Image(uiImage: UIImage(cgImage: preview)).resizable().scaledToFill()
        } else {
          Color.secondary.opacity(0.2)
        }
      }
      .frame(width: thumbnailSide, height: thumbnailSide)
      .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
      .accessibilityLabel(Words.picture(number))
      if model.standing == .drafting {
        Button {
          model.remove(picture)
        } label: {
          Image("X")
            .font(.caption2.weight(.semibold))
            .foregroundStyle(.white)
            .frame(width: 22, height: 22)
            .background(.black.opacity(0.6), in: Circle())
        }
        .buttonStyle(.plain)
        .padding(4)
        .accessibilityLabel(Words.remove)
      }
    }
  }

  @ToolbarContentBuilder private var toolbar: some ToolbarContent {
    if !model.standing.settled {
      ToolbarItem(placement: .cancellationAction) {
        Button(Words.cancel, action: cancel)
          .disabled(model.standing == .starting)
      }
      ToolbarItem(placement: .confirmationAction) {
        Button(Words.start) { Task { await model.start() } }
          .tint(Color("AccentColor"))
          .disabled(
            model.snapshot == nil || model.reading || model.standing == .starting
              || !model.drafted)
      }
    } else {
      ToolbarItem(placement: .confirmationAction) {
        Button(Words.done, action: finish)
          .tint(Color("AccentColor"))
      }
    }
  }
}
