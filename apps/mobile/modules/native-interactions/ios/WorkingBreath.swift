import ExpoModulesCore
import ExpoUI
import SwiftUI
import UIKit

enum WorkingBreath {
  static let side: CGFloat = 16
  static let cell: CGFloat = 3
  static let pitch: CGFloat = 5
  static let inset = (side - (2 * pitch + cell)) / 2
  static let grid = 3
  static let frames = 16
  static let frameSeconds: TimeInterval = 0.1
  static let lag = 2
  static let restInk = 0.3

  static func ink(frame: Int, column: Int, row: Int) -> Double {
    let step = ((frame - (column + row) * lag) % frames + frames) % frames
    let phase = Double(step) / Double(frames)
    return restInk + (1 - restInk) * (1 - abs(1 - 2 * phase))
  }

  static func frame(at date: Date) -> Int {
    let tick = Int64((date.timeIntervalSinceReferenceDate / frameSeconds).rounded())
    return Int(tick % Int64(frames))
  }
}

internal struct WorkingBreathModifier: ViewModifier, Record {
  static let name = "vespinWorkingBreath"

  func body(content: Content) -> some View {
    WorkingBreathMark()
  }
}

private struct BreathSchedule: TimelineSchedule {
  func entries(from start: Date, mode: TimelineScheduleMode) -> AnyIterator<Date> {
    var tick = (start.timeIntervalSinceReferenceDate / WorkingBreath.frameSeconds).rounded(.down)
    let once = mode == .lowFrequency
    var given = false
    return AnyIterator {
      if once && given { return nil }
      given = true
      defer { tick += 1 }
      return Date(timeIntervalSinceReferenceDate: tick * WorkingBreath.frameSeconds)
    }
  }
}

struct WorkingBreathMark: View {
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @State private var shown = false
  @State private var active = true

  var body: some View {
    Group {
      if shown && active && !reduceMotion {
        TimelineView(BreathSchedule()) { context in
          BreathCells(frame: WorkingBreath.frame(at: context.date))
        }
      } else {
        BreathCells(frame: 0)
      }
    }
    .onAppear {
      active = UIApplication.shared.applicationState == .active
      shown = true
    }
    .onDisappear { shown = false }
    .onReceive(NotificationCenter.default.publisher(for: UIApplication.didBecomeActiveNotification)) { _ in
      active = true
    }
    .onReceive(NotificationCenter.default.publisher(for: UIApplication.willResignActiveNotification)) { _ in
      active = false
    }
  }
}

private struct BreathCells: View {
  let frame: Int

  var body: some View {
    Canvas { context, size in
      let scale = min(size.width, size.height) / WorkingBreath.side
      let cell = WorkingBreath.cell * scale
      for row in 0..<WorkingBreath.grid {
        for column in 0..<WorkingBreath.grid {
          let square = CGRect(
            x: (WorkingBreath.inset + CGFloat(column) * WorkingBreath.pitch) * scale,
            y: (WorkingBreath.inset + CGFloat(row) * WorkingBreath.pitch) * scale,
            width: cell,
            height: cell
          )
          var layer = context
          layer.opacity = WorkingBreath.ink(frame: frame, column: column, row: row)
          layer.fill(Path(roundedRect: square, cornerRadius: cell / 4), with: .foreground)
        }
      }
    }
  }
}
