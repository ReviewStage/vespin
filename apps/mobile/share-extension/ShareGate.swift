import Darwin
import Foundation
import os

final class ShareGate {
  enum Phase: String {
    case controller = "controller loaded"
    case factory = "factory ready"
    case rootView = "root view made"
    case bundle = "bundle loaded"
    case firstFrame = "first frame"
    case settled
  }

  private let logger = Logger(subsystem: "dev.vespin.ios.share", category: "gate")
  private lazy var started = Self.processStart()
  private static let interval: TimeInterval = 0.25
  private static let settle: TimeInterval = 3
  private var timer: Timer?
  private var peak: UInt64 = 0
  private var measured = false
  private var drawnOnce = false
  private var ended = false

  func start() {
    sample()
    let timer = Timer(timeInterval: Self.interval, repeats: true) { [weak self] _ in self?.sample() }
    RunLoop.main.add(timer, forMode: .common)
    self.timer = timer
  }

  func drawn() {
    guard !drawnOnce else { return }
    drawnOnce = true
    if let started {
      let milliseconds = Int((Date().timeIntervalSince1970 - started) * 1000)
      logger.log("cold start \(milliseconds, privacy: .public) ms")
    }
    phase(.firstFrame)
    DispatchQueue.main.asyncAfter(deadline: .now() + Self.settle) { [weak self] in
      self?.phase(.settled)
      self?.logPeak(at: "settled")
    }
  }

  func phase(_ phase: Phase) {
    sample()
    guard let started, let now = Self.footprint() else { return }
    let milliseconds = Int((Date().timeIntervalSince1970 - started) * 1000)
    let megabytes = Double(now.current) / 1_048_576
    logger.log(
      "phase \(phase.rawValue, privacy: .public) at \(milliseconds, privacy: .public) ms, footprint \(megabytes, format: .fixed(precision: 1), privacy: .public) MB"
    )
  }

  func end() {
    guard !ended else { return }
    ended = true
    timer?.invalidate()
    timer = nil
    sample()
    logPeak(at: "end")
  }

  private func logPeak(at moment: String) {
    guard measured else {
      logger.log("peak footprint unmeasured at \(moment, privacy: .public)")
      return
    }
    let megabytes = Double(peak) / 1_048_576
    logger.log(
      "peak footprint \(megabytes, format: .fixed(precision: 1), privacy: .public) MB at \(moment, privacy: .public)"
    )
  }

  private func sample() {
    guard let now = Self.footprint() else { return }
    measured = true
    peak = max(peak, now.current, now.peak)
  }

  private static func footprint() -> (current: UInt64, peak: UInt64)? {
    var info = task_vm_info_data_t()
    var count = mach_msg_type_number_t(
      MemoryLayout<task_vm_info_data_t>.size / MemoryLayout<integer_t>.size)
    let result = withUnsafeMutablePointer(to: &info) {
      $0.withMemoryRebound(to: integer_t.self, capacity: Int(count)) {
        task_info(mach_task_self_, task_flavor_t(TASK_VM_INFO), $0, &count)
      }
    }
    guard result == KERN_SUCCESS else { return nil }
    return (info.phys_footprint, UInt64(max(0, info.ledger_phys_footprint_peak)))
  }

  private static func processStart() -> TimeInterval? {
    var process = kinfo_proc()
    var size = MemoryLayout<kinfo_proc>.stride
    var name: [Int32] = [CTL_KERN, KERN_PROC, KERN_PROC_PID, getpid()]
    guard sysctl(&name, u_int(name.count), &process, &size, nil, 0) == 0 else { return nil }
    let started = process.kp_proc.p_un.__p_starttime
    return TimeInterval(started.tv_sec) + TimeInterval(started.tv_usec) / 1_000_000
  }
}
