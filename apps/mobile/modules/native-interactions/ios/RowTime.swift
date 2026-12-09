import ExpoModulesCore
import ExpoUI
import SwiftUI
import UIKit

enum SinceWords {
  private static let minute: Int64 = 60_000
  private static let hour = 60 * minute
  private static let day = 24 * hour
  private static let week = 7 * day

  private static let weeksCounted = 5 * week

  private static let units: [(span: Int64, letter: String)] = [
    (week, "w"), (day, "d"), (hour, "h"), (minute, "m"),
  ]

  private static let heardUnits: [(span: Int64, word: String)] = [
    (week, "week"), (day, "day"), (hour, "hour"), (minute, "minute"),
  ]

  private static let nowWord = "now"

  private static let agoWord = " ago"

  private static let daysCountedPast: Int64 = 2

  private static let gregorian: Calendar = {
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = TimeZone.autoupdatingCurrent
    return calendar
  }()

  private static let dayOfYear = dayFormat("MMM d")
  private static let dayWithYear = dayFormat("MMM d, yyyy")

  private static func dayFormat(_ format: String) -> DateFormatter {
    let formatter = DateFormatter()
    formatter.locale = Locale(identifier: "en_US_POSIX")
    formatter.calendar = gregorian
    formatter.timeZone = TimeZone.autoupdatingCurrent
    formatter.dateFormat = format
    return formatter
  }

  static func milliseconds(_ date: Date) -> Int64 {
    Int64((date.timeIntervalSince1970 * 1000).rounded(.down))
  }

  private static func date(_ at: Int64) -> Date {
    Date(timeIntervalSince1970: TimeInterval(at) / 1000)
  }

  private static func dateWords(_ at: Int64, now: Int64) -> String {
    let sameYear = gregorian.component(.year, from: date(at)) == gregorian.component(.year, from: date(now))
    return (sameYear ? dayOfYear : dayWithYear).string(from: date(at))
  }

  private static func count(_ elapsed: Int64) -> String? {
    guard elapsed < weeksCounted, let unit = units.first(where: { elapsed >= $0.span }) else { return nil }
    return "\(elapsed / unit.span)\(unit.letter)"
  }

  static func since(_ at: Int64, now: Int64) -> String {
    let elapsed = max(0, now - at)
    if elapsed >= weeksCounted { return dateWords(at, now: now) }
    return count(elapsed) ?? nowWord
  }

  static func ago(_ at: Int64, now: Int64) -> String {
    guard let counted = count(max(0, now - at)) else { return since(at, now: now) }
    return counted + agoWord
  }

  static func heard(_ at: Int64, now: Int64) -> String {
    let elapsed = max(0, now - at)
    if elapsed >= weeksCounted { return since(at, now: now) }
    guard let unit = heardUnits.first(where: { elapsed >= $0.span }) else { return nowWord }
    let counted = elapsed / unit.span
    return "\(counted) \(unit.word)\(counted == 1 ? "" : "s")\(agoWord)"
  }

  static func running(_ at: Int64, now: Int64) -> String {
    let seconds = max(0, now - at) / 1000
    if seconds < 60 { return "\(seconds)s" }
    let minutes = seconds / 60
    if minutes < 60 { return twoUnits(minutes, "m", seconds % 60, "s") }
    let hours = minutes / 60
    if hours < daysCountedPast * 24 { return twoUnits(hours, "h", minutes % 60, "m") }
    return twoUnits(hours / 24, "d", hours % 24, "h")
  }

  private static func twoUnits(_ large: Int64, _ largeUnit: String, _ small: Int64, _ smallUnit: String) -> String {
    small == 0 ? "\(large)\(largeUnit)" : "\(large)\(largeUnit) \(small)\(smallUnit)"
  }
}

internal struct RowTimeModifier: ViewModifier, Record {
  static let name = "vespinRowTime"

  @Field var at: Double = 0

  func body(content: Content) -> some View {
    RowTimeWords(at: Int64(at))
  }
}

private struct AgeSchedule: TimelineSchedule {
  let at: Date

  private static let past: TimeInterval = 0.25

  func entries(from start: Date, mode _: TimelineScheduleMode) -> AnyIterator<Date> {
    let minute: TimeInterval = 60
    let counted = (start.timeIntervalSince(at) / minute).rounded(.down)
    var next = at.addingTimeInterval(counted * minute + minute + Self.past)
    var first: Date? = start
    return AnyIterator {
      if let now = first {
        first = nil
        return now
      }
      defer { next = next.addingTimeInterval(minute) }
      return next
    }
  }
}

struct RowTimeWords: View {
  let at: Int64

  @State private var woke = Date()

  init(at: Int64) {
    self.at = at
  }

  var body: some View {
    TimelineView(AgeSchedule(at: Date(timeIntervalSince1970: TimeInterval(at) / 1000))) { _ in
      let _ = woke
      let now = SinceWords.milliseconds(Date())
      Text(SinceWords.since(at, now: now))
        .accessibilityLabel(SinceWords.heard(at, now: now))
    }
    .onReceive(NotificationCenter.default.publisher(for: UIApplication.didBecomeActiveNotification)) { _ in
      woke = Date()
    }
  }
}

struct PreviewWords: Decodable {
  private struct Piece: Decodable {
    let words: String?
    let time: String?
    let at: Double?
  }

  private let pieces: [Piece]

  init(from decoder: Decoder) throws {
    let words = try decoder.singleValueContainer()
    if let plain = try? words.decode(String.self) {
      pieces = [Piece(words: plain, time: nil, at: nil)]
    } else {
      pieces = try words.decode([Piece].self)
    }
  }

  func said(at now: Date) -> String {
    let moment = SinceWords.milliseconds(now)
    return pieces.map { piece in
      guard let time = piece.time, let at = piece.at.map({ Int64($0) }) else { return piece.words ?? "" }
      switch time {
      case "ago": return SinceWords.ago(at, now: moment)
      case "heard": return SinceWords.heard(at, now: moment)
      case "running": return SinceWords.running(at, now: moment)
      default: return SinceWords.since(at, now: moment)
      }
    }.joined()
  }
}
