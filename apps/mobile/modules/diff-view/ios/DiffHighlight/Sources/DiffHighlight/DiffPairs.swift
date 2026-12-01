// DiffPairs.swift -- a diff's rows laid out for drawing: one row to a line in a unified diff, or the old side beside the new in a split one, each removed line paired with the added line in its place, as GitHub's split diff pairs them.
//
// A split diff stands a line of context on both halves, its old number on
// the left and its new on the right, and a run of removed lines beside the
// run of added lines that follows it, the first with the first, the shorter
// run's half left blank past its end. A row that is no line of either side,
// a hunk's header or a review thread's card, stands across both halves, and
// ends any run before it. Git's note ("\ No newline at end of file") marks
// the line above it rather than parting the run: inside a run it stands under
// the run's pairs, in the half of the line it marks, so a split diff still
// tells which side lacks the newline, as it does past a review thread's card
// standing between the line and its note; after a line of context it stands
// across both. Nothing here draws: a view lays out
// and draws each display row from the diff's own rows, by their places.

/// One row as it is drawn: a row of the diff across the whole width, or the old side's row beside the new side's, either half blank where none stands there.
public enum DisplayRow: Equatable, Sendable {
  case single(Int)
  case pair(old: Int?, new: Int?)
}

/// The diff's rows, each standing on the sides `sides` names, laid out unified, one display row to a row, or split; the rows `notes` names are git's notes.
public func displayRows(sides: [DiffLine.Side], notes: Set<Int> = [], split: Bool) -> [DisplayRow] {
  guard split else { return sides.indices.map { .single($0) } }

  var shown = [DisplayRow]()
  var removed = [Int]()
  var added = [Int]()
  var held = [DisplayRow]()
  // The side of the last line a run took, which a note after it marks, kept past a thread's card and let go at a line of context.
  var lastSide = DiffLine.Side.neither

  // Pairs the runs held so far, the first removed line beside the first added, stands the notes that fell in them under them, and lets them go.
  func flush() {
    for at in 0..<max(removed.count, added.count) {
      shown.append(.pair(old: at < removed.count ? removed[at] : nil, new: at < added.count ? added[at] : nil))
    }

    shown.append(contentsOf: held)
    removed.removeAll()
    added.removeAll()
    held.removeAll()
  }

  for (row, side) in sides.enumerated() {
    switch side {
    case .old:
      // Note that a removed line after added ones starts a run of its own, since it stands below them in the diff.
      if !added.isEmpty { flush() }
      removed.append(row)
      lastSide = .old
    case .new:
      added.append(row)
      lastSide = .new
    case .both:
      flush()
      shown.append(.pair(old: row, new: row))
      lastSide = .both
    case .neither where notes.contains(row) && !(removed.isEmpty && added.isEmpty):
      held.append(lastSide == .old ? .pair(old: row, new: nil) : .pair(old: nil, new: row))
    case .neither where notes.contains(row) && (lastSide == .old || lastSide == .new):
      shown.append(lastSide == .old ? .pair(old: row, new: nil) : .pair(old: nil, new: row))
    case .neither:
      flush()
      shown.append(.single(row))
    }
  }

  flush()

  return shown
}
