import Foundation
import SwiftTreeSitter
import TreeSitterBash
import TreeSitterCSS
import TreeSitterGo
import TreeSitterHTML
import TreeSitterJavaScript
import TreeSitterJSON
import TreeSitterMarkdown
import TreeSitterPython
import TreeSitterRust
import TreeSitterSwift
import TreeSitterTSX
import TreeSitterTypeScript
import TreeSitterYAML

public enum DiffLanguage: String, CaseIterable, Sendable {
  case bash, css, go, html, javascript, json, markdown, python, rust, swift, tsx, typescript, yaml

  public init?(path: String) {
    let name = (path as NSString).lastPathComponent.lowercased()
    let ext = (name as NSString).pathExtension

    guard let language = DiffLanguage.byExtension[ext] else { return nil }
    self = language
  }

  private static let byExtension: [String: DiffLanguage] = [
    "sh": .bash, "bash": .bash, "zsh": .bash,
    "css": .css,
    "go": .go,
    "html": .html, "htm": .html,
    "js": .javascript, "mjs": .javascript, "cjs": .javascript, "jsx": .javascript,
    "json": .json,
    "md": .markdown, "markdown": .markdown,
    "py": .python,
    "rs": .rust,
    "swift": .swift,
    "tsx": .tsx,
    "ts": .typescript, "mts": .typescript, "cts": .typescript,
    "yml": .yaml, "yaml": .yaml,
  ]

  var grammar: Language {
    switch self {
    case .bash: return Language(language: tree_sitter_bash())
    case .css: return Language(language: tree_sitter_css())
    case .go: return Language(language: tree_sitter_go())
    case .html: return Language(language: tree_sitter_html())
    case .javascript: return Language(language: tree_sitter_javascript())
    case .json: return Language(language: tree_sitter_json())
    case .markdown: return Language(language: tree_sitter_markdown())
    case .python: return Language(language: tree_sitter_python())
    case .rust: return Language(language: tree_sitter_rust())
    case .swift: return Language(language: tree_sitter_swift())
    case .tsx: return Language(language: tree_sitter_tsx())
    case .typescript: return Language(language: tree_sitter_typescript())
    case .yaml: return Language(language: tree_sitter_yaml())
    }
  }

  var queryFiles: [String] {
    switch self {
    case .javascript: return ["javascript", "jsx"]
    case .typescript: return ["javascript", "typescript"]
    case .tsx: return ["javascript", "jsx", "typescript"]
    default: return [rawValue]
    }
  }
}

public enum SyntaxStyle: UInt8, CaseIterable, Sendable {
  case keyword, string, comment, function, type, constant, property, tag, heading

  public init?(capture name: String) {
    let parts = name.split(separator: ".")

    guard let first = parts.first else { return nil }

    switch first {
    case "keyword", "conditional", "repeat", "include", "exception", "storageclass":
      self = .keyword
    case "string", "character", "escape":
      self = .string
    case "comment":
      self = .comment
    case "function", "method", "constructor":
      self = .function
    case "type":
      self = parts.count > 1 && parts[1] == "builtin" ? .keyword : .type
    case "number", "boolean", "constant", "float":
      self = .constant
    case "property", "attribute", "field":
      self = .property
    case "tag":
      self = .tag
    case "text", "markup":
      guard let second = parts.dropFirst().first else { return nil }

      switch second {
      case "title", "heading": self = .heading
      case "literal", "raw", "uri", "link": self = .string
      default: return nil
      }
    case "variable":
      guard parts.count > 1, parts[1] == "builtin" else { return nil }
      self = .constant
    default:
      return nil
    }
  }
}

public struct ColorRun: Equatable, Sendable {
  public let start: Int
  public let length: Int
  public let style: SyntaxStyle

  public init(start: Int, length: Int, style: SyntaxStyle) {
    self.start = start
    self.length = length
    self.style = style
  }
}

public struct DiffLine: Sendable {
  public enum Side: Sendable { case old, new, both, neither }

  public let text: String
  public let side: Side

  public init(text: String, side: Side) {
    self.text = text
    self.side = side
  }
}

public final class DiffHighlighter: @unchecked Sendable {
  private let queryText: (String) -> String?
  private var queries: [DiffLanguage: Query] = [:]
  private let lock = NSLock()

  public init(queryText: @escaping (String) -> String?) {
    self.queryText = queryText
  }

  public func runs(for lines: [DiffLine], in language: DiffLanguage) -> [[ColorRun]] {
    var runs = [[ColorRun]](repeating: [], count: lines.count)

    guard let query = query(for: language) else { return runs }

    let old = lines.indices.filter { lines[$0].side == .old || lines[$0].side == .both }
    let new = lines.indices.filter { lines[$0].side == .new || lines[$0].side == .both }

    if old.contains(where: { lines[$0].side == .old }) {
      for (row, rowRuns) in colorSide(old.map { lines[$0].text }, language: language, query: query)
      where lines[old[row]].side == .old {
        runs[old[row]] = rowRuns
      }
    }

    if !new.isEmpty {
      for (row, rowRuns) in colorSide(new.map { lines[$0].text }, language: language, query: query) {
        runs[new[row]] = rowRuns
      }
    }

    return runs
  }

  public func runs(for code: String, in language: DiffLanguage) -> [ColorRun] {
    let texts = code.components(separatedBy: "\n")
    let colored = runs(for: texts.map { DiffLine(text: $0, side: .new) }, in: language)
    var start = 0

    return zip(texts, colored).flatMap { text, lineRuns in
      defer { start += text.utf16.count + 1 }

      return lineRuns.map { ColorRun(start: start + $0.start, length: $0.length, style: $0.style) }
    }
  }

  private func query(for language: DiffLanguage) -> Query? {
    lock.lock()
    defer { lock.unlock() }

    if let held = queries[language] { return held }

    let text = language.queryFiles.compactMap(queryText).joined(separator: "\n")

    guard !text.isEmpty, let compiled = try? Query(language: language.grammar, data: Data(text.utf8)) else {
      return nil
    }

    queries[language] = compiled

    return compiled
  }

  private func colorSide(_ texts: [String], language: DiffLanguage, query: Query) -> [(Int, [ColorRun])] {
    var starts = [Int]()
    starts.reserveCapacity(texts.count)
    var length = 0

    for text in texts {
      starts.append(length)
      length += text.utf16.count + 1
    }

    let source = texts.joined(separator: "\n")
    let parser = Parser()

    guard (try? parser.setLanguage(language.grammar)) != nil, let tree = parser.parse(source) else { return [] }

    let highlights = query.execute(in: tree).resolve(with: Predicate.Context(string: source)).highlights()
    var styles = [UInt8](repeating: UInt8.max, count: max(source.utf16.count, 0))
    var paintedBy = [Int](repeating: Int.max, count: styles.count)

    for named in highlights {
      let lower = max(named.range.location, 0)
      let upper = min(named.range.location + named.range.length, styles.count)

      guard lower < upper else { continue }
      let length = upper - lower

      if let style = SyntaxStyle(capture: named.name) {
        for unit in lower..<upper {
          styles[unit] = style.rawValue
          paintedBy[unit] = length
        }
      } else {
        let embedded = named.name.hasPrefix("embedded")

        for unit in lower..<upper where paintedBy[unit] > length || (embedded && paintedBy[unit] == length) {
          styles[unit] = UInt8.max
          paintedBy[unit] = length
        }
      }
    }

    return texts.indices.map { row in (row, runsOf(styles, from: starts[row], length: texts[row].utf16.count)) }
  }

  private func runsOf(_ styles: [UInt8], from start: Int, length: Int) -> [ColorRun] {
    var runs = [ColorRun]()
    var at = 0

    while at < length {
      let style = styles[start + at]
      var end = at + 1
      while end < length, styles[start + end] == style { end += 1 }

      if let kind = SyntaxStyle(rawValue: style) { runs.append(ColorRun(start: at, length: end - at, style: kind)) }
      at = end
    }

    return runs
  }
}

#if SWIFT_PACKAGE
  extension DiffHighlighter {
    public static func packaged() -> DiffHighlighter {
      DiffHighlighter { name in
        Bundle.module.url(forResource: name, withExtension: "scm", subdirectory: "queries")
          .flatMap { try? String(contentsOf: $0, encoding: .utf8) }
      }
    }
  }
#endif
