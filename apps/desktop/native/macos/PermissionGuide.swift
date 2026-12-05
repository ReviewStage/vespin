import AppKit
import CoreGraphics
import Foundation

private let SYSTEM_SETTINGS_BUNDLE_ID = "com.apple.systempreferences"
private let NOTIFICATION_CENTER_BUNDLE_ID = "com.apple.notificationcenterui"
private let BANNER_WIDTHS: ClosedRange<CGFloat> = 200...640
private let BANNER_HEIGHTS: ClosedRange<CGFloat> = 40...320
private let WATCH_EVERY_SECONDS = 1.0 / 30.0
private let SYMBOL_INK = NSColor(white: 0.6, alpha: 1)

private struct SettingsWindow: Equatable {
    let frame: CGRect
    let front: Bool
    let pressed: Bool
}

private func write(_ line: [String: Any]) {
    guard let data = try? JSONSerialization.data(withJSONObject: line, options: [.sortedKeys]),
        let text = String(data: data, encoding: .utf8)
    else { return }
    FileHandle.standardOutput.write(Data((text + "\n").utf8))
}

private func settingsWindow() -> SettingsWindow? {
    guard
        let settings = NSRunningApplication.runningApplications(withBundleIdentifier: SYSTEM_SETTINGS_BUNDLE_ID).first,
        let listed = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID)
            as? [[String: Any]]
    else { return nil }
    let frames = listed.compactMap { window -> CGRect? in
        guard
            window[kCGWindowOwnerPID as String] as? pid_t == settings.processIdentifier,
            window[kCGWindowLayer as String] as? Int == 0,
            let bounds = window[kCGWindowBounds as String] as? NSDictionary
        else { return nil }
        return CGRect(dictionaryRepresentation: bounds)
    }
    guard let frame = frames.max(by: { $0.width * $0.height < $1.width * $1.height }) else { return nil }
    let front = NSWorkspace.shared.frontmostApplication?.processIdentifier == settings.processIdentifier
    return SettingsWindow(frame: frame, front: front, pressed: NSEvent.pressedMouseButtons & 1 != 0)
}

private struct Watched: Equatable {
    let settings: SettingsWindow?
    let banner: CGRect?
    let releases: Int
}

private func onScreenWindows() -> [[String: Any]] {
    CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID)
        as? [[String: Any]] ?? []
}

private func bannerFrame() -> CGRect? {
    guard
        let center = NSRunningApplication.runningApplications(withBundleIdentifier: NOTIFICATION_CENTER_BUNDLE_ID)
            .first
    else { return nil }
    let frames = onScreenWindows().compactMap { window -> CGRect? in
        guard
            window[kCGWindowOwnerPID as String] as? pid_t == center.processIdentifier,
            let layer = window[kCGWindowLayer as String] as? Int, layer > 0,
            let bounds = window[kCGWindowBounds as String] as? NSDictionary,
            let frame = CGRect(dictionaryRepresentation: bounds),
            BANNER_WIDTHS.contains(frame.width), BANNER_HEIGHTS.contains(frame.height)
        else { return nil }
        return frame
    }
    return frames.min(by: { $0.minY < $1.minY })
}

private func rectLine(_ rect: CGRect?) -> Any {
    guard let rect else { return NSNull() }
    return ["x": rect.minX, "y": rect.minY, "width": rect.width, "height": rect.height]
}

private func watchedLine(_ watched: Watched) -> [String: Any] {
    var line = settingsLine(watched.settings)
    line["banner"] = rectLine(watched.banner)
    line["releases"] = watched.releases
    return line
}

private func settingsLine(_ window: SettingsWindow?) -> [String: Any] {
    guard let window else { return ["kind": "settings", "window": NSNull()] }
    return [
        "kind": "settings",
        "window": [
            "x": window.frame.minX, "y": window.frame.minY,
            "width": window.frame.width, "height": window.frame.height, "front": window.front,
            "pressed": window.pressed,
        ],
    ]
}

private func symbolPng(_ name: String, edge: CGFloat) -> String? {
    let configuration = NSImage.SymbolConfiguration(pointSize: edge * 0.8, weight: .regular)
        .applying(NSImage.SymbolConfiguration(paletteColors: [SYMBOL_INK]))
    guard
        let symbol = NSImage(systemSymbolName: name, accessibilityDescription: nil)?
            .withSymbolConfiguration(configuration)
    else { return nil }
    let scale: CGFloat = 2
    let side = Int(edge * scale)
    guard
        let bitmap = NSBitmapImageRep(
            bitmapDataPlanes: nil, pixelsWide: side, pixelsHigh: side, bitsPerSample: 8, samplesPerPixel: 4,
            hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)
    else { return nil }
    bitmap.size = NSSize(width: edge, height: edge)
    NSGraphicsContext.saveGraphicsState()
    NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: bitmap)
    let size = symbol.size
    let fit = min(edge / size.width, edge / size.height)
    let drawn = NSSize(width: size.width * fit, height: size.height * fit)
    symbol.draw(in: NSRect(
        x: (edge - drawn.width) / 2, y: (edge - drawn.height) / 2, width: drawn.width, height: drawn.height))
    NSGraphicsContext.restoreGraphicsState()
    return bitmap.representation(using: .png, properties: [:])?.base64EncodedString()
}

private func symbolsLine(_ words: [Substring]) -> [String: Any] {
    guard let first = words.first, let edge = Double(first) else { return ["kind": "symbols", "symbols": [:]] }
    var symbols: [String: String] = [:]
    for name in words.dropFirst() {
        if let png = symbolPng(String(name), edge: CGFloat(edge)) { symbols[String(name)] = png }
    }
    return ["kind": "symbols", "symbols": symbols]
}

@MainActor
private final class Watch {
    private var timer: Timer?
    private var last: Watched?
    private var releases = 0
    private var releaseMonitor: Any?

    func start() {
        guard timer == nil else { return }
        releaseMonitor = NSEvent.addGlobalMonitorForEvents(matching: [.leftMouseUp]) { [weak self] _ in
            MainActor.assumeIsolated { self?.releases += 1 }
        }
        timer = Timer.scheduledTimer(withTimeInterval: WATCH_EVERY_SECONDS, repeats: true) { _ in
            MainActor.assumeIsolated { self.tick() }
        }
    }

    func stop() {
        timer?.invalidate()
        timer = nil
        last = nil
        if let releaseMonitor { NSEvent.removeMonitor(releaseMonitor) }
        releaseMonitor = nil
    }

    private func tick() {
        let now = Watched(settings: settingsWindow(), banner: bannerFrame(), releases: releases)
        if let last, last == now { return }
        last = now
        write(watchedLine(now))
    }
}

@MainActor
private func answer(_ line: String, watch: Watch) {
    let words = line.split(separator: " ")
    switch words.first {
    case "watch": watch.start()
    case "unwatch": watch.stop()
    case "symbols": write(symbolsLine(Array(words.dropFirst())))
    default: break
    }
}

private final class CommandBuffer: @unchecked Sendable {
    private var pending = ""
    private let lock = NSLock()

    func lines(adding data: Data) -> [String] {
        lock.lock()
        defer { lock.unlock() }
        pending += String(decoding: data, as: UTF8.self)
        var complete = pending.split(separator: "\n", omittingEmptySubsequences: false).map(String.init)
        pending = complete.removeLast()
        return complete.filter { !$0.isEmpty }
    }
}

@main
@MainActor
private struct PermissionGuideCommand {
    static func main() {
        let watch = Watch()
        let buffer = CommandBuffer()
        FileHandle.standardInput.readabilityHandler = { handle in
            let data = handle.availableData
            guard !data.isEmpty else {
                DispatchQueue.main.async { exit(0) }
                return
            }
            let lines = buffer.lines(adding: data)
            DispatchQueue.main.async { MainActor.assumeIsolated { lines.forEach { answer($0, watch: watch) } } }
        }
        NSApplication.shared.setActivationPolicy(.prohibited)
        RunLoop.main.run()
    }
}
