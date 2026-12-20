import UIKit

private let settleResponse: CFTimeInterval = 0.3
private let settleReach: CGFloat = 0.25
private let settleSpeed: CGFloat = 2

final class HeightMotion: NSObject {
  private let step: (CGFloat) -> Void
  private let settle: (CGFloat) -> Void
  private var link: CADisplayLink?
  private var from: CGFloat = 0
  private var speed: CGFloat = 0
  private var began: CFTimeInterval = 0
  private(set) var shown: CGFloat?
  private(set) var target: CGFloat?

  init(step: @escaping (CGFloat) -> Void, settle: @escaping (CGFloat) -> Void) {
    self.step = step
    self.settle = settle
  }

  var moving: Bool { link != nil }

  func jump(to height: CGFloat) {
    stop()
    shown = height
    target = height
    step(height)
    settle(height)
  }

  func move(to height: CGFloat) {
    guard let shown, !UIAccessibility.isReduceMotionEnabled else { return jump(to: height) }
    let now = CACurrentMediaTime()
    speed = link == nil ? 0 : velocity(at: now - began)
    from = shown
    began = now
    target = height
    MotionProbe.say("move from=\(String(format: "%.2f", from)) to=\(String(format: "%.2f", height)) running=\(link != nil)")
    guard link == nil else { return }
    let link = CADisplayLink(target: WeakTick(self), selector: #selector(WeakTick.tick))
    link.preferredFrameRateRange = CAFrameRateRange(minimum: 60, maximum: 120, preferred: 120)
    link.add(to: .main, forMode: .common)
    self.link = link
    if MotionProbe.stepNow {
      let first = target.map { $0 + offset(at: 1.0 / 60) } ?? height
      self.shown = first
      MotionProbe.say("step now \(String(format: "%.2f", first))")
      step(first)
    }
  }

  func stop() {
    link?.invalidate()
    link = nil
  }

  deinit {
    link?.invalidate()
  }

  private var omega: CGFloat { 2 * .pi / CGFloat(settleResponse) }

  private func offset(at time: CFTimeInterval) -> CGFloat {
    guard let target else { return 0 }
    let start = from - target
    let lean = speed + omega * start
    let t = CGFloat(time)
    return (start + lean * t) * exp(-omega * t)
  }

  private func velocity(at time: CFTimeInterval) -> CGFloat {
    guard let target else { return 0 }
    let start = from - target
    let lean = speed + omega * start
    let t = CGFloat(time)
    return (lean - omega * (start + lean * t)) * exp(-omega * t)
  }

  fileprivate func tick(_ link: CADisplayLink) {
    guard let target else { return stop() }
    let time = link.targetTimestamp - began
    MotionProbe.say("tick ts=\(String(format: "%.4f", link.timestamp)) target=\(String(format: "%.4f", link.targetTimestamp)) t=\(String(format: "%.4f", time))")
    let away = offset(at: time)
    if abs(away) < settleReach, abs(velocity(at: time)) < settleSpeed {
      stop()
      shown = target
      step(target)
      settle(target)
      return
    }
    let height = target + away
    shown = height
    step(height)
  }
}

private final class WeakTick: NSObject {
  weak var motion: HeightMotion?

  init(_ motion: HeightMotion) {
    self.motion = motion
  }

  @objc func tick(_ link: CADisplayLink) {
    guard let motion else { return link.invalidate() }
    motion.tick(link)
  }
}
