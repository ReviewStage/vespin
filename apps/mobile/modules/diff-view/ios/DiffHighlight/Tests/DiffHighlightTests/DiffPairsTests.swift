import XCTest

@testable import DiffHighlight

final class DiffPairsTests: XCTestCase {
  func testPairsRemovedRunsBesideTheAddedRunsAfterThem() {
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

  func testGitsNoteKeepsTheRunWholeAndStandsInTheHalfItMarks() {
    XCTAssertEqual(
      displayRows(sides: [.old, .neither, .new], notes: [1], split: true),
      [.pair(old: 0, new: 2), .pair(old: 1, new: nil)]
    )
    XCTAssertEqual(
      displayRows(sides: [.old, .new, .neither], notes: [2], split: true),
      [.pair(old: 0, new: 1), .pair(old: nil, new: 2)]
    )
    XCTAssertEqual(
      displayRows(sides: [.old, .new, .neither, .neither], notes: [3], split: true),
      [.pair(old: 0, new: 1), .single(2), .pair(old: nil, new: 3)]
    )
  }

  func testAUnifiedDiffDrawsARowToALine() {
    XCTAssertEqual(displayRows(sides: [.old, .new], split: false), [.single(0), .single(1)])
  }
}
