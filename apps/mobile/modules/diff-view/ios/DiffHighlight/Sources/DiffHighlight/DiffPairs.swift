public enum DisplayRow: Equatable, Sendable {
  case single(Int)
  case pair(old: Int?, new: Int?)
}

public func displayRows(sides: [DiffLine.Side], notes: Set<Int> = [], split: Bool) -> [DisplayRow] {
  guard split else { return sides.indices.map { .single($0) } }

  var shown = [DisplayRow]()
  var removed = [Int]()
  var added = [Int]()
  var held = [DisplayRow]()
  var lastSide = DiffLine.Side.neither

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
