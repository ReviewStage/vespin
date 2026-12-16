import OSLog
import SwiftUI
import UIKit
import UserNotifications
import UserNotificationsUI

private let log = Logger(subsystem: "dev.vespin.ios.NotificationContent", category: "view")

struct PostBlock: Identifiable {
  enum Kind: Equatable {
    case paragraph
    case heading
    case item(String)
    case code
    case row(header: Bool)
  }

  let id: Int
  let kind: Kind
  let depth: Int
  let quoted: Bool
  var words: AttributedString
}

enum PostMarkdown {
  private static let cellBreak = AttributedString("  ·  ")

  static func blocks(_ markdown: String) -> [PostBlock] {
    let options = AttributedString.MarkdownParsingOptions(
      interpretedSyntax: .full, failurePolicy: .returnPartiallyParsedIfPossible)
    guard let parsed = try? AttributedString(markdown: markdown, options: options) else {
      return [PostBlock(id: 0, kind: .paragraph, depth: 0, quoted: false, words: AttributedString(markdown))]
    }
    var blocks: [PostBlock] = []
    var lastBlock: Int?
    var lastCell: Int?
    for run in parsed.runs {
      let components = run.presentationIntent?.components ?? []
      let cell = components.first { if case .tableCell = $0.kind { return true } else { return false } }?.identity
      let block = components.first { if case .tableCell = $0.kind { return false } else { return true } }?.identity
      let words = AttributedString(parsed[run.range])
      if let block, block == lastBlock, !blocks.isEmpty {
        if let cell, cell != lastCell { blocks[blocks.count - 1].words += cellBreak }
        blocks[blocks.count - 1].words += words
      } else {
        blocks.append(
          PostBlock(
            id: blocks.count, kind: kind(of: components),
            depth: components.filter { if case .listItem = $0.kind { return true } else { return false } }.count,
            quoted: components.contains { $0.kind == .blockQuote }, words: words))
      }
      lastBlock = block
      lastCell = cell
    }
    return blocks.filter { !$0.words.characters.isEmpty }.map { block in
      guard block.kind == .code else { return block }
      var code = block
      code.words = AttributedString(String(block.words.characters).trimmingCharacters(in: .newlines))
      return code
    }
  }

  private static func kind(of components: [PresentationIntent.IntentType]) -> PostBlock.Kind {
    for (place, component) in components.enumerated() {
      switch component.kind {
      case .header: return .heading
      case .codeBlock: return .code
      case .tableRow(let row): return .row(header: row == 0)
      case .tableHeaderRow: return .row(header: true)
      case .listItem(let ordinal):
        let ordered = components.dropFirst(place + 1).first {
          switch $0.kind {
          case .orderedList, .unorderedList: return true
          default: return false
          }
        }?.kind == .orderedList
        return .item(ordered ? "\(ordinal)." : "•")
      default: continue
      }
    }
    return .paragraph
  }
}

struct PostView: View {
  let title: String
  var subtitle = ""
  let blocks: [PostBlock]
  var fills = false

  var body: some View {
    if fills {
      post.frame(maxHeight: .infinity, alignment: .top)
    } else {
      post
    }
  }

  private var post: some View {
    VStack(alignment: .leading, spacing: 8) {
      if !title.isEmpty {
        Text(title).font(.headline).foregroundStyle(Color("Text"))
      }
      if !subtitle.isEmpty {
        Text(subtitle).font(.footnote).foregroundStyle(Color("TextMuted"))
      }
      ForEach(blocks) { BlockView(block: $0) }
    }
    .frame(maxWidth: .infinity, alignment: .leading)
    .padding(16)
    .tint(Color("Text"))
  }
}

struct BlockView: View {
  let block: PostBlock

  var body: some View {
    HStack(alignment: .firstTextBaseline, spacing: 8) {
      if block.quoted {
        Rectangle().fill(Color("Edge")).frame(width: 3)
      }
      if case .item(let mark) = block.kind {
        Text(mark).foregroundStyle(Color("TextMuted")).monospacedDigit()
      }
      words
    }
    .padding(.leading, CGFloat(max(block.depth - 1, 0)) * 16)
    .fixedSize(horizontal: false, vertical: true)
  }

  @ViewBuilder private var words: some View {
    switch block.kind {
    case .heading:
      Text(block.words).font(.subheadline.weight(.semibold)).foregroundStyle(Color("Text"))
    case .code:
      Text(block.words).font(.footnote.monospaced()).foregroundStyle(Color("Text"))
        .padding(8).frame(maxWidth: .infinity, alignment: .leading)
        .background(Color("Well"), in: RoundedRectangle(cornerRadius: 6))
    case .row(let header):
      Text(block.words).font(.subheadline.weight(header ? .semibold : .regular))
        .foregroundStyle(Color("Text"))
    default:
      Text(block.words).font(.subheadline)
        .foregroundStyle(block.quoted ? Color("TextMuted") : Color("Text"))
    }
  }
}

final class NotificationViewController: UIViewController, UNNotificationContentExtension {
  private static let decideCategory = "inbox-decide"

  private let host = UIHostingController(rootView: PostView(title: "", blocks: [], fills: true))
  private var shown = PostView(title: "", blocks: [])

  override func viewDidLoad() {
    super.viewDidLoad()
    view.backgroundColor = UIColor(named: "Ground")
    host.view.backgroundColor = .clear
    addChild(host)
    host.view.translatesAutoresizingMaskIntoConstraints = false
    view.addSubview(host.view)
    NSLayoutConstraint.activate([
      host.view.topAnchor.constraint(equalTo: view.topAnchor),
      host.view.leadingAnchor.constraint(equalTo: view.leadingAnchor),
      host.view.trailingAnchor.constraint(equalTo: view.trailingAnchor),
      host.view.bottomAnchor.constraint(equalTo: view.bottomAnchor),
    ])
    host.didMove(toParent: self)
    log.notice("loaded at \(self.view.bounds.width, privacy: .public)×\(self.view.bounds.height, privacy: .public)")
  }

  func didReceive(_ notification: UNNotification) {
    let content = notification.request.content
    shown = PostView(title: content.title, subtitle: content.subtitle, blocks: Self.blocks(of: content))
    log.notice(
      "received \(content.categoryIdentifier, privacy: .public) with \(self.shown.blocks.count, privacy: .public) blocks, markdown \(content.userInfo["markdown"] != nil, privacy: .public)"
    )
    host.rootView = PostView(
      title: shown.title,
      subtitle: shown.subtitle,
      blocks: shown.blocks,
      fills: true
    )
    if content.categoryIdentifier == Self.decideCategory,
      let options = content.userInfo["options"] as? [String], !options.isEmpty
    {
      let recommended = Set(content.userInfo["recommended"] as? [String] ?? [])
      extensionContext?.notificationActions = options.enumerated().map { place, label in
        let isRecommended = recommended.contains(label)
        let title = isRecommended ? "\(label) (Recommended)" : label
        let icon = isRecommended ? UNNotificationActionIcon(systemImageName: "star.fill") : nil
        return UNNotificationAction(
          identifier: String(place),
          title: title,
          options: [.foreground],
          icon: icon
        )
      }
    }
    fit()
  }

  private static func blocks(of content: UNNotificationContent) -> [PostBlock] {
    if let markdown = content.userInfo["markdown"] as? String {
      return PostMarkdown.blocks(markdown)
    }
    return [PostBlock(id: 0, kind: .paragraph, depth: 0, quoted: false, words: AttributedString(content.body))]
  }

  override func viewDidLayoutSubviews() {
    super.viewDidLayoutSubviews()
    fit()
  }

  private func fit() {
    let width = view.bounds.width
    guard width > 0 else { return }
    let measure = UIHostingController(rootView: shown)
    let height = measure.sizeThatFits(in: CGSize(width: width, height: .greatestFiniteMagnitude)).height
    guard abs(preferredContentSize.height - height) > 0.5 else { return }
    log.notice("fits \(self.shown.blocks.count, privacy: .public) blocks at \(width, privacy: .public)×\(height, privacy: .public)")
    preferredContentSize = CGSize(width: width, height: height)
  }
}
