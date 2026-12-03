// DiffPairsTests.swift -- a split diff pairs each removed line with the added line in its place, stands context on both halves, and runs a header or a thread's card across both.

import XCTest

@testable import DiffHighlight

final class DiffPairsTests: XCTestCase {
  // Note that the regression this catches is a split diff pairing a removed line with the wrong added one, or with a line of context.
  func testPairsRemovedRunsBesideTheAddedRunsAfterThem() {
    // A header, context, two removed, one added, a thread's card, then an added line alone.
    let sides: [DiffLine.Side] = [.neither, .both, .old, .old, .new, .neither, .new]

    XCTAssertEqual(
      displayRows(sides: sides, split: true),
      [
        .single(0),
        .pair(old: 1, new: 1),
        .pair(old: 2, new: 4),
        .pair(old: 3, new: nil),
        .single(5),
        .pair(old: nil, new: 6),
      ]
    )
  }

  // Note that the regression this catches is a removed line and its replacement parted by git's note on a missing newline, or the note standing where neither side can be told from the other.
  func testGitsNoteKeepsTheRunWholeAndStandsInTheHalfItMarks() {
    // A newline added at the file's end: the removed line lacked it.
    XCTAssertEqual(
      displayRows(sides: [.old, .neither, .new], notes: [1], split: true),
      [.pair(old: 0, new: 2), .pair(old: 1, new: nil)]
    )
    // A newline taken away: the added line lacks it.
    XCTAssertEqual(
      displayRows(sides: [.old, .new, .neither], notes: [2], split: true),
      [.pair(old: 0, new: 1), .pair(old: nil, new: 2)]
    )
    // The same, with a review thread's card on the added line standing before its note.
    XCTAssertEqual(
      displayRows(sides: [.old, .new, .neither, .neither], notes: [3], split: true),
      [.pair(old: 0, new: 1), .single(2), .pair(old: nil, new: 3)]
    )
  }

  func testAUnifiedDiffDrawsARowToALine() {
    XCTAssertEqual(displayRows(sides: [.old, .new], split: false), [.single(0), .single(1)])
  }
}
