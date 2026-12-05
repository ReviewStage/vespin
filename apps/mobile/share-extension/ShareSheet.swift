import SwiftUI
import UIKit

private enum Words {
  static let title = "Message Chief of Staff"
  static let placeholder = "What should your Chief of Staff do?"
  static let send = "Send"
  static let cancel = "Cancel"
  static let done = "Done"
  static let sending = "Sending…"
  static let sent = "Sent. Your Chief of Staff's reply will be in its chat in Vespin."
  static let kept = "Open Vespin to send it. Your Chief of Staff's chat opens with this draft."
  static let notKept = "This draft couldn't be saved. Try again, or copy it into Vespin."
  static let signedOut = "Open Vespin and sign in to message your Chief of Staff from here."
  static func to(_ workspace: String) -> String { "To your Chief of Staff in \(workspace)." }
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
    case drafting, sending, sent, kept, notKept

    var settled: Bool { self == .sent || self == .kept }
  }

  let snapshot: ShareSnapshot?
  @Published var prompt = ""
  @Published var pictures: [SharedPicture] = []
  @Published var leftOut = 0
  @Published var reading = true
  let clientKey = UUID().uuidString
  @Published private(set) var standing = Standing.drafting

  init(snapshot: ShareSnapshot?) {
    self.snapshot = snapshot
  }

  var words: String { prompt.trimmingCharacters(in: .whitespacesAndNewlines) }

  var drafted: Bool { !words.isEmpty || !pictures.isEmpty }

  func remove(_ picture: SharedPicture) {
    guard standing == .drafting else { return }
    pictures.removeAll { $0.id == picture.id }
  }

  func send() async {
    guard let snapshot, drafted, standing != .sending else { return }
    let draft = ShareDraft(accountId: snapshot.accountId, prompt: words, pictures: pictures)
    if let chief = snapshot.chief, let service = snapshot.service, let token = ShareToken.read() {
      standing = .sending
      if await ShareSend.send(draft, to: chief, service: service, token: token, clientKey: clientKey) {
        standing = .sent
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
        .disabled(model.reading || model.standing == .sending || model.standing.settled)
    } footer: {
      switch model.standing {
      case .drafting:
        if let chief = snapshot.chief { Text(Words.to(chief.workspaceName)) }
      case .sending: Text(Words.sending)
      case .sent: Text(Words.sent)
      case .kept: Text(Words.kept)
      case .notKept: Text(Words.notKept).foregroundStyle(Color("DangerText"))
      }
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
          .disabled(model.standing == .sending)
      }
      ToolbarItem(placement: .confirmationAction) {
        Button(Words.send) { Task { await model.send() } }
          .tint(Color("AccentColor"))
          .disabled(
            model.snapshot == nil || model.reading || model.standing == .sending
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
