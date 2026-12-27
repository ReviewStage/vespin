import UIKit

private let settleResponse: CFTimeInterval = 0.3
private let settleReach: CGFloat = 0.25
private let settleSpeed: CGFloat = 2
private let landingCap: CFTimeInterval = 0.2

final class HeightMotion: NSObject {
  private let step: (CGFloat) -> Void
  private let settle: (CGFloat) -> Void
  private let seen: () -> CGFloat
  private var link: CADisplayLink?
  private var from: CGFloat = 0
  private var speed: CGFloat = 0
  private var began: CFTimeInterval = 0
  private var rest: CGFloat = 0
  private var landing = false
  private var heldTime: CFTimeInterval?
  private var heldSince: CFTimeInterval = 0
  private(set) var shown: CGFloat?
  private(set) var target: CGFloat?

  init(step: @escaping (CGFloat) -> Void, settle: @escaping (CGFloat) -> Void, seen: @escaping () -> CGFloat) {
    self.step = step
    self.settle = settle
    self.seen = seen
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
    heldTime = nil
    guard link == nil else { return }
    rest = seen()
    landing = true
    let link = CADisplayLink(target: WeakTick(self), selector: #selector(WeakTick.tick))
    link.preferredFrameRateRange = CAFrameRateRange(minimum: 60, maximum: 120, preferred: 120)
    link.add(to: .main, forMode: .common)
    self.link = link
  }

  func stop() {
    link?.invalidate()
    link = nil
    landing = false
    heldTime = nil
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

  private func springTime(at moment: CFTimeInterval) -> CFTimeInterval {
    let time = moment - began
    guard landing else { return time }
    guard let held = heldTime else {
      heldTime = time
      heldSince = moment
      return time
    }
    let firstStep = abs((target ?? rest) + offset(at: held) - rest)
    if firstStep < settleReach || abs(seen() - rest) >= settleReach || moment - heldSince >= landingCap {
      landing = false
      heldTime = nil
      return time
    }
    began = moment - held
    return held
  }

  fileprivate func tick(_ link: CADisplayLink) {
    guard let target else { return stop() }
    let time = springTime(at: link.targetTimestamp)
    let away = offset(at: time)
    if abs(away) < settleReach, abs(velocity(at: time)) < settleSpeed {
      stop()
      shown = target
      step(target)
      settle(target)
      return
    }
    let height = target + away
    guard height != shown else { return }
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
