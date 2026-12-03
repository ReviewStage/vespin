// RowTime.swift -- a row's age said and moved on natively, in `@repo/features/time-format`'s words, so no row draws again in JavaScript as the minute turns: the words themselves (`SinceWords`), a row's time standing in a `Text`'s place (`RowTimeModifier`), and the moments among a preview's words, said as its menu opens (`PreviewWords`, which `RowMenu.swift` reads).
//
// Note that every word here is `time-format.ts`'s, line for line, counted in
// whole milliseconds as JavaScript counts them, so a row says natively just
// what it said when JavaScript drew it, and what the panel's rows say. A
// change to those words changes both.

import ExpoModulesCore
import ExpoUI
import SwiftUI
import UIKit

/// How long ago a moment was, in the words `time-format.ts` says it in.
enum SinceWords {
  private static let minute: Int64 = 60_000
  private static let hour = 60 * minute
  private static let day = 24 * hour
  private static let week = 7 * day

  /// How old a moment may be and still be counted in weeks; an older one is named by its date (`WEEKS_COUNTED`).
  private static let weeksCounted = 5 * week

  /// The spans a row counts in, longest first, each with its letter (`SINCE_UNITS`).
  private static let units: [(span: Int64, letter: String)] = [
    (week, "w"), (day, "d"), (hour, "h"), (minute, "m"),
  ]

  /// The spans an age is heard in, longest first, each with its word in the singular (`HEARD_UNITS`).
  private static let heardUnits: [(span: Int64, word: String)] = [
    (week, "week"), (day, "day"), (hour, "hour"), (minute, "minute"),
  ]

  /// What a row says inside a minute (`NOW_WORD`).
  private static let nowWord = "now"

  /// What a line says after a count of how long ago (`AGO_WORD`).
  private static let agoWord = " ago"

  /// How many days a run goes before its length counts days rather than hours (`DAYS_COUNTED_PAST`).
  private static let daysCountedPast: Int64 = 2

  /// The Gregorian calendar in the phone's own zone, which `Intl.DateTimeFormat("en-US")` reads every date in, whatever calendar the reader chose, so a year is the same year JavaScript says; the zone follows the phone's as it changes, such as on a flight.
  private static let gregorian: Calendar = {
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = TimeZone.autoupdatingCurrent
    return calendar
  }()

  /// A date as a row names it, in US English in the phone's own zone, as `Intl.DateTimeFormat("en-US")` names it (`DAY_OF_YEAR`, `DAY_WITH_YEAR`).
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

  /// A moment in epoch milliseconds, as JavaScript holds it.
  static func milliseconds(_ date: Date) -> Int64 {
    Int64((date.timeIntervalSince1970 * 1000).rounded(.down))
  }

  private static func date(_ at: Int64) -> Date {
    Date(timeIntervalSince1970: TimeInterval(at) / 1000)
  }

  /// A date as a row names it, with its year only where it is not `now`'s (`dateText`).
  private static func dateWords(_ at: Int64, now: Int64) -> String {
    let sameYear = gregorian.component(.year, from: date(at)) == gregorian.component(.year, from: date(now))
    return (sameYear ? dayOfYear : dayWithYear).string(from: date(at))
  }

  /// How long ago as a count and its letter: nothing under a minute, or once it is old enough to be named by its date (`sinceCount`).
  private static func count(_ elapsed: Int64) -> String? {
    guard elapsed < weeksCounted, let unit = units.first(where: { elapsed >= $0.span }) else { return nil }
    return "\(elapsed / unit.span)\(unit.letter)"
  }

  /// How long ago `at` was, in a row's few letters: "now", "5m", "3h", "2d", "3w", and past four weeks the date (`sinceText`).
  static func since(_ at: Int64, now: Int64) -> String {
    let elapsed = max(0, now - at)
    if elapsed >= weeksCounted { return dateWords(at, now: now) }
    return count(elapsed) ?? nowWord
  }

  /// How long ago `at` was, as a line says it in words: "now", "5m ago", and past four weeks the date (`agoText`).
  static func ago(_ at: Int64, now: Int64) -> String {
    guard let counted = count(max(0, now - at)) else { return since(at, now: now) }
    return counted + agoWord
  }

  /// How long ago `at` was, as VoiceOver hears a row's few letters: "3 hours ago", "1 minute ago" (`sinceHeard`).
  static func heard(_ at: Int64, now: Int64) -> String {
    let elapsed = max(0, now - at)
    if elapsed >= weeksCounted { return since(at, now: now) }
    guard let unit = heardUnits.first(where: { elapsed >= $0.span }) else { return nowWord }
    let counted = elapsed / unit.span
    return "\(counted) \(unit.word)\(counted == 1 ? "" : "s")\(agoWord)"
  }

  /// How long a run has gone since `at`: "42s", "1m 12s", "1h 3m", "21d 9h", a zero second unit left out (`workingTime`).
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

// MARK: - A row's time

/// A row's time in the place of the `Text` it stands on (`rowTime` in `interactions.ts`): "5m", heard as "5 minutes ago", said again as each minute after its moment passes, by SwiftUI's own timeline, and as the app comes back to the front, the text's own font, inks and figures around it.
///
/// Note that it draws its words in the text's place rather than over it,
/// because its words' width moves as they do ("now", "12m"), and a row's
/// title cuts short against the time's whole width.
internal struct RowTimeModifier: ViewModifier, Record {
  static let name = "vespinRowTime"

  /// The moment the row says its age from, in epoch milliseconds.
  @Field var at: Double = 0

  func body(content: Content) -> some View {
    RowTimeWords(at: Int64(at))
  }
}

/// The moments a row's age moves on: now, then just past each whole minute after `at`, when "5m" becomes "6m".
///
/// Note that it counts from the row's own moment rather than the clock's
/// minute, because an age turns at `at` plus whole minutes, and a draw at
/// each minute's start would say it up to 59 seconds late. Each moment
/// stands a quarter second past the turn, so a draw a hair early, or a
/// millisecond lost to rounding, never says the minute before.
private struct AgeSchedule: TimelineSchedule {
  let at: Date

  /// How far past an age's turn its draw stands.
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

/// A row's age, said again as each minute after its moment passes, and as the app comes back to the front.
private struct RowTimeWords: View {
  let at: Int64

  /// When the app last came back to the front, read only so a return draws the age again at once, since iOS holds a timeline while the app is away; the age is always said from the clock as it reads now, so a clock set back is followed.
  @State private var woke = Date()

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

// MARK: - A preview's moments

/// What a preview's text says (`PreviewWords` in `row-preview-model.ts`): its words, or the pieces of a line among which a moment stands, said from the moment the preview is read and joined, since a row hands its tree over only as it draws.
struct PreviewWords: Decodable {
  /// A piece of a line: words as they stand, or a moment and how it is said (`PREVIEW_TIME`).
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

  /// The words as they stand at `now`.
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
