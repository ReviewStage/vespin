import AppKit
import ApplicationServices
import CoreGraphics
import Foundation
import QuartzCore

private let SYSTEM_SETTINGS_BUNDLE_ID = "com.apple.systempreferences"
private let NOTIFICATION_CENTER_BUNDLE_ID = "com.apple.notificationcenterui"
private let BANNER_WIDTHS: ClosedRange<CGFloat> = 200...640
private let BANNER_HEIGHTS: ClosedRange<CGFloat> = 40...320
private let WATCH_EVERY_SECONDS = 1.0 / 30.0
private let SYMBOL_INK = NSColor(white: 0.6, alpha: 1)
private let SIDEBAR_OUTLINE_ID = "com.apple.settings.sidebar.collectionView"
private let LIST_READ_EVERY_TICKS = 30
private let LIST_SETTLED_TICKS = 3
private let AX_DEPTH = 9
private let GHOST_EDGE: CGFloat = 64
private let GHOST_LIFT: CGFloat = 72
private let GHOST_DRIFT: CGFloat = 12
private let GHOST_PERIOD: CFTimeInterval = 4.5
private let GHOST_ARC_STEPS = 24

private struct SettingsWindow: Equatable {
    let frame: CGRect
    let front: Bool
    let pressed: Bool
    let list: CGRect?
}

private func attribute(_ element: AXUIElement, _ name: String) -> AnyObject? {
    var value: AnyObject?
    return AXUIElementCopyAttributeValue(element, name as CFString, &value) == .success ? value : nil
}

private func axFrame(_ element: AXUIElement) -> CGRect? {
    guard
        let position = attribute(element, kAXPositionAttribute),
        let size = attribute(element, kAXSizeAttribute)
    else { return nil }
    var origin = CGPoint.zero
    var extent = CGSize.zero
    guard
        CFGetTypeID(position) == AXValueGetTypeID(), CFGetTypeID(size) == AXValueGetTypeID(),
        AXValueGetValue(position as! AXValue, .cgPoint, &origin),
        AXValueGetValue(size as! AXValue, .cgSize, &extent)
    else { return nil }
    return CGRect(origin: origin, size: extent)
}

private struct Scrolled {
    let area: CGRect
    let list: CGRect
}

private func listsIn(_ element: AXUIElement, area: CGRect?, depth: Int, into found: inout [Scrolled]) {
    guard depth < AX_DEPTH else { return }
    let role = attribute(element, kAXRoleAttribute) as? String
    let frame = axFrame(element)
    var holder = area
    if role == kAXScrollAreaRole, holder == nil { holder = frame }
    if role == kAXOutlineRole || role == kAXTableRole, let holder, let frame,
        attribute(element, "AXIdentifier") as? String != SIDEBAR_OUTLINE_ID
    {
        found.append(Scrolled(area: holder, list: frame))
        return
    }
    for child in attribute(element, kAXChildrenAttribute) as? [AXUIElement] ?? [] {
        listsIn(child, area: holder, depth: depth + 1, into: &found)
    }
}

private func settingsList(_ pid: pid_t) -> CGRect? {
    guard AXIsProcessTrusted(),
        let window = attribute(AXUIElementCreateApplication(pid), kAXMainWindowAttribute),
        CFGetTypeID(window) == AXUIElementGetTypeID()
    else { return nil }
    var found: [Scrolled] = []
    listsIn(window as! AXUIElement, area: nil, depth: 0, into: &found)
    let visible = found.map { $0.list.intersection($0.area) }.filter { !$0.isNull && $0.height > 0 }
    return visible.max(by: { $0.width * $0.height < $1.width * $1.height })
}

private func write(_ line: [String: Any]) {
    guard let data = try? JSONSerialization.data(withJSONObject: line, options: [.sortedKeys]),
        let text = String(data: data, encoding: .utf8)
    else { return }
    FileHandle.standardOutput.write(Data((text + "\n").utf8))
}

private func settingsRunning() -> Bool {
    !NSRunningApplication.runningApplications(withBundleIdentifier: SYSTEM_SETTINGS_BUNDLE_ID).isEmpty
}

private func settingsWindow(last: SettingsWindow?, listing: (CGRect) -> Bool) -> SettingsWindow? {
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
    let carried = last.flatMap { was in
        was.list?.offsetBy(dx: frame.minX - was.frame.minX, dy: frame.minY - was.frame.minY)
    }
    let list = listing(frame) ? settingsList(settings.processIdentifier) : carried
    return SettingsWindow(
        frame: frame, front: front, pressed: NSEvent.pressedMouseButtons & 1 != 0, list: list)
}

private struct Watched: Equatable {
    let settings: SettingsWindow?
    let running: Bool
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
    line["running"] = watched.running
    return line
}

private func settingsLine(_ window: SettingsWindow?) -> [String: Any] {
    guard let window else { return ["kind": "settings", "window": NSNull()] }
    return [
        "kind": "settings",
        "window": [
            "x": window.frame.minX, "y": window.frame.minY,
            "width": window.frame.width, "height": window.frame.height, "front": window.front,
            "pressed": window.pressed, "list": rectLine(window.list),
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

private func ownersLine(_ words: [Substring]) -> [String: Any] {
    let asked = Set(words.compactMap { Int($0) })
    var owners: [String: String] = [:]
    for window in onScreenWindows() {
        guard
            let number = window[kCGWindowNumber as String] as? Int, asked.contains(number),
            let pid = window[kCGWindowOwnerPID as String] as? pid_t
        else { continue }
        let owner = NSRunningApplication(processIdentifier: pid)?.localizedName
            ?? window[kCGWindowOwnerName as String] as? String
        if let owner, !owner.isEmpty { owners[String(number)] = owner }
    }
    return ["kind": "owners", "owners": owners]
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

    private var ticks = 0
    private var seenFrame: CGRect?
    private var listedFrame: CGRect?
    private var stillTicks = 0

    private func wantsList(_ frame: CGRect) -> Bool {
        if frame != seenFrame {
            seenFrame = frame
            stillTicks = 0
            return false
        }
        stillTicks += 1
        if frame != listedFrame, stillTicks >= LIST_SETTLED_TICKS {
            listedFrame = frame
            return true
        }
        return ticks % LIST_READ_EVERY_TICKS == 0
    }

    private func tick() {
        ticks += 1
        let settings = settingsWindow(last: last?.settings) { self.wantsList($0) }
        let now = Watched(settings: settings, running: settingsRunning(), banner: bannerFrame(), releases: releases)
        if let last, last == now { return }
        last = now
        write(watchedLine(now))
    }
}

private func eased(_ progress: CGFloat) -> CGFloat {
    progress < 0.5 ? 2 * progress * progress : 1 - pow(-2 * progress + 2, 2) / 2
}

private func ghostAnimation(from start: CGPoint, to end: CGPoint) -> CAAnimation {
    let lifted = CGPoint(x: (start.x + end.x) / 2, y: max(start.y, end.y) + GHOST_LIFT)
    let rested = CGPoint(x: end.x, y: end.y - GHOST_DRIFT)
    var points: [CGPoint] = [start, start]
    var times: [CGFloat] = [0, 0.05]
    for step in 1...GHOST_ARC_STEPS {
        let along = eased(CGFloat(step) / CGFloat(GHOST_ARC_STEPS))
        let rest = 1 - along
        points.append(CGPoint(
            x: rest * rest * start.x + 2 * rest * along * lifted.x + along * along * end.x,
            y: rest * rest * start.y + 2 * rest * along * lifted.y + along * along * end.y))
        times.append(0.05 + 0.25 * CGFloat(step) / CGFloat(GHOST_ARC_STEPS))
    }
    points.append(contentsOf: [rested, rested])
    times.append(contentsOf: [0.55, 1])

    let position = CAKeyframeAnimation(keyPath: "position")
    position.values = points.map { NSValue(point: $0) }
    position.keyTimes = times.map { NSNumber(value: Double($0)) }

    let fadeTimes: [NSNumber] = [0, 0.05, 0.30, 0.55, 0.65, 1]
    let opacity = CAKeyframeAnimation(keyPath: "opacity")
    opacity.values = [0, 0.9, 0.9, 0.85, 0, 0]
    opacity.keyTimes = fadeTimes
    let scale = CAKeyframeAnimation(keyPath: "transform.scale")
    scale.values = [0.9, 1.08, 1, 1, 1, 1]
    scale.keyTimes = fadeTimes

    let group = CAAnimationGroup()
    group.animations = [position, opacity, scale]
    group.duration = GHOST_PERIOD
    group.repeatCount = .infinity
    group.isRemovedOnCompletion = false
    return group
}

@MainActor
private final class Ghost {
    private var panel: NSPanel?

    func show(from: CGPoint, to: CGPoint, bundle: String) {
        hide()
        let primary = NSScreen.screens.first?.frame.height ?? 0
        let origin = CGPoint(x: from.x, y: primary - from.y)
        let end = CGPoint(x: to.x, y: primary - to.y)
        guard let screen = NSScreen.screens.first(where: { $0.frame.contains(end) }) ?? NSScreen.main else { return }
        let inside = screen.frame.insetBy(dx: GHOST_EDGE, dy: GHOST_EDGE)
        let start = CGPoint(
            x: min(max(origin.x, inside.minX), inside.maxX), y: min(max(origin.y, inside.minY), inside.maxY))
        let made = NSPanel(
            contentRect: screen.frame, styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
        made.isOpaque = false
        made.backgroundColor = .clear
        made.hasShadow = false
        made.ignoresMouseEvents = true
        made.isReleasedWhenClosed = false
        made.hidesOnDeactivate = false
        made.level = NSWindow.Level(rawValue: NSWindow.Level.floating.rawValue + 2)
        made.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .stationary, .ignoresCycle]
        let view = NSView(frame: NSRect(origin: .zero, size: screen.frame.size))
        view.wantsLayer = true
        made.contentView = view

        let icon = NSWorkspace.shared.icon(forFile: bundle)
        var drawn = NSRect(x: 0, y: 0, width: GHOST_EDGE * screen.backingScaleFactor, height: GHOST_EDGE * screen.backingScaleFactor)
        let layer = CALayer()
        layer.bounds = CGRect(x: 0, y: 0, width: GHOST_EDGE, height: GHOST_EDGE)
        layer.contents = icon.cgImage(forProposedRect: &drawn, context: nil, hints: nil)
        layer.contentsGravity = .resizeAspect
        layer.contentsScale = screen.backingScaleFactor
        let local = { (point: CGPoint) in CGPoint(x: point.x - screen.frame.minX, y: point.y - screen.frame.minY) }
        layer.position = local(end)
        view.layer?.addSublayer(layer)

        if NSWorkspace.shared.accessibilityDisplayShouldReduceMotion {
            layer.opacity = 0.85
        } else {
            layer.opacity = 0
            layer.add(ghostAnimation(from: local(start), to: local(end)), forKey: "hint")
        }
        made.orderFrontRegardless()
        panel = made
    }

    func hide() {
        panel?.orderOut(nil)
        panel?.close()
        panel = nil
    }
}

@MainActor
private func hinted(_ line: String, ghost: Ghost) {
    let words = line.split(separator: " ", maxSplits: 5)
    guard words.count == 6,
        let fromX = Double(words[1]), let fromY = Double(words[2]),
        let toX = Double(words[3]), let toY = Double(words[4])
    else { return }
    ghost.show(from: CGPoint(x: fromX, y: fromY), to: CGPoint(x: toX, y: toY), bundle: String(words[5]))
}

@MainActor
private func answer(_ line: String, watch: Watch, ghost: Ghost) {
    let words = line.split(separator: " ")
    switch words.first {
    case "watch": watch.start()
    case "unwatch": watch.stop()
    case "symbols": write(symbolsLine(Array(words.dropFirst())))
    case "owners": write(ownersLine(Array(words.dropFirst())))
    case "hint": hinted(line, ghost: ghost)
    case "unhint": ghost.hide()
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
        let ghost = Ghost()
        let buffer = CommandBuffer()
        FileHandle.standardInput.readabilityHandler = { handle in
            let data = handle.availableData
            guard !data.isEmpty else {
                DispatchQueue.main.async { exit(0) }
                return
            }
            let lines = buffer.lines(adding: data)
            DispatchQueue.main.async { MainActor.assumeIsolated { lines.forEach { answer($0, watch: watch, ghost: ghost) } } }
        }
        NSApplication.shared.setActivationPolicy(.prohibited)
        RunLoop.main.run()
    }
}
