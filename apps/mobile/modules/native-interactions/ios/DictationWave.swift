import ExpoModulesCore
import ExpoUI
import SwiftUI
import UIKit

internal struct DictationWaveModifier: ViewModifier, Record {
  static let name = "vespinDictationWave"

  @Field var level: Double = 0
  @Field var active: Bool = true
  @Field var barWidth: Double = 2
  @Field var barGap: Double = 2
  @Field var restRatio: Double = 0.08

  func body(content: Content) -> some View {
    DictationWaveView(
      level: level,
      active: active,
      barWidth: CGFloat(max(1, barWidth)),
      barGap: CGFloat(max(0, barGap)),
      restRatio: CGFloat(min(1, max(0, restRatio)))
    )
  }
}

private final class WaveBuffer {
  static let capacity = 256
  static let barsPerSecond: CGFloat = 12
  static let attackTau: Double = 0.035
  static let releaseTau: Double = 0.11
  static let maxStepSeconds: Double = 0.1

  var targetLevel: Double = 0
  private(set) var displayLevel: Double = 0
  private var bars: [CGFloat] = Array(repeating: 0, count: capacity)
  private var head: Int = 0
  private(set) var scrollOffset: CGFloat = 0
  private var lastTimestamp: TimeInterval?

  func pause() {
    lastTimestamp = nil
  }

  func advance(to timestamp: TimeInterval, pitch: CGFloat) {
    guard pitch > 0 else { return }
    guard let last = lastTimestamp else {
      lastTimestamp = timestamp
      return
    }
    lastTimestamp = timestamp

    let dt = min(max(0, timestamp - last), Self.maxStepSeconds)
    guard dt > 0 else { return }

    let tau = targetLevel > displayLevel ? Self.attackTau : Self.releaseTau
    let alpha = 1 - exp(-dt / tau)
    displayLevel += (targetLevel - displayLevel) * alpha

    scrollOffset += CGFloat(dt) * Self.barsPerSecond * pitch
    while scrollOffset >= pitch {
      scrollOffset -= pitch
      head = (head + 1) % Self.capacity
      bars[head] = CGFloat(displayLevel)
    }
  }

  func committedLevel(at distanceFromNewest: Int) -> CGFloat {
    guard distanceFromNewest >= 0, distanceFromNewest < Self.capacity else { return 0 }
    let index = (head - distanceFromNewest + Self.capacity) % Self.capacity
    return bars[index]
  }
}

private struct WaveSchedule: TimelineSchedule {
  static let frameSeconds: TimeInterval = 1.0 / 60.0

  func entries(from start: Date, mode: TimelineScheduleMode) -> AnyIterator<Date> {
    var tick = (start.timeIntervalSinceReferenceDate / Self.frameSeconds).rounded(.down)
    let once = mode == .lowFrequency
    var given = false
    return AnyIterator {
      if once && given { return nil }
      given = true
      defer { tick += 1 }
      return Date(timeIntervalSinceReferenceDate: tick * Self.frameSeconds)
    }
  }
}

private struct WaveCanvas: View {
  let date: Date
  let buffer: WaveBuffer
  let barWidth: CGFloat
  let barGap: CGFloat
  let restRatio: CGFloat
  let reduceMotion: Bool

  var body: some View {
    let _ = date
    let pitch = barWidth + barGap
    Canvas { canvas, size in
      guard size.width > 0, size.height > 0, pitch > 0 else { return }

      let fadeWidth = min(16, size.width * 0.15)
      let corner = barWidth / 2

      if reduceMotion {
        let count = Int(ceil(size.width / pitch))
        let barHeight = max(barWidth, restRatio * size.height)
        let y = (size.height - barHeight) / 2
        for i in 0..<count {
          let x = size.width - barWidth - CGFloat(i) * pitch
          if x + barWidth < 0 { break }
          let rect = CGRect(x: x, y: y, width: barWidth, height: barHeight)
          canvas.fill(Path(roundedRect: rect, cornerRadius: corner), with: .foreground)
        }
        return
      }

      let offset = buffer.scrollOffset
      let liveX = size.width - barWidth - offset
      let liveHeight = max(barWidth, max(restRatio, CGFloat(buffer.displayLevel)) * size.height)
      let liveRect = CGRect(
        x: liveX,
        y: (size.height - liveHeight) / 2,
        width: barWidth,
        height: liveHeight
      )
      var liveLayer = canvas
      liveLayer.opacity = Double(min(1, max(0.25, offset / pitch)))
      liveLayer.fill(Path(roundedRect: liveRect, cornerRadius: corner), with: .foreground)

      let visibleCount = Int(ceil(size.width / pitch)) + 2
      for i in 0..<visibleCount {
        let x = size.width - barWidth - CGFloat(i + 1) * pitch - offset
        if x + barWidth < 0 { break }

        let barLevel = buffer.committedLevel(at: i)
        let barHeight = max(barWidth, max(restRatio, barLevel) * size.height)
        let rect = CGRect(
          x: x,
          y: (size.height - barHeight) / 2,
          width: barWidth,
          height: barHeight
        )

        if fadeWidth > 0 && x < fadeWidth {
          var edge = canvas
          edge.opacity = Double(max(0, (x + barWidth) / fadeWidth))
          edge.fill(Path(roundedRect: rect, cornerRadius: corner), with: .foreground)
        } else {
          canvas.fill(Path(roundedRect: rect, cornerRadius: corner), with: .foreground)
        }
      }
    }
  }
}

private struct DictationWaveView: View {
  let level: Double
  let active: Bool
  let barWidth: CGFloat
  let barGap: CGFloat
  let restRatio: CGFloat

  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @State private var buffer = WaveBuffer()
  @State private var shown = false
  @State private var foreground = true

  private var running: Bool {
    shown && foreground && active && !reduceMotion
  }

  var body: some View {
    let pitch = barWidth + barGap
    Group {
      if running {
        TimelineView(WaveSchedule()) { context in
          let _ = buffer.advance(to: context.date.timeIntervalSinceReferenceDate, pitch: pitch)
          WaveCanvas(
            date: context.date,
            buffer: buffer,
            barWidth: barWidth,
            barGap: barGap,
            restRatio: restRatio,
            reduceMotion: false
          )
        }
      } else {
        WaveCanvas(
          date: .distantPast,
          buffer: buffer,
          barWidth: barWidth,
          barGap: barGap,
          restRatio: restRatio,
          reduceMotion: reduceMotion
        )
      }
    }
    .allowsHitTesting(false)
    .onAppear {
      foreground = UIApplication.shared.applicationState == .active
      buffer.targetLevel = min(1, max(0, level))
      shown = true
    }
    .onDisappear {
      shown = false
      buffer.pause()
    }
    .onChange(of: level) { _, next in
      buffer.targetLevel = min(1, max(0, next))
    }
    .onChange(of: active) { _, now in
      if !now { buffer.pause() }
    }
    .onReceive(NotificationCenter.default.publisher(for: UIApplication.didBecomeActiveNotification)) { _ in
      foreground = true
    }
    .onReceive(NotificationCenter.default.publisher(for: UIApplication.willResignActiveNotification)) { _ in
      foreground = false
      buffer.pause()
    }
  }
}
