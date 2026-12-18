import ExpoModulesCore
import ExpoUI
import SwiftUI

internal struct SparedMarksModifier: ViewModifier, Record {
  static let name = "vespinSparedMarks"

  @Field var drops: [Int] = []
  @Field var ends: [Bool] = []
  @Field var endGap: CGFloat = 0
  @Field var gap: CGFloat = 0
  @Field var bareGap: CGFloat = 0
  @Field var endInset: CGFloat = 0

  func body(content: Content) -> some View {
    SparedMarksLayout(
      drops: drops,
      ends: ends,
      endGap: endGap,
      gap: gap,
      bareGap: bareGap,
      endInset: endInset
    ) {
      Group(subviews: content) { subviews in
        ForEach(Array(subviews.enumerated()), id: \.element.id) { index, subview in
          subview
            .visualEffect { effect, proxy in
              effect.opacity(SparedPlace.isSpared(proxy) ? 0 : 1)
            }
            .accessibilityHidden(index < drops.count && drops[index] > 0)
        }
      }
    }
    .coordinateSpace(.named(SparedPlace.space))
  }
}

private enum SparedPlace {
  static let space = "vespinSparedMarks"
  static let shift: CGFloat = 100_000

  static func isSpared(_ proxy: GeometryProxy) -> Bool {
    proxy.frame(in: .named(space)).maxX < -shift / 2
  }
}

private struct SparedMarksLayout: Layout {
  let drops: [Int]
  let ends: [Bool]
  let endGap: CGFloat
  let gap: CGFloat
  let bareGap: CGFloat
  let endInset: CGFloat

  private func dropRank(_ index: Int) -> Int {
    index < drops.count ? drops[index] : 0
  }

  private func isEnd(_ index: Int) -> Bool {
    index < ends.count ? ends[index] : true
  }

  private func shows(_ index: Int, at level: Int) -> Bool {
    let rank = dropRank(index)
    return rank == 0 || rank > level
  }

  private var levels: [Int] {
    [0] + Set(drops.filter { $0 > 0 }).sorted()
  }

  private func rowWidth(at level: Int, sizes: [CGSize]) -> CGFloat {
    var after: CGFloat = 0
    var end: CGFloat = 0
    var endCount = 0
    for (index, size) in sizes.enumerated() where shows(index, at: level) {
      if isEnd(index) {
        end += size.width
        endCount += 1
      } else {
        after += size.width
      }
    }
    guard endCount > 0 else { return after + bareGap }
    return after + gap + end + endGap * CGFloat(endCount - 1) + endInset
  }

  private func fittedLevel(_ room: CGFloat?, sizes: [CGSize]) -> Int {
    let ranks = levels
    guard let room else { return ranks[0] }
    return ranks.first { rowWidth(at: $0, sizes: sizes) <= room } ?? ranks[ranks.count - 1]
  }

  private func idealSizes(_ subviews: Subviews) -> [CGSize] {
    subviews.map { $0.sizeThatFits(.unspecified) }
  }

  func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache _: inout ()) -> CGSize {
    let sizes = idealSizes(subviews)
    let level = fittedLevel(proposal.width, sizes: sizes)
    let fitted = rowWidth(at: level, sizes: sizes)
    let height = sizes.enumerated()
      .filter { shows($0.offset, at: level) }
      .map { $0.element.height }
      .max() ?? 0
    return CGSize(width: max(fitted, proposal.width ?? fitted), height: height)
  }

  func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache _: inout ()) {
    let sizes = idealSizes(subviews)
    let level = fittedLevel(proposal.width, sizes: sizes)
    let shown = sizes.indices.filter { shows($0, at: level) }
    let endShown = shown.filter { isEnd($0) }
    let endWidth = endShown.map { sizes[$0].width }.reduce(0, +)
      + endGap * CGFloat(max(endShown.count - 1, 0))

    var afterX = bounds.minX
    var endX = bounds.maxX - endInset - endWidth
    for index in subviews.indices {
      guard shows(index, at: level) else {
        subviews[index].place(
          at: CGPoint(x: bounds.minX - SparedPlace.shift, y: bounds.midY),
          anchor: .leading,
          proposal: .unspecified
        )
        continue
      }
      if isEnd(index) {
        subviews[index].place(at: CGPoint(x: endX, y: bounds.midY), anchor: .leading, proposal: .unspecified)
        endX += sizes[index].width + endGap
      } else {
        subviews[index].place(at: CGPoint(x: afterX, y: bounds.midY), anchor: .leading, proposal: .unspecified)
        afterX += sizes[index].width
      }
    }
  }
}
