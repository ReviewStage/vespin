import AppKit
import ApplicationServices
import AVFoundation
import CoreMedia
import Foundation
import ImageIO
import ScreenCaptureKit
import UniformTypeIdentifiers

/// Lets an agent see and use one app on this Mac at a time, without taking
/// the developer's cursor or focus. The app spawns it as its own child, so
/// macOS holds the Screen Recording and Accessibility grants against the app
/// itself, and asks for them in the app's name.
///
/// It reads one JSON request per line on stdin and writes one JSON answer per
/// line on stdout, each answer carrying its request's `id`:
///
/// - `permissions`, `request_permissions`: whether it may capture windows and
///   post input, the second opening the System Settings pane of the first
///   grant still missing, with a small panel beside it holding the app to
///   drag into the pane's list.
/// - `list_apps`: the running apps a person uses, each with its icon.
/// - `list_installed_apps`: the apps installed in the usual folders, by name
///   and bundle id, without icons, which `describe_app` draws one at a time.
/// - `describe_app {app}`: one app, running or installed, as `list_apps`
///   names each, launching nothing, so the developer can be asked about it.
/// - `get_app_state {app, shots}`: an app's frontmost window as a numbered
///   Accessibility tree and as screenshots, one per requested edge and
///   quality. Its numbers stand until the next `get_app_state` of that app.
/// - `click`, `type_text`, `press_key`, `scroll`, `drag`, `set_value`,
///   `perform_secondary_action`: act on the app by an element's number or by
///   a point in the first screenshot's pixels. Where the request asks for a
///   `shot {edge, quality}`, the answer carries the read's window as the
///   action left it, once it settled, for the people watching the agent; an
///   action whose window can't be captured so answers without it.
/// - `record {app, max_seconds, max_bytes}`: starts recording the app's
///   window as an H.264 MP4, the agent's cursor drawn over it, until
///   `stop_recording` or `max_seconds`, whichever comes first.
/// - `stop_recording`: stops it, makes it fit `max_bytes`, and answers its
///   length, size, and bytes; asked again, it answers the same recording
///   until the next one starts.
///
/// A read or an action may pin its app to the one the developer allowed,
/// by `pin_bundle_id`, or by `pin_pid` for an app with no bundle id, and is
/// refused where the app it finds no longer matches.
///
/// Each agent has its own cursor, the browser's pointer drawn over the app in
/// a window that takes no clicks, named by the request's `cursor_agent` (none
/// for the one cursor of conversations that are no agent's). It comes in
/// over the window's middle as the agent first reads an app, glides to each
/// point an action lands on just before it lands, and stands there, swaying
/// about its tip while the agent thinks, until `release_cursor` says the
/// agent's turn ended, so the developer sees where it works without losing
/// their own cursor. While more than one agent's cursor stands on the
/// screen, each wears a tag beside it showing its agent's `cursor_name`. It
/// stands in no screenshot, since a read captures the app's
/// window alone, so an action that moves it answers where it landed, and a
/// read where it stands over the window it read, as `cursor`: its
/// `x_fraction` and `y_fraction` of the last read window from its top left,
/// which the app's preview draws its own pointer at over that read's picture.
/// A recording draws its own agent's cursor alone into its frames, bare.
/// - `release_cursor {cursor_agent}`: puts that agent's cursor away, as its
///   turn ends.
///
/// Note that input is never posted to the system's event stream: an element
/// is pressed through Accessibility, and a point is clicked by an event posted
/// to the app's own process aimed at its window, so the developer keeps the
/// cursor and whatever app they are typing into. Terminals, password
/// managers, System Settings, the login and security prompts, and the app
/// itself are refused whatever the request says.

private let MAX_ELEMENTS = 600
private let MAX_DEPTH = 40
private let MAX_TEXT = 200
private let ICON_EDGE = 64
private let LAUNCH_WAIT_SECONDS = 8.0
private let LINES_PER_PAGE = 12
private let MAX_CLICKS = 3
/// How many ancestors up the agent's cursor looks for a place to stand where an element has none.
private let MAX_CURSOR_ANCESTORS = 4
/// The attribute Chromium and Electron read as a request to build their pages' Accessibility tree in full, as they do for a screen reader. An app that does not know it refuses it, and nothing else changes.
private let MANUAL_ACCESSIBILITY = "AXManualAccessibility"
/// How long an app is given to build its pages' tree the first time it is asked to.
private let WEB_TREE_WAIT_SECONDS = 0.5
private let MAX_PAGES = 20.0
/// The most base64 characters of one screenshot, as the wire bounds it (`COMPUTER_BOUNDS.MAX_SHOT_CHARS`).
private let MAX_SHOT_CHARS = 1_600_000
/// The smallest edge a screenshot steps down to, as the wire bounds it (`COMPUTER_BOUNDS.MIN_SHOT_EDGE`).
private let MIN_SHOT_EDGE = 64
/// The quality a screenshot past the bound steps down by, to the least it steps to before it is made smaller instead.
private let SHOT_QUALITY_STEP = 0.15
private let MIN_SHOT_QUALITY = 0.4
/// How much smaller each step makes a screenshot still past the bound at the least quality.
private let SHOT_EDGE_STEP = 0.8

private let REFUSED_BUNDLE_IDS: Set<String> = [
    "com.apple.Terminal",
    "com.googlecode.iterm2",
    "dev.warp.Warp-Stable",
    "com.mitchellh.ghostty",
    "net.kovidgoyal.kitty",
    "org.alacritty",
    "com.github.wez.wezterm",
    "co.zeit.hyper",
    "com.1password.1password",
    "com.agilebits.onepassword7",
    "com.bitwarden.desktop",
    "com.lastpass.LastPass",
    "com.dashlane.Dashlane",
    "com.apple.Passwords",
    "com.apple.keychainaccess",
    "com.apple.systempreferences",
    "com.apple.SecurityAgent",
    "com.apple.loginwindow",
    "com.apple.LocalAuthentication.UIAgent",
]

/// The app's own identifiers, every instance included, which no request may name.
private let REFUSED_BUNDLE_PREFIX = "dev.vespin."

private let ERROR_KIND = (
    badRequest: "bad_request",
    notFound: "not_found",
    refused: "refused",
    noPermission: "no_permission",
    noWindow: "no_window",
    noState: "no_state",
    failed: "failed",
    recordingNone: "recording_none",
    recordingRunning: "recording_running",
    recordingEmpty: "recording_empty",
    recordingEncoder: "recording_encoder",
    recordingTooLarge: "recording_too_large"
)

private struct HelperError: Error {
    let kind: String
    let message: String
}

// MARK: - Answers

private func write(_ answer: [String: Any]) {
    guard
        let data = try? JSONSerialization.data(withJSONObject: answer, options: [.withoutEscapingSlashes]),
        var line = String(data: data, encoding: .utf8)
    else { return }
    line.append("\n")
    FileHandle.standardOutput.write(Data(line.utf8))
}

private func answered(_ id: Any, _ body: [String: Any]) -> [String: Any] {
    var answer = body
    answer["id"] = id
    answer["ok"] = true
    return answer
}

private func failed(_ id: Any, _ error: HelperError) -> [String: Any] {
    ["id": id, "ok": false, "error": ["kind": error.kind, "message": error.message]]
}

// MARK: - Request fields

private func string(_ request: [String: Any], _ key: String) throws -> String {
    guard let value = request[key] as? String, !value.isEmpty else {
        throw HelperError(kind: ERROR_KIND.badRequest, message: "`\(key)` must be a non-empty string.")
    }
    return value
}

private func number(_ request: [String: Any], _ key: String) -> Double? {
    (request[key] as? NSNumber)?.doubleValue
}

/// A whole number in a request, or nothing where the value is not one a request could mean, so no conversion traps.
private func integer(_ request: [String: Any], _ key: String) -> Int? {
    guard let value = number(request, key), value.isFinite, abs(value) <= Double(Int32.max) else { return nil }
    return Int(exactly: value.rounded())
}

// MARK: - Permissions

private func permissions() -> [String: Any] {
    ["screen_recording": CGPreflightScreenCaptureAccess(), "accessibility": AXIsProcessTrusted()]
}

/// One grant: the Privacy & Security pane of System Settings where it is switched on, its name there, whether macOS
/// asks to quit the app once it is switched on, and whether macOS holds it now.
private struct Grant: Sendable {
    let pane: String
    let name: String
    let asksToQuit: Bool
    let held: @Sendable () -> Bool
}

// Note that macOS asks to quit an app it has just let record the screen, but this helper reads and uses the grant at
// once without restarting, so the panel says to answer Later.
private let SCREEN_RECORDING = Grant(
    pane: "x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture",
    name: "Screen Recording", asksToQuit: true, held: { CGPreflightScreenCaptureAccess() })
private let ACCESSIBILITY = Grant(
    pane: "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility",
    name: "Accessibility", asksToQuit: false, held: { AXIsProcessTrusted() })

/// Opens the pane of the first grant the app lacks, with the app beside it to drag into the list, since the switch
/// is the developer's to flip there. Note that macOS's own prompts are not raised as well, because each would stand
/// over the pane beside the panel, saying the same thing.
private func requestPermissions() async -> [String: Any] {
    if let grant = [SCREEN_RECORDING, ACCESSIBILITY].first(where: { !$0.held() }), let url = URL(string: grant.pane) {
        NSWorkspace.shared.open(url)
        await MainActor.run { grantPanel.show(grant) }
    }
    return permissions()
}

// MARK: - Grant panel

/// A process's parent, by the kernel's record; nothing for one gone.
private func parentPid(_ pid: pid_t) -> pid_t? {
    var info = kinfo_proc()
    var size = MemoryLayout<kinfo_proc>.stride
    var name = [CTL_KERN, KERN_PROC, KERN_PROC_PID, pid]
    guard sysctl(&name, 4, &info, &size, nil, 0) == 0, size > 0 else { return nil }
    return info.kp_eproc.e_ppid
}

/// The app macOS holds the grants against, which the developer drags into the pane's list: the outermost app among
/// this helper's ancestors. Note that a process started by another keeps that one's app responsible for it, so this
/// is Vespin.app where it was opened as an app, and the terminal a development build was started from.
private let responsibleAppURL: URL? = {
    var found: URL?
    var pid = getppid()
    while pid > 1 {
        if let url = NSRunningApplication(processIdentifier: pid)?.bundleURL { found = url }
        guard let parent = parentPid(pid), parent != pid else { break }
        pid = parent
    }
    return found
}()

private let SYSTEM_SETTINGS_BUNDLE_ID = "com.apple.systempreferences"
/// The panel's measures, after the drag-to-grant panels of other Mac apps: a dark rounded card holding the app as a
/// Finder row holds it, its icon and name in a light rounded row.
private let GRANT_PANEL_WIDTH: CGFloat = 264
private let GRANT_PANEL_RADIUS: CGFloat = 18
private let GRANT_PANEL_GAP: CGFloat = 12
private let GRANT_ROW_SIZE = NSSize(width: 190, height: 46)
private let GRANT_ROW_RADIUS: CGFloat = 10
private let GRANT_ICON_EDGE: CGFloat = 28
/// How often the panel reads System Settings' window and the grant.
private let GRANT_CHECK_NANOSECONDS: UInt64 = 100_000_000
/// How many checks the panel waits for System Settings to come forward before it gives up.
private let GRANT_WAIT_CHECKS = 50

/// System Settings' window, on AppKit's points, its bottom left the main display's; nothing where it shows none.
private func systemSettingsFrame() -> NSRect? {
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
    // Note that the window server's top left is the main display's, which AppKit's bottom left is under by that display's height.
    let height = NSScreen.screens.first?.frame.height ?? 0
    return NSRect(x: frame.minX, y: height - frame.maxY, width: frame.width, height: frame.height)
}

/// The panel's place beside a window: to its right, bottom edges level, or to its left where the right runs off its screen.
private func grantPanelOrigin(_ size: NSSize, beside window: NSRect) -> NSPoint {
    let screen = (NSScreen.screens.first { $0.frame.intersects(window) } ?? NSScreen.main)?.visibleFrame ?? window
    let right = window.maxX + GRANT_PANEL_GAP
    let x = right + size.width <= screen.maxX ? right : max(screen.minX, window.minX - GRANT_PANEL_GAP - size.width)
    let y = min(max(window.minY, screen.minY), screen.maxY - size.height)
    return NSPoint(x: x, y: y)
}

/// The card's shape as a material's mask: a rounded square stretched by its caps to whatever size the card takes.
/// Note that a behind-window material is blurred by the window server over its view's whole frame, which its layer's
/// corner radius never clips, so only a mask image rounds what it shows.
private func grantPanelMask() -> NSImage {
    let edge = 2 * GRANT_PANEL_RADIUS + 1
    let mask = NSImage(size: NSSize(width: edge, height: edge), flipped: false) { bounds in
        NSColor.black.setFill()
        NSBezierPath(roundedRect: bounds, xRadius: GRANT_PANEL_RADIUS, yRadius: GRANT_PANEL_RADIUS).fill()
        return true
    }
    mask.capInsets = NSEdgeInsets(
        top: GRANT_PANEL_RADIUS, left: GRANT_PANEL_RADIUS, bottom: GRANT_PANEL_RADIUS, right: GRANT_PANEL_RADIUS)
    mask.resizingMode = .stretch
    return mask
}

/// The app as a Finder row draws it, its icon and name on a light rounded row, which drags the bundle's file URL as
/// Finder drags an app, so a Privacy & Security list takes it; it dims while it is dragged.
private final class AppRowView: NSView, NSDraggingSource {
    private let app: URL
    private let icon: NSImage
    private let name: String

    init(app: URL, name: String) {
        self.app = app
        self.name = name
        icon = NSWorkspace.shared.icon(forFile: app.path)
        super.init(frame: NSRect(origin: .zero, size: GRANT_ROW_SIZE))
    }

    required init?(coder: NSCoder) { nil }

    override var intrinsicContentSize: NSSize { GRANT_ROW_SIZE }

    override func draw(_ dirtyRect: NSRect) {
        let row = NSBezierPath(roundedRect: bounds.insetBy(dx: 0.5, dy: 0.5), xRadius: GRANT_ROW_RADIUS, yRadius: GRANT_ROW_RADIUS)
        NSColor(white: 0.97, alpha: 1).setFill()
        row.fill()
        NSColor(white: 0, alpha: 0.15).setStroke()
        row.stroke()
        let inset = (bounds.height - GRANT_ICON_EDGE) / 2
        icon.draw(in: NSRect(x: 8, y: inset, width: GRANT_ICON_EDGE, height: GRANT_ICON_EDGE))
        let words = NSAttributedString(string: name, attributes: [
            .font: NSFont.systemFont(ofSize: 14), .foregroundColor: NSColor(white: 0.16, alpha: 1),
        ])
        words.draw(at: NSPoint(x: 8 + GRANT_ICON_EDGE + 8, y: (bounds.height - words.size().height) / 2))
    }

    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }

    // Note that a press on the row drags the app, never the panel the rest of which moves it.
    override var mouseDownCanMoveWindow: Bool { false }

    override func resetCursorRects() { addCursorRect(bounds, cursor: .openHand) }

    override func mouseDragged(with event: NSEvent) {
        let item = NSDraggingItem(pasteboardWriter: app as NSURL)
        let picture = NSImage(size: bounds.size, flipped: false) { [weak self] _ in
            self?.draw(self?.bounds ?? .zero)
            return true
        }
        item.setDraggingFrame(bounds, contents: picture)
        beginDraggingSession(with: [item], event: event, source: self)
    }

    func draggingSession(_ session: NSDraggingSession, sourceOperationMaskFor context: NSDraggingContext) -> NSDragOperation {
        context == .outsideApplication ? .copy : []
    }

    func draggingSession(_ session: NSDraggingSession, willBeginAt screenPoint: NSPoint) {
        alphaValue = 0.35
    }

    func draggingSession(_ session: NSDraggingSession, endedAt screenPoint: NSPoint, operation: NSDragOperation) {
        alphaValue = 1
    }
}

/// A small floating panel beside the pane a grant is switched on in, holding the app as a row to drag into its list.
/// One stands at a time; it closes as the grant comes, as System Settings goes, or by its close button.
@MainActor
private final class GrantPanel: NSObject {
    private var panel: NSPanel?
    private var checking: Task<Void, Never>?
    private let words = NSTextField(wrappingLabelWithString: "")

    func show(_ grant: Grant) {
        close()
        guard let app = responsibleAppURL else { return }
        let name = FileManager.default.displayName(atPath: app.path).replacingOccurrences(of: ".app", with: "")
        // Note that the words name the list and the grant, as Codex's do, so the panel says where the app goes.
        words.stringValue =
            grant.asksToQuit
            ? "Drag \(name) to the list to allow \(grant.name), then choose Later if macOS asks to quit it"
            : "Drag \(name) to the list to allow \(grant.name)"
        let card = contents(app: app, name: name)
        let made = NSPanel(
            contentRect: NSRect(origin: .zero, size: card.fittingSize),
            styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
        made.isOpaque = false
        made.backgroundColor = .clear
        made.hasShadow = true
        made.appearance = NSAppearance(named: .darkAqua)
        made.isReleasedWhenClosed = false
        made.hidesOnDeactivate = false
        made.level = .floating
        made.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary]
        made.isMovableByWindowBackground = true
        made.contentView = card
        panel = made
        checking = Task { @MainActor [weak self] in await self?.check(grant, panel: made) }
    }

    @objc func close() {
        checking?.cancel()
        checking = nil
        panel?.close()
        panel = nil
    }

    /// The card: a dark rounded material holding a close button, the words, and the app's row.
    private func contents(app: URL, name: String) -> NSView {
        words.font = .systemFont(ofSize: 17)
        words.alignment = .center
        words.preferredMaxLayoutWidth = GRANT_PANEL_WIDTH - 4 * GRANT_PANEL_GAP
        let row = AppRowView(app: app, name: name)
        let stack = NSStackView(views: [words, row])
        stack.orientation = .vertical
        stack.alignment = .centerX
        stack.spacing = 20
        stack.edgeInsets = NSEdgeInsets(top: 36, left: GRANT_PANEL_GAP, bottom: 24, right: GRANT_PANEL_GAP)
        stack.translatesAutoresizingMaskIntoConstraints = false

        let closer = NSButton(
            image: NSImage(systemSymbolName: "xmark", accessibilityDescription: "Close") ?? NSImage(),
            target: self, action: #selector(GrantPanel.close))
        closer.isBordered = false
        closer.contentTintColor = .secondaryLabelColor
        closer.translatesAutoresizingMaskIntoConstraints = false

        let card = NSVisualEffectView()
        card.material = .hudWindow
        card.blendingMode = .behindWindow
        card.state = .active
        card.maskImage = grantPanelMask()
        card.addSubview(stack)
        card.addSubview(closer)
        NSLayoutConstraint.activate([
            card.widthAnchor.constraint(equalToConstant: GRANT_PANEL_WIDTH),
            stack.leadingAnchor.constraint(equalTo: card.leadingAnchor),
            stack.trailingAnchor.constraint(equalTo: card.trailingAnchor),
            stack.topAnchor.constraint(equalTo: card.topAnchor),
            stack.bottomAnchor.constraint(equalTo: card.bottomAnchor),
            closer.topAnchor.constraint(equalTo: card.topAnchor, constant: GRANT_PANEL_GAP),
            closer.trailingAnchor.constraint(equalTo: card.trailingAnchor, constant: -GRANT_PANEL_GAP),
        ])
        return card
    }

    /// Stands the panel beside System Settings' window while System Settings is in front, and hides it while another
    /// app is in front, as other Mac apps' panels do; closes it once the grant is held or System Settings has gone.
    /// Note that it hides while the window moves and stands again beside it once it settles, rather than trailing
    /// behind it, because without Accessibility the window's frame can only be read a few times a second; once the
    /// developer moves the panel themselves, it stays where they put it.
    private func check(_ grant: Grant, panel: NSPanel) async {
        var placedAt: NSPoint?
        var lastWindow: NSRect?
        var moved = false
        var checks = 0
        while !Task.isCancelled, !grant.held() {
            let settings = NSRunningApplication.runningApplications(withBundleIdentifier: SYSTEM_SETTINGS_BUNDLE_ID).first
            if settings == nil, placedAt != nil || checks >= GRANT_WAIT_CHECKS { break }
            let inFront = settings != nil && NSWorkspace.shared.frontmostApplication?.processIdentifier == settings?.processIdentifier
            let window = inFront ? systemSettingsFrame() : nil
            let settled = window != nil && window == lastWindow
            lastWindow = window
            if let placedAt, panel.isVisible, panel.frame.origin != placedAt { moved = true }
            if let window, moved || settled {
                if !moved {
                    let origin = grantPanelOrigin(panel.frame.size, beside: window)
                    panel.setFrameOrigin(origin)
                    placedAt = origin
                }
                if !panel.isVisible {
                    panel.orderFrontRegardless()
                    // Note that the shadow is cast from what the panel drew, so it is cast again once the card stands.
                    panel.invalidateShadow()
                }
            } else if panel.isVisible, window == nil || !moved {
                panel.orderOut(nil)
            }
            checks += 1
            try? await Task.sleep(nanoseconds: GRANT_CHECK_NANOSECONDS)
        }
        guard !Task.isCancelled else { return }
        if self.panel === panel { close() }
    }
}

@MainActor private let grantPanel = GrantPanel()

private func requireAccessibility() throws {
    guard AXIsProcessTrusted() else {
        throw HelperError(
            kind: ERROR_KIND.noPermission,
            message: "Accessibility is not allowed for this app, so it cannot read or use other apps."
        )
    }
}

// MARK: - Apps

/// The app that spawned this helper, which is refused whatever its identifier, as a development build's is.
private let parentBundleId = NSRunningApplication(processIdentifier: getppid())?.bundleIdentifier

private func isRefused(_ bundleId: String?) -> Bool {
    guard let bundleId else { return false }
    return REFUSED_BUNDLE_IDS.contains(bundleId) || bundleId.hasPrefix(REFUSED_BUNDLE_PREFIX)
        || bundleId == parentBundleId
}

private func pngBase64(_ image: NSImage, edge: Int) -> String? {
    guard
        let bitmap = NSBitmapImageRep(
            bitmapDataPlanes: nil, pixelsWide: edge, pixelsHigh: edge, bitsPerSample: 8,
            samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB,
            bytesPerRow: 0, bitsPerPixel: 0)
    else { return nil }
    NSGraphicsContext.saveGraphicsState()
    NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: bitmap)
    image.draw(in: NSRect(x: 0, y: 0, width: edge, height: edge))
    NSGraphicsContext.restoreGraphicsState()
    return bitmap.representation(using: .png, properties: [:])?.base64EncodedString()
}

/// An app's name as the developer reads it.
private func appName(_ app: NSRunningApplication) -> String {
    app.localizedName ?? app.bundleIdentifier ?? "App \(app.processIdentifier)"
}

private func describe(_ app: NSRunningApplication) -> [String: Any] {
    var described: [String: Any] = [
        "name": appName(app),
        "pid": Int(app.processIdentifier),
        "active": app.isActive,
        "refused": isRefused(app.bundleIdentifier),
    ]
    if let bundleId = app.bundleIdentifier { described["bundle_id"] = bundleId }
    if let icon = app.icon, let png = pngBase64(icon, edge: ICON_EDGE) { described["icon_png"] = png }
    return described
}

private func runningApps() -> [NSRunningApplication] {
    NSWorkspace.shared.runningApplications.filter { $0.activationPolicy == .regular && !$0.isTerminated }
}

private func listApps() -> [String: Any] {
    ["apps": runningApps().map(describe)]
}

/// The folders an app not yet running is looked for in, by its name: the usual ones, the developer's own, and Xcode's tools.
private let APP_FOLDERS: [URL] =
    ["/Applications", "/System/Applications", "/System/Applications/Utilities",
     "/Applications/Utilities", "/Applications/Xcode.app/Contents/Developer/Applications",
     "/Applications/Xcode.app/Contents/Applications"]
    .map { URL(fileURLWithPath: $0) }
    + [FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Applications")]

/// Where an app not yet running is installed, found by its bundle id or by its name in the usual folders.
private func installedURL(_ name: String) -> URL? {
    if let url = NSWorkspace.shared.urlForApplication(withBundleIdentifier: name) { return url }
    let file = name.hasSuffix(".app") ? name : "\(name).app"
    return APP_FOLDERS
        .map { $0.appendingPathComponent(file) }
        .first { FileManager.default.fileExists(atPath: $0.path) }
}

/// Whether `name` names the app, by its bundle id or by its name, with or without its `.app`.
private func namesApp(_ app: NSRunningApplication, _ name: String) -> Bool {
    let lowered = name.lowercased()
    let bare = lowered.hasSuffix(".app") ? String(lowered.dropLast(4)) : lowered
    return app.bundleIdentifier?.lowercased() == lowered || app.localizedName?.lowercased() == bare
}

/// The running app `name` names, or nothing where none runs.
private func runningApp(_ name: String) throws -> NSRunningApplication? {
    let running = runningApps().first { namesApp($0, name) }
    guard let running else { return nil }
    guard !isRefused(running.bundleIdentifier) else {
        throw HelperError(kind: ERROR_KIND.refused, message: "\(name) is never offered to agents.")
    }
    return running
}

/// Refuses an app that is not the one the developer allowed, where the request pins it: by `pin_bundle_id`, or by `pin_pid` for an app with no bundle id.
private func requirePinned(_ request: [String: Any], _ app: NSRunningApplication) throws {
    let bundleMoved = (request["pin_bundle_id"] as? String).map { $0 != app.bundleIdentifier } ?? false
    let processMoved = integer(request, "pin_pid").map { pid_t($0) != app.processIdentifier } ?? false
    guard !bundleMoved, !processMoved else {
        throw HelperError(
            kind: ERROR_KIND.refused,
            message: "The app found is no longer the one the developer allowed; read it again with get_app_state.")
    }
}

/// The running app an action names. Note that an action never launches an app, because its numbers came from a state the app's exit has ended.
private func actedApp(_ request: [String: Any]) throws -> NSRunningApplication {
    let name = try string(request, "app")
    guard let running = try runningApp(name) else {
        throw HelperError(
            kind: ERROR_KIND.noState, message: "\(name) is not running; read it with get_app_state first.")
    }
    try requirePinned(request, running)
    return running
}

/// The running app `name` names, launched behind the developer's windows when it is not running.
private func resolveApp(_ name: String) async throws -> NSRunningApplication {
    if let running = try runningApp(name) { return running }
    guard let url = installedURL(name) else {
        throw HelperError(kind: ERROR_KIND.notFound, message: "No app named \(name) is running or installed.")
    }
    guard !isRefused(Bundle(url: url)?.bundleIdentifier) else {
        throw HelperError(kind: ERROR_KIND.refused, message: "\(name) is never offered to agents.")
    }
    let configuration = NSWorkspace.OpenConfiguration()
    // Note that it opens behind, because the developer may be typing into another app.
    configuration.activates = false
    let launched = try await NSWorkspace.shared.openApplication(at: url, configuration: configuration)
    let deadline = Date().addingTimeInterval(LAUNCH_WAIT_SECONDS)
    while Date() < deadline, !launched.isFinishedLaunching {
        try await Task.sleep(nanoseconds: 200_000_000)
    }
    return launched
}

/// One app named, running or installed, as `list_apps` names each, without launching it.
private func describeApp(_ request: [String: Any]) throws -> [String: Any] {
    let name = try string(request, "app")
    if let running = runningApps().first(where: { namesApp($0, name) }) { return ["app": describe(running)] }
    guard let url = installedURL(name) else {
        throw HelperError(kind: ERROR_KIND.notFound, message: "No app named \(name) is running or installed.")
    }
    let bundle = Bundle(url: url)
    var described: [String: Any] = [
        "name": FileManager.default.displayName(atPath: url.path).replacingOccurrences(of: ".app", with: ""),
        "refused": isRefused(bundle?.bundleIdentifier),
    ]
    if let bundleId = bundle?.bundleIdentifier { described["bundle_id"] = bundleId }
    if let png = pngBase64(NSWorkspace.shared.icon(forFile: url.path), edge: ICON_EDGE) { described["icon_png"] = png }
    return ["app": described]
}

/// An installed app as `list_apps` names one, without its icon, which takes far longer to draw than the folders take to read.
private func describeInstalled(_ url: URL) -> [String: Any] {
    let bundleId = Bundle(url: url)?.bundleIdentifier
    var described: [String: Any] = [
        "name": FileManager.default.displayName(atPath: url.path).replacingOccurrences(of: ".app", with: ""),
        "refused": isRefused(bundleId),
    ]
    if let bundleId { described["bundle_id"] = bundleId }
    return described
}

/**
 The apps installed in the usual folders (`APP_FOLDERS`), each once by its
 bundle id, by name. Note that only each folder's own apps are read, not
 the folders inside it, so the list is read in a moment whatever the disk
 holds; an app filed deeper is still found by `describe_app` through its
 bundle id.
 */
private func listInstalledApps() -> [String: Any] {
    var seen = Set<String>()
    let urls = APP_FOLDERS.flatMap { folder in
        ((try? FileManager.default.contentsOfDirectory(
            at: folder, includingPropertiesForKeys: nil, options: [.skipsHiddenFiles])) ?? [])
            .filter { $0.pathExtension == "app" }
    }
    let apps = urls.map(describeInstalled).filter { app in
        seen.insert((app["bundle_id"] as? String) ?? (app["name"] as? String) ?? "").inserted
    }
    let sorted = apps.sorted {
        (($0["name"] as? String) ?? "").localizedCaseInsensitiveCompare(($1["name"] as? String) ?? "") == .orderedAscending
    }
    return ["apps": sorted]
}

// MARK: - Accessibility tree

private func attribute(_ element: AXUIElement, _ name: String) -> AnyObject? {
    var value: AnyObject?
    guard AXUIElementCopyAttributeValue(element, name as CFString, &value) == .success else { return nil }
    return value
}

private func text(_ element: AXUIElement, _ name: String) -> String? {
    let value = attribute(element, name)
    let words: String?
    if let string = value as? String {
        words = string
    } else if let number = value as? NSNumber {
        words = number.stringValue
    } else {
        words = nil
    }
    guard let words, !words.isEmpty else { return nil }
    let flat = words.replacingOccurrences(of: "\n", with: " ")
    return flat.count > MAX_TEXT ? String(flat.prefix(MAX_TEXT)) + "…" : flat
}

private func children(_ element: AXUIElement) -> [AXUIElement] {
    (attribute(element, kAXChildrenAttribute) as? [AXUIElement]) ?? []
}

/// An element by an attribute that names one, such as its parent or its window, where it does.
private func elementAttribute(_ element: AXUIElement, _ name: String) -> AXUIElement? {
    guard let found = attribute(element, name), CFGetTypeID(found) == AXUIElementGetTypeID() else { return nil }
    // SAFETY: the type id was checked just above.
    return (found as! AXUIElement)
}

private func actions(_ element: AXUIElement) -> [String] {
    var names: CFArray?
    guard AXUIElementCopyActionNames(element, &names) == .success else { return [] }
    // Note that an app's own custom actions describe themselves in debug words across lines, so only the system's AX actions are offered.
    return ((names as? [String]) ?? []).filter { $0.hasPrefix("AX") && !$0.contains("\n") }
}

private func isSettable(_ element: AXUIElement) -> Bool {
    var settable = DarwinBoolean(false)
    return AXUIElementIsAttributeSettable(element, kAXValueAttribute as CFString, &settable) == .success
        && settable.boolValue
}

private func frame(_ element: AXUIElement) -> CGRect? {
    guard
        let position = attribute(element, kAXPositionAttribute),
        let size = attribute(element, kAXSizeAttribute)
    else { return nil }
    var point = CGPoint.zero
    var extent = CGSize.zero
    // Note that both reads are checked, because an AXValue of another type leaves the out value untouched.
    guard
        CFGetTypeID(position) == AXValueGetTypeID(), CFGetTypeID(size) == AXValueGetTypeID(),
        AXValueGetValue(position as! AXValue, .cgPoint, &point),
        AXValueGetValue(size as! AXValue, .cgSize, &extent)
    else { return nil }
    return CGRect(origin: point, size: extent)
}

/// Walks a window's tree into numbered lines, leaving out a wrapper that says nothing and holds one child, so the model reads what a person would.
private struct TreeWalk {
    var elements: [AXUIElement] = []
    var lines: [String] = []

    mutating func walk(_ element: AXUIElement, depth: Int) {
        guard elements.count < MAX_ELEMENTS, depth < MAX_DEPTH else { return }
        let role = text(element, kAXRoleAttribute) ?? "AXUnknown"
        let label = text(element, kAXTitleAttribute) ?? text(element, kAXDescriptionAttribute)
        let value = text(element, kAXValueAttribute)
        let pressable = actions(element).filter { $0 != kAXShowMenuAction as String }
        let settable = isSettable(element)
        let kids = children(element)
        let silent = label == nil && value == nil && pressable.isEmpty && !settable
        if silent && kids.count == 1 && (role == kAXGroupRole || role == kAXUnknownRole) {
            walk(kids[0], depth: depth)
            return
        }
        let index = elements.count
        elements.append(element)
        var line = String(repeating: "  ", count: depth) + "[\(index)] \(role)"
        if let subrole = text(element, kAXSubroleAttribute) { line += " (\(subrole))" }
        if let label { line += " \"\(label)\"" }
        if let value, value != label { line += " value=\"\(value)\"" }
        if (attribute(element, kAXEnabledAttribute) as? Bool) == false { line += " disabled" }
        if (attribute(element, kAXFocusedAttribute) as? Bool) == true { line += " focused" }
        if settable { line += " settable" }
        let secondary = pressable.filter { $0 != kAXPressAction as String }
        if !secondary.isEmpty { line += " actions=[\(secondary.joined(separator: ", "))]" }
        lines.append(line)
        for kid in kids { walk(kid, depth: depth + 1) }
    }
}

/// Whether a window is in the Dock, which no capture reads without bringing it back, and bringing it back takes the developer's screen.
private func minimized(_ window: AXUIElement) -> Bool {
    (attribute(window, kAXMinimizedAttribute) as? Bool) == true
}

/**
 The window an agent reads of an app: its focused window, else its main
 one, else its first, passing over any in the Dock; none where it has no
 window. Note that an app whose every window is in the Dock is refused by
 name, so the agent can ask the developer to bring one back rather than
 read that the app has no window.
 */
private func focusedWindow(_ app: NSRunningApplication) throws -> AXUIElement? {
    let element = AXUIElementCreateApplication(app.processIdentifier)
    let named = [kAXFocusedWindowAttribute, kAXMainWindowAttribute].compactMap { elementAttribute(element, $0) }
    let candidates = named + ((attribute(element, kAXWindowsAttribute) as? [AXUIElement]) ?? [])
    if let shown = candidates.first(where: { !minimized($0) }) { return shown }
    guard candidates.isEmpty else {
        throw HelperError(
            kind: ERROR_KIND.noWindow,
            message:
                "\(appName(app))'s window is minimized, so it can't be read without bringing it back. Ask the developer to restore it; it can stay behind their other windows.")
    }
    return nil
}

// MARK: - Screenshots

private func jpegShot(_ image: CGImage, edge: Int, quality: Double) -> (width: Int, height: Int, base64: String)? {
    let scale = min(1.0, Double(edge) / Double(max(image.width, image.height)))
    let width = max(1, Int((Double(image.width) * scale).rounded()))
    let height = max(1, Int((Double(image.height) * scale).rounded()))
    guard
        let context = CGContext(
            data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: 0,
            space: CGColorSpace(name: CGColorSpace.sRGB)!,
            bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)
    else { return nil }
    context.interpolationQuality = .high
    context.draw(image, in: CGRect(x: 0, y: 0, width: width, height: height))
    guard let resized = context.makeImage() else { return nil }
    let data = NSMutableData()
    guard
        let destination = CGImageDestinationCreateWithData(data, UTType.jpeg.identifier as CFString, 1, nil)
    else { return nil }
    CGImageDestinationAddImage(
        destination, resized, [kCGImageDestinationLossyCompressionQuality: quality] as CFDictionary)
    guard CGImageDestinationFinalize(destination) else { return nil }
    return (width, height, (data as Data).base64EncodedString())
}

/// A screenshot the wire carries: at the size and quality asked where it fits under `MAX_SHOT_CHARS`, else at a quality stepped down to `MIN_SHOT_QUALITY`, then a fifth smaller at a time, so a large window still sends a picture rather than one the service refuses.
private func jpegBase64(_ image: CGImage, edge: Int, quality: Double) -> [String: Any]? {
    var edge = edge
    var quality = quality
    while edge >= MIN_SHOT_EDGE {
        guard let shot = jpegShot(image, edge: edge, quality: quality) else { return nil }
        if shot.base64.utf8.count <= MAX_SHOT_CHARS {
            return ["width": shot.width, "height": shot.height, "jpeg": shot.base64]
        }
        if quality > MIN_SHOT_QUALITY {
            quality = max(MIN_SHOT_QUALITY, quality - SHOT_QUALITY_STEP)
        } else {
            edge = Int(Double(min(edge, max(image.width, image.height))) * SHOT_EDGE_STEP)
        }
    }
    return nil
}

/// The app's window to capture: the one its focused window is, else its largest on screen.
/// How far a window's frame may stand from its Accessibility frame, in points, and still be the same window.
private let FRAME_SLACK: CGFloat = 2

/// Whether two frames of a window, its capture's and its Accessibility one's, are the same window's.
private func sameFrame(_ one: CGRect, _ other: CGRect) -> Bool {
    abs(one.minX - other.minX) <= FRAME_SLACK && abs(one.minY - other.minY) <= FRAME_SLACK
        && abs(one.width - other.width) <= FRAME_SLACK && abs(one.height - other.height) <= FRAME_SLACK
}

/**
 The window to capture: the one at the frame of the window whose elements
 are numbered, so the screenshot and the numbers are of one window, or the
 app's largest where it has no such window, whose numbers are then none.
 Note that a window whose frame no capturable window matches is refused
 rather than another captured in its place, as when it stands on another
 Space, since the agent would then click by numbers of one window on a
 picture of another.
 */
private func captureWindow(_ app: NSRunningApplication, frame numbered: CGRect?) async throws -> SCWindow {
    let pid = app.processIdentifier
    guard CGPreflightScreenCaptureAccess() else {
        throw HelperError(
            kind: ERROR_KIND.noPermission,
            message: "Screen Recording is not allowed for this app, so it cannot see other apps' windows."
        )
    }
    let content = try await SCShareableContent.excludingDesktopWindows(true, onScreenWindowsOnly: true)
    let windows = content.windows.filter {
        $0.owningApplication?.processID == pid && $0.windowLayer == 0 && $0.frame.width > 1
    }
    if let numbered {
        // Note that two windows at one frame are refused too, since either could be the one numbered.
        let paired = windows.filter { sameFrame($0.frame, numbered) }
        guard paired.count <= 1 else {
            throw HelperError(
                kind: ERROR_KIND.noWindow,
                message:
                    "\(appName(app)) has two windows at the same place, so it can't tell which to capture. Ask the developer to move one of them.")
        }
        guard let paired = paired.first else {
            throw HelperError(
                kind: ERROR_KIND.noWindow,
                message:
                    "\(appName(app))'s window can't be captured as it stands, as when it is on another Space. Ask the developer to bring it onto this Space; it can stay behind their other windows.")
        }
        return paired
    }
    guard let largest = windows.max(by: { $0.frame.width * $0.frame.height < $1.frame.width * $1.frame.height })
    else {
        throw HelperError(kind: ERROR_KIND.noWindow, message: "The app has no window on screen to look at.")
    }
    return largest
}

private func capture(_ window: SCWindow) async throws -> CGImage {
    let filter = SCContentFilter(desktopIndependentWindow: window)
    let configuration = SCStreamConfiguration()
    let scale = CGFloat(filter.pointPixelScale)
    configuration.width = Int(window.frame.width * scale)
    configuration.height = Int(window.frame.height * scale)
    configuration.showsCursor = false
    configuration.ignoreShadowsSingleWindow = true
    return try await SCScreenshotManager.captureImage(contentFilter: filter, configuration: configuration)
}

// MARK: - Sessions

/// What one `get_app_state` left for the actions after it: its numbered elements, and how its first screenshot's pixels map onto the screen.
private struct AppSession {
    let pid: pid_t
    let windowID: CGWindowID
    let windowFrame: CGRect
    let shotSize: CGSize
    let elements: [AXUIElement]

    func point(x: Double, y: Double) -> CGPoint {
        CGPoint(
            x: windowFrame.minX + x * windowFrame.width / shotSize.width,
            y: windowFrame.minY + y * windowFrame.height / shotSize.height)
    }

    func element(_ index: Int) throws -> AXUIElement {
        guard elements.indices.contains(index) else {
            throw HelperError(
                kind: ERROR_KIND.noState,
                message: "Element \(index) is not in the app's last state; read it again with get_app_state.")
        }
        return elements[index]
    }

    func center(_ index: Int) throws -> CGPoint {
        guard let bounds = frame(try element(index)) else {
            throw HelperError(kind: ERROR_KIND.failed, message: "Element \(index) has no place on screen.")
        }
        return CGPoint(x: bounds.midX, y: bounds.midY)
    }

    /// Where a point on the screen stands as a share of the window this read captured, from its top left, which its
    /// screenshots draw at any size, as an answer carries the agent's cursor; nothing where it stands outside the window.
    func cursorShare(_ point: CGPoint) -> [String: Any]? {
        cursorShareOf(point, in: windowFrame)
    }

    /// Where the agent's cursor glides for an element: its center, or where it has no place of its own, the nearest
    /// ancestor's that has one. Note that this places the cursor alone, never a click, which lands only on the element's own center.
    func cursorPoint(_ index: Int) -> CGPoint? {
        guard var element = try? element(index) else { return nil }
        for _ in 0...MAX_CURSOR_ANCESTORS {
            if let bounds = frame(element) { return CGPoint(x: bounds.midX, y: bounds.midY) }
            guard let parent = elementAttribute(element, kAXParentAttribute) else { return nil }
            element = parent
        }
        return nil
    }
}

private var sessions: [pid_t: AppSession] = [:]

/// The processes already asked to build their pages' tree, which are given no time to build it again.
private var webTreesAsked: Set<pid_t> = []

/**
 Asks an app to build its pages' Accessibility tree in full, and gives it a
 moment to the first time. Note that Chromium and Electron build that tree
 in full only for a screen reader, or once this attribute asks them to, and
 until then may list a page's buttons yet answer a press on one without
 acting on it. It is asked of every app on every read, since an app that
 does not know the attribute refuses it and nothing else changes, and so no
 browser is named.
 */
private func askForWebTree(_ app: NSRunningApplication) async {
    let pid = app.processIdentifier
    let element = AXUIElementCreateApplication(pid)
    let asked = AXUIElementSetAttributeValue(element, MANUAL_ACCESSIBILITY as CFString, kCFBooleanTrue)
    guard asked == .success, webTreesAsked.insert(pid).inserted else { return }
    try? await Task.sleep(nanoseconds: UInt64(WEB_TREE_WAIT_SECONDS * 1_000_000_000))
}

private func session(_ app: NSRunningApplication) throws -> AppSession {
    guard let found = sessions[app.processIdentifier] else {
        throw HelperError(
            kind: ERROR_KIND.noState, message: "Read the app with get_app_state before acting on it.")
    }
    return found
}

private func getAppState(_ request: [String: Any]) async throws -> [String: Any] {
    try requireAccessibility()
    let app = try await resolveApp(try string(request, "app"))
    try requirePinned(request, app)
    let pid = app.processIdentifier
    await askForWebTree(app)
    let axWindow = try focusedWindow(app)
    let title = axWindow.flatMap { text($0, kAXTitleAttribute) }
    // Note that a window whose elements are numbered and that has no frame is refused too, since no capture could be paired with it.
    let numbered = try axWindow.map { element in
        guard let place = frame(element) else {
            throw HelperError(kind: ERROR_KIND.noWindow, message: "\(appName(app))'s window has no place on screen to capture.")
        }
        return place
    }
    let window = try await captureWindow(app, frame: numbered)
    let image = try await capture(window)
    let asked = (request["shots"] as? [[String: Any]]) ?? [["edge": 1280, "quality": 0.7]]
    let shots = asked.compactMap { shot in
        jpegBase64(
            image, edge: min(max(integer(shot, "edge") ?? 1280, 64), 4096),
            quality: min(max(number(shot, "quality") ?? 0.7, 0.1), 1))
    }
    guard let first = shots.first, let width = first["width"] as? Int, let height = first["height"] as? Int
    else { throw HelperError(kind: ERROR_KIND.failed, message: "The window could not be encoded.") }
    var walk = TreeWalk()
    if let axWindow { walk.walk(axWindow, depth: 0) }
    sessions[pid] = AppSession(
        pid: pid, windowID: window.windowID, windowFrame: window.frame,
        shotSize: CGSize(width: width, height: height), elements: walk.elements)
    // Note that the agent's cursor comes in on its first look at an app, resting over the window's middle, so the developer sees the agent at work before its first press, which glides from there.
    let owner = cursorOwner(request)
    let track = await MainActor.run {
        let cursor = agentCursors.cursor(owner)
        cursor.appear(at: CGPoint(x: window.frame.midX, y: window.frame.midY), over: window.windowID)
        return cursor.track
    }
    // Note that the read says where the cursor stands only where that is over this window, as it is once its look brought it here, so the preview draws it over this window's picture at that spot.
    let standing = track.standing(at: ProcessInfo.processInfo.systemUptime).flatMap {
        cursorShareOf($0, in: window.frame)
    }
    var state: [String: Any] = [
        "app": describe(app),
        "window": [
            "title": window.title ?? title ?? "",
            "x": window.frame.minX, "y": window.frame.minY,
            "width": window.frame.width, "height": window.frame.height,
        ],
        "elements": walk.lines.joined(separator: "\n"),
        "truncated": walk.elements.count >= MAX_ELEMENTS,
        "shots": shots,
    ]
    if let standing { state["cursor"] = standing }
    return state
}

// MARK: - The agent's cursor

/// How far past a window's edge, as a share of its size, a point may stand and still count as over it, so a point on its very edge is kept.
private let CURSOR_SHARE_SLACK = 0.01

/// A point on the screen as a share of a window's frame from its top left, as an answer carries the agent's cursor, held to the window; nothing where it stands outside it, or the window has no size.
private func cursorShareOf(_ point: CGPoint, in frame: CGRect) -> [String: Any]? {
    guard frame.width > 0, frame.height > 0 else { return nil }
    let x = Double((point.x - frame.minX) / frame.width)
    let y = Double((point.y - frame.minY) / frame.height)
    let range = -CURSOR_SHARE_SLACK...(1 + CURSOR_SHARE_SLACK)
    guard range.contains(x), range.contains(y) else { return nil }
    return ["x_fraction": min(max(x, 0), 1), "y_fraction": min(max(y, 0), 1)]
}

/// An action's answer, with where the agent's cursor landed for it where it moved, so the app's preview can draw it there.
private func actedAnswer(_ done: String, cursorAt point: CGPoint?, on session: AppSession) -> [String: Any] {
    guard let point, let share = session.cursorShare(point) else { return ["done": done] }
    return ["done": done, "cursor": share]
}

/// How long the cursor takes to glide to a point, and how long it rests there before the action lands.
private let CURSOR_GLIDE_SECONDS = 0.25
/// How long the cursor stands after the agent's last action where nothing says the agent's turn ended, as where the app quit mid-turn; the turn's end puts it away first (`release_cursor`).
private let CURSOR_HOLD_SECONDS = 120.0
/// How far the cursor turns about its tip either way while it rests, and how long one sway there and back takes, as the panel's pointer sways while the agent works (`@repo/ui`'s `AgentPointer`).
private let CURSOR_SWAY_DEGREES = 4.5
private let CURSOR_SWAY_SECONDS = 2.0
/// How often the cursor's window redraws while it sways: 30 a second, which a sway of a few degrees over seconds needs no more than, so a cursor held a while costs little.
private let CURSOR_FRAME_NANOSECONDS: UInt64 = 33_333_333
/// How many frames pass between restacks of the cursor over its app's window: about two a second.
private let CURSOR_RESTACK_FRAMES = 15
/// A press's ring about the arrow's tip: its radius as it starts, the scale it grows from and to, and its line.
private let RIPPLE_RADIUS: CGFloat = 12
private let RIPPLE_FROM: CGFloat = 0.4
private let RIPPLE_TO: CGFloat = 1.4
private let RIPPLE_LINE: CGFloat = 1.5
/// The room the ring takes about the tip at its widest, which the cursor's window leaves it on every side, so the window never cuts it.
private let RIPPLE_ROOM = ceil(RIPPLE_RADIUS * RIPPLE_TO + RIPPLE_LINE)
/// The cursor's box, and where in it the arrow's tip stands: in the middle of the ring's room, which also holds the arrow, its edge and its shadow down and right of the tip.
private let CURSOR_BOX = CGSize(width: RIPPLE_ROOM * 2, height: RIPPLE_ROOM * 2)
private let CURSOR_TIP = CGPoint(x: RIPPLE_ROOM, y: RIPPLE_ROOM)

/// The pointer's copper over a light window and the brighter amber over a dark one: the brand's accent in either theme (`@repo/brand`'s `BRAND_PALETTE`), as the browser's pointer is drawn (`recording-cursor.ts`).
private let POINTER_LIGHT = NSColor(srgbRed: 0xa7 / 255, green: 0x61 / 255, blue: 0x1b / 255, alpha: 1)
private let POINTER_DARK = NSColor(srgbRed: 0xcf / 255, green: 0x7b / 255, blue: 0x26 / 255, alpha: 1)

/// The cursor's turn about its tip, in radians, a while after it came to rest: one smooth sway one way and back the other each `CURSOR_SWAY_SECONDS`, from upright.
private func swayAngle(sinceRest: TimeInterval) -> CGFloat {
    guard sinceRest > 0 else { return 0 }
    // Note that the sway turns counterclockwise first on the window server's points, whose y runs down, as the browser's does on the page.
    return -CGFloat(CURSOR_SWAY_DEGREES * .pi / 180 * sin(2 * .pi * sinceRest / CURSOR_SWAY_SECONDS))
}

/// The pointer's color for the Mac's appearance, which the windows under it follow.
private func pointerColor() -> NSColor {
    NSApp.effectiveAppearance.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua ? POINTER_DARK : POINTER_LIGHT
}

/// The tag that names an agent's cursor while another agent's cursor shows too: where it stands from the arrow's tip, its height, its font, the room either side of its words, and the most its words may take before they are cut short.
private let TAG_OFFSET = CGPoint(x: 12, y: 15)
private let TAG_HEIGHT: CGFloat = 18
private let TAG_FONT = NSFont.systemFont(ofSize: 11, weight: .semibold)
private let TAG_PADDING: CGFloat = 7
private let TAG_MAX_WORDS_WIDTH: CGFloat = 180
/// The room the tag's shadow takes past its edge, so the cursor's window never clips it.
private let TAG_SHADOW_ROOM: CGFloat = 4

/// Whose cursor a request moves: the agent by its id, empty for the one cursor of conversations that are no agent's, and the name its tag shows, where the request gives one.
private struct CursorOwner: Sendable {
    let agent: String
    let name: String?
}

private func cursorOwner(_ request: [String: Any]) -> CursorOwner {
    let name = (request["cursor_name"] as? String).map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
    return CursorOwner(agent: (request["cursor_agent"] as? String) ?? "", name: name?.isEmpty == false ? name : nil)
}

/// The tag's words as drawn, cut short with an ellipsis past the most they may take, and the tag's box from the arrow's tip.
private func tagLayout(_ name: String) -> (words: NSAttributedString, box: CGRect) {
    let style = NSMutableParagraphStyle()
    style.lineBreakMode = .byTruncatingTail
    let words = NSAttributedString(
        string: name, attributes: [.font: TAG_FONT, .foregroundColor: NSColor.white, .paragraphStyle: style])
    let width = min(ceil(words.size().width), TAG_MAX_WORDS_WIDTH)
    return (words, CGRect(x: TAG_OFFSET.x, y: TAG_OFFSET.y, width: width + TAG_PADDING * 2, height: TAG_HEIGHT))
}

/// The cursor's window's size: the arrow's box, and room for its tag beside it where it is named.
private func cursorBox(named name: String?) -> CGSize {
    guard let name else { return CURSOR_BOX }
    let tag = tagLayout(name).box.offsetBy(dx: CURSOR_TIP.x, dy: CURSOR_TIP.y)
    return CGSize(
        width: max(CURSOR_BOX.width, tag.maxX + TAG_SHADOW_ROOM), height: max(CURSOR_BOX.height, tag.maxY + TAG_SHADOW_ROOM))
}

/**
 An agent's pointer as the browser's is drawn: the same rounded arrow in a
 16-point box, its tip near the box's top left, in the accent with a white
 edge and a soft shadow, and a ring that ripples out from its tip as a press
 lands. While another agent's cursor shows too, a tag in the same accent
 names the agent beside the arrow, standing still while the arrow sways.
 */
private final class AgentCursorView: NSView {
    private let track: CursorTrack
    /// The agent's name, which its tag shows; none draws no tag.
    var name: String?

    init(frame: NSRect, track: CursorTrack) {
        self.track = track
        super.init(frame: frame)
    }

    required init?(coder: NSCoder) { nil }

    override var isFlipped: Bool { true }

    /// The browser pointer's path (`recording-cursor.ts`), its tip at the origin.
    private static func arrow() -> NSBezierPath {
        let path = NSBezierPath()
        path.move(to: CGPoint(x: 0, y: 0))
        path.line(to: CGPoint(x: 12.07, y: 4.16))
        path.curve(to: CGPoint(x: 12.56, y: 5.58), controlPoint1: CGPoint(x: 13.49, y: 4.65), controlPoint2: CGPoint(x: 13.65, y: 5.12))
        path.line(to: CGPoint(x: 7.64, y: 7.64))
        path.line(to: CGPoint(x: 5.58, y: 12.56))
        path.curve(to: CGPoint(x: 4.16, y: 12.07), controlPoint1: CGPoint(x: 5.12, y: 13.65), controlPoint2: CGPoint(x: 4.65, y: 13.49))
        path.close()
        return path
    }

    override func draw(_ dirtyRect: NSRect) {
        // Note that a lone cursor stays a bare arrow: the tag only tells cursors apart, so it shows while another agent's shows too.
        if let name, agentCursors.showing > 1 { drawTag(name) }
        let arrow = Self.arrow()
        let angle = track.at(ProcessInfo.processInfo.systemUptime)?.angle ?? 0
        arrow.transform(using: AffineTransform(rotationByRadians: angle))
        arrow.transform(using: AffineTransform(translationByX: CURSOR_TIP.x, byY: CURSOR_TIP.y))
        arrow.lineJoinStyle = .round
        arrow.lineWidth = 2.4
        NSGraphicsContext.saveGraphicsState()
        let shadow = NSShadow()
        shadow.shadowOffset = NSSize(width: 0, height: -1)
        shadow.shadowBlurRadius = 1.5
        shadow.shadowColor = NSColor.black.withAlphaComponent(0.35)
        shadow.set()
        NSColor.white.setStroke()
        arrow.stroke()
        NSGraphicsContext.restoreGraphicsState()
        pointerColor().setFill()
        arrow.fill()
    }

    /// The tag naming the agent: a pill in the pointer's accent, its words in white, under and right of the arrow's tail.
    private func drawTag(_ name: String) {
        let layout = tagLayout(name)
        let box = layout.box.offsetBy(dx: CURSOR_TIP.x, dy: CURSOR_TIP.y)
        let pill = NSBezierPath(roundedRect: box, xRadius: TAG_HEIGHT / 2, yRadius: TAG_HEIGHT / 2)
        NSGraphicsContext.saveGraphicsState()
        let shadow = NSShadow()
        shadow.shadowOffset = NSSize(width: 0, height: -1)
        shadow.shadowBlurRadius = 3
        shadow.shadowColor = NSColor.black.withAlphaComponent(0.25)
        shadow.set()
        pointerColor().setFill()
        pill.fill()
        NSGraphicsContext.restoreGraphicsState()
        let lineHeight = ceil(TAG_FONT.ascender - TAG_FONT.descender + TAG_FONT.leading)
        let words = CGRect(
            x: box.minX + TAG_PADDING, y: box.minY + (box.height - lineHeight) / 2,
            width: box.width - TAG_PADDING * 2, height: lineHeight)
        layout.words.draw(with: words, options: [.usesLineFragmentOrigin, .truncatesLastVisibleLine])
    }

    /// A ring rippling out from the tip, as the browser's pointer ripples as a press lands.
    func ripple() {
        wantsLayer = true
        guard let layer else { return }
        let ring = CAShapeLayer()
        ring.path = CGPath(
            ellipseIn: CGRect(x: -RIPPLE_RADIUS, y: -RIPPLE_RADIUS, width: RIPPLE_RADIUS * 2, height: RIPPLE_RADIUS * 2),
            transform: nil)
        ring.position = CURSOR_TIP
        ring.fillColor = nil
        ring.strokeColor = pointerColor().cgColor
        ring.lineWidth = RIPPLE_LINE
        layer.addSublayer(ring)
        CATransaction.begin()
        CATransaction.setCompletionBlock { ring.removeFromSuperlayer() }
        let grow = CABasicAnimation(keyPath: "transform.scale")
        grow.fromValue = RIPPLE_FROM
        grow.toValue = RIPPLE_TO
        let fade = CABasicAnimation(keyPath: "opacity")
        fade.fromValue = 1
        fade.toValue = 0
        let both = CAAnimationGroup()
        both.animations = [grow, fade]
        both.duration = CURSOR_GLIDE_SECONDS * 1.6
        both.timingFunction = CAMediaTimingFunction(name: .easeOut)
        ring.opacity = 0
        ring.add(both, forKey: "ripple")
        CATransaction.commit()
    }
}

/**
 Where one agent's cursor stands, as a recording draws it into its frames:
 the glide it is on, the last press, and whether it shows. The cursor's
 window is no part of a recording of one window, so a recording draws the
 pointer itself, as the browser's draws it into the page
 (`recording-cursor.ts`). Note that the main actor writes it and a
 recording's frame queue reads it, so every touch holds the lock.
 */
private final class CursorTrack: @unchecked Sendable {
    private let lock = NSLock()
    private var from: CGPoint?
    private var to: CGPoint?
    private var glidedAt: TimeInterval = 0
    private var pressedAt: TimeInterval?
    private var shownUntil: TimeInterval = 0
    /// Whether the Mac asks for reduced motion, as last read on the main actor, which holds the cursor upright.
    private var still = false

    /// Where the cursor stands at the instant given, on the window server's points, its top left the main display's, with how long since its last press and its turn about its tip; nothing where it shows nowhere.
    func at(_ now: TimeInterval) -> (point: CGPoint, sincePress: TimeInterval?, angle: CGFloat)? {
        lock.lock()
        defer { lock.unlock() }
        guard let to, now < shownUntil else { return nil }
        let start = from ?? to
        let share = min(max((now - glidedAt) / CURSOR_GLIDE_SECONDS, 0), 1)
        let point = CGPoint(x: start.x + (to.x - start.x) * share, y: start.y + (to.y - start.y) * share)
        let angle = still ? 0 : swayAngle(sinceRest: now - glidedAt - CURSOR_GLIDE_SECONDS)
        return (point, pressedAt.map { now - $0 }, angle)
    }

    func glide(to point: CGPoint, at now: TimeInterval, still reduced: Bool) {
        lock.lock()
        defer { lock.unlock() }
        still = reduced
        let showing = to != nil && now < shownUntil
        from = showing ? at(unlocked: now) : point
        to = point
        glidedAt = now
        shownUntil = now + CURSOR_GLIDE_SECONDS + CURSOR_HOLD_SECONDS + CURSOR_GLIDE_SECONDS
    }

    /// Where the cursor comes to rest at the instant given, the end of the glide it is on, on the window server's points; nothing where it shows nowhere.
    func standing(at now: TimeInterval) -> CGPoint? {
        lock.lock()
        defer { lock.unlock() }
        guard let to, now < shownUntil else { return nil }
        return to
    }

    /// The cursor kept where it stands for a hold more from the instant given, as a read while it shows keeps it; nothing where it shows nowhere.
    func hold(at now: TimeInterval) {
        lock.lock()
        defer { lock.unlock() }
        guard to != nil, now < shownUntil else { return }
        shownUntil = max(shownUntil, now + CURSOR_HOLD_SECONDS + CURSOR_GLIDE_SECONDS)
    }

    /// The cursor shown nowhere from the instant given, as the agent's turn ends.
    func release(at now: TimeInterval) {
        lock.lock()
        defer { lock.unlock() }
        shownUntil = min(shownUntil, now)
    }

    func press(at now: TimeInterval) {
        lock.lock()
        defer { lock.unlock() }
        pressedAt = now
    }

    /// Where the glide stands at the instant given, for a caller already holding the lock.
    private func at(unlocked now: TimeInterval) -> CGPoint? {
        guard let to else { return nil }
        let start = from ?? to
        let share = min(max((now - glidedAt) / CURSOR_GLIDE_SECONDS, 0), 1)
        return CGPoint(x: start.x + (to.x - start.x) * share, y: start.y + (to.y - start.y) * share)
    }
}

/**
 Each agent's cursor's track, by the agent's id, empty for the one cursor of
 conversations that are no agent's. Note that a track is kept once made,
 a handful of numbers, so a recording keeps drawing its agent's cursor
 though the cursor's window is put away and made again; and that a
 recording's frame queue reads it, so every touch holds the lock.
 */
private final class CursorTracks: @unchecked Sendable {
    private let lock = NSLock()
    private var tracks: [String: CursorTrack] = [:]

    func track(_ agent: String) -> CursorTrack {
        lock.lock()
        defer { lock.unlock() }
        if let track = tracks[agent] { return track }
        let made = CursorTrack()
        tracks[agent] = made
        return made
    }
}

private let cursorTracks = CursorTracks()

/// One agent's cursor's window: borderless, clear, taking no clicks, on every space, and stacked just above
/// the window of the app the agent is in, so a window that covers that app's covers the cursor too.
@MainActor
private final class AgentCursor {
    let track: CursorTrack
    /// The agent's name, which the cursor's tag shows while another agent's cursor shows too.
    private var name: String?
    private var panel: NSPanel?
    /// The window of the app the agent is in, which the cursor stands just above.
    private var over: CGWindowID?
    /// What tells the cursor an app came forward, went back, hid or came back, so it is stacked again above its window.
    private var watching: [NSObjectProtocol] = []
    private var fade: Task<Void, Never>?
    /// The redraws that sway the cursor while it stands, for as long as it shows.
    private var swaying: Task<Void, Never>?
    /// How many times the cursor was brought in, so a fade that ends after the cursor was brought back leaves its window be.
    private var shownTimes = 0
    /// What a fade that ends with the cursor put away does: forgets the cursor, so its window and watchers go.
    var onGone: (() -> Void)?

    init(track: CursorTrack) {
        self.track = track
    }

    /// Whether the cursor stands on the screen now: shown, and not taken off behind its app's hidden window.
    var onScreen: Bool {
        guard let panel else { return false }
        return panel.isVisible && panel.alphaValue > 0
    }

    private func made() -> NSPanel {
        if let panel { return panel }
        let box = cursorBox(named: name)
        let made = NSPanel(
            contentRect: NSRect(origin: .zero, size: box), styleMask: [.borderless, .nonactivatingPanel],
            backing: .buffered, defer: false)
        made.isOpaque = false
        made.backgroundColor = .clear
        made.hasShadow = false
        made.ignoresMouseEvents = true
        // Note that the cursor stands among apps' windows rather than over them all, so it goes behind whatever covers the app it is in.
        made.level = .normal
        made.hidesOnDeactivate = false
        made.collectionBehavior = [.canJoinAllSpaces, .stationary, .ignoresCycle, .fullScreenAuxiliary]
        let view = AgentCursorView(frame: NSRect(origin: .zero, size: box), track: track)
        view.name = name
        made.contentView = view
        panel = made
        watchApps()
        return made
    }

    /// The agent named as its tag shows it, the cursor's window resized about the arrow's tip to hold the tag; a request that names none keeps the name it had.
    func named(_ given: String?) {
        guard let given, given != name else { return }
        name = given
        guard let panel, let view = panel.contentView as? AgentCursorView else { return }
        view.name = given
        let box = cursorBox(named: given)
        // Note that the window grows from its top left, where the arrow's tip stands, which the window server's bottom-left origin moves by the change in height.
        let frame = panel.frame
        panel.setFrame(
            NSRect(x: frame.minX, y: frame.maxY - box.height, width: box.width, height: box.height), display: false)
        view.setFrameSize(box)
        view.needsDisplay = true
    }

    /// Stacks the cursor again whenever an app comes forward, hides or comes back, or the space shown changes, since each reorders the windows around the app the agent is in.
    private func watchApps() {
        let center = NSWorkspace.shared.notificationCenter
        let moves = [
            NSWorkspace.didActivateApplicationNotification, NSWorkspace.didHideApplicationNotification,
            NSWorkspace.didUnhideApplicationNotification, NSWorkspace.activeSpaceDidChangeNotification,
        ]
        watching = moves.map { name in
            center.addObserver(forName: name, object: nil, queue: .main) { [weak self] _ in
                Task { @MainActor in self?.stack() }
            }
        }
    }

    /// The cursor stood just above the window of the app the agent is in, or taken off the screen while that window is
    /// not on it, as a hidden or minimized app's is; it keeps its place and fade, so it comes back as the window does.
    private func stack() {
        guard let panel, panel.alphaValue > 0, let over else { return }
        guard windowOnScreen(over) else { return panel.orderOut(nil) }
        panel.order(.above, relativeTo: Int(over))
    }

    /// The press landing where the cursor stands, its ring rippling out.
    func press() {
        (panel?.contentView as? AgentCursorView)?.ripple()
        track.press(at: ProcessInfo.processInfo.systemUptime)
    }

    /// The cursor glided to a point on the screen, in the window server's coordinates, its top left the main display's.
    func glide(to point: CGPoint, over window: CGWindowID) {
        let panel = made()
        over = window
        shownTimes += 1
        track.glide(
            to: point, at: ProcessInfo.processInfo.systemUptime,
            still: NSWorkspace.shared.accessibilityDisplayShouldReduceMotion)
        let height = NSScreen.screens.first?.frame.height ?? 0
        let box = panel.frame.size
        let origin = CGPoint(x: point.x - CURSOR_TIP.x, y: height - point.y - box.height + CURSOR_TIP.y)
        if !panel.isVisible || panel.alphaValue < 1 {
            panel.setFrameOrigin(origin)
            panel.alphaValue = 1
            stack()
        } else {
            stack()
            // Note that the window glides by its whole frame, because a window's animator moves it by its frame alone and drops a bare origin.
            NSAnimationContext.runAnimationGroup { context in
                context.duration = CURSOR_GLIDE_SECONDS
                panel.animator().setFrame(NSRect(origin: origin, size: box), display: false)
            }
        }
        if swaying == nil {
            swaying = Task { @MainActor [weak self] in
                var frame = 0
                while !Task.isCancelled {
                    // Note that a cursor faded out, or not yet shown, is never redrawn; one shown is redrawn each frame, which also shows or hides its tag as other agents' cursors come and go.
                    if let panel = self?.panel, panel.isVisible, panel.alphaValue > 0 {
                        panel.contentView?.needsDisplay = true
                    }
                    // Note that it is stacked again a few times a second too, because a window minimized or restored while its app stays active tells no notification.
                    frame += 1
                    if frame % CURSOR_RESTACK_FRAMES == 0 { self?.stack() }
                    try? await Task.sleep(nanoseconds: CURSOR_FRAME_NANOSECONDS)
                }
            }
        }
        fadeAfter(CURSOR_GLIDE_SECONDS + CURSOR_HOLD_SECONDS)
    }

    /// The cursor brought in resting at a point, with no press, where it shows nowhere yet, as an app's first read brings it; where it already stands, it stays there for a hold more, so an agent that only reads keeps it.
    func appear(at point: CGPoint, over window: CGWindowID) {
        guard let panel, panel.isVisible, panel.alphaValue > 0, over == window else {
            return glide(to: point, over: window)
        }
        track.hold(at: ProcessInfo.processInfo.systemUptime)
        fadeAfter(CURSOR_HOLD_SECONDS)
    }

    /// The cursor put away once it has stood the seconds given with nothing keeping it, the hold before it called off.
    private func fadeAfter(_ seconds: TimeInterval) {
        fade?.cancel()
        fade = Task { @MainActor [weak self] in
            try? await Task.sleep(nanoseconds: UInt64(seconds * 1_000_000_000))
            guard !Task.isCancelled else { return }
            self?.hide()
        }
    }

    /// The cursor put away at once, as the agent's turn ends: it fades where it stands, and a recording stops drawing it.
    func release() {
        fade?.cancel()
        fade = nil
        track.release(at: ProcessInfo.processInfo.systemUptime)
        hide()
    }

    /// The cursor faded where it stands, its sway stopped, and once faded, its window closed and the cursor forgotten.
    private func hide() {
        swaying?.cancel()
        swaying = nil
        guard let panel, panel.alphaValue > 0 else { return }
        // Note that a cursor taken off the screen behind a hidden app is faded too, so the app coming back never brings back a cursor put away.
        guard panel.isVisible else {
            panel.alphaValue = 0
            return gone()
        }
        let shown = shownTimes
        // Note that the completion is named, because inside a task the bare form is the one that awaits.
        NSAnimationContext.runAnimationGroup({ context in
            context.duration = CURSOR_GLIDE_SECONDS
            panel.animator().alphaValue = 0
        }, completionHandler: { [weak self] in
            // Note that a cursor brought back while it faded keeps its window.
            Task { @MainActor in
                guard let self, self.shownTimes == shown else { return }
                self.gone()
            }
        })
    }

    /// The cursor's window closed and its watchers ended, since an agent done with the Mac may never act on it again; its next action makes the cursor afresh.
    private func gone() {
        let center = NSWorkspace.shared.notificationCenter
        watching.forEach { center.removeObserver($0) }
        watching = []
        panel?.orderOut(nil)
        panel = nil
        onGone?()
    }
}

/// Every agent's cursor on the Mac, by the agent's id, each made as the agent first moves it and forgotten once put away.
@MainActor
private final class AgentCursors {
    private var cursors: [String: AgentCursor] = [:]

    /// How many agents' cursors stand on the screen now, which a cursor's tag shows only beside another.
    var showing: Int { cursors.values.filter(\.onScreen).count }

    /// The owner's cursor, made where it has none, named as the request names the agent.
    func cursor(_ owner: CursorOwner) -> AgentCursor {
        let cursor = cursors[owner.agent] ?? made(owner.agent)
        cursor.named(owner.name)
        return cursor
    }

    /// The agent's cursor put away, where it has one.
    func release(_ agent: String) {
        cursors[agent]?.release()
    }

    private func made(_ agent: String) -> AgentCursor {
        let cursor = AgentCursor(track: cursorTracks.track(agent))
        cursor.onGone = { [weak self, weak cursor] in
            guard let self, let cursor, self.cursors[agent] === cursor else { return }
            self.cursors[agent] = nil
        }
        cursors[agent] = cursor
        return cursor
    }
}

@MainActor private let agentCursors = AgentCursors()

/// The agent's cursor glided to `point` over the app's window, and a moment let pass so it has arrived as the action lands, which its ring ripples for.
private func cursorTo(_ point: CGPoint, over window: CGWindowID, for owner: CursorOwner) async {
    await MainActor.run { agentCursors.cursor(owner).glide(to: point, over: window) }
    try? await Task.sleep(nanoseconds: UInt64(CURSOR_GLIDE_SECONDS * 1_000_000_000))
    await MainActor.run { agentCursors.cursor(owner).press() }
}

// MARK: - Input

private let BUTTON = (left: "left", right: "right", middle: "middle")

private func mouseTypes(_ button: String) -> (down: CGEventType, up: CGEventType, drag: CGEventType, button: CGMouseButton) {
    switch button {
    case BUTTON.right: return (.rightMouseDown, .rightMouseUp, .rightMouseDragged, .right)
    case BUTTON.middle: return (.otherMouseDown, .otherMouseUp, .otherMouseDragged, .center)
    default: return (.leftMouseDown, .leftMouseUp, .leftMouseDragged, .left)
    }
}

// Note that these are the window fields a window server event carries, which aim it at one window rather than whatever lies under the point.
private let WINDOW_UNDER_POINTER = CGEventField(rawValue: 91)!
private let WINDOW_THAT_HANDLES = CGEventField(rawValue: 92)!

/// Sets where in its window an event lands. Note that this is the window server's own call, exported by CoreGraphics but not declared in its headers, and that an app in the background drops a mouse event posted to it without it.
@_silgen_name("CGEventSetWindowLocation")
private func setWindowLocation(_ event: CGEvent, _ point: CGPoint)

private func post(_ event: CGEvent?, to session: AppSession) {
    guard let event else { return }
    event.setIntegerValueField(WINDOW_UNDER_POINTER, value: Int64(session.windowID))
    event.setIntegerValueField(WINDOW_THAT_HANDLES, value: Int64(session.windowID))
    let global = event.location
    setWindowLocation(event, CGPoint(x: global.x - session.windowFrame.minX, y: global.y - session.windowFrame.minY))
    event.postToPid(session.pid)
}

private let source = CGEventSource(stateID: .privateState)

private func appKitType(_ type: CGEventType) -> NSEvent.EventType {
    switch type {
    case .leftMouseDown: return .leftMouseDown
    case .leftMouseUp: return .leftMouseUp
    case .rightMouseDown: return .rightMouseDown
    case .rightMouseUp: return .rightMouseUp
    case .otherMouseDown: return .otherMouseDown
    case .otherMouseUp: return .otherMouseUp
    case .leftMouseDragged: return .leftMouseDragged
    case .rightMouseDragged: return .rightMouseDragged
    default: return .otherMouseDragged
    }
}

private var eventNumber = 0

/// A mouse event as AppKit builds one for a window: aimed at the window by its number, at a point in its own coordinates.
private func mouseEvent(_ type: CGEventType, at point: CGPoint, session: AppSession, clicks: Int) -> CGEvent? {
    eventNumber += 1
    let frame = session.windowFrame
    let inWindow = NSPoint(x: point.x - frame.minX, y: frame.height - (point.y - frame.minY))
    let event = NSEvent.mouseEvent(
        with: appKitType(type), location: inWindow, modifierFlags: [],
        timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: Int(session.windowID), context: nil,
        eventNumber: eventNumber, clickCount: clicks, pressure: type == .leftMouseUp ? 0 : 1)?.cgEvent
    event?.location = point
    return event
}

private func clickPoint(_ point: CGPoint, session: AppSession, button: String, count: Int) {
    let types = mouseTypes(button)
    for click in 1...max(1, count) {
        for type in [types.down, types.up] {
            let event = mouseEvent(type, at: point, session: session, clicks: click)
            event?.setIntegerValueField(.mouseEventClickState, value: Int64(click))
            post(event, to: session)
        }
    }
}

private func click(_ request: [String: Any]) async throws -> [String: Any] {
    try requireAccessibility()
    let app = try actedApp(request)
    let current = try session(app)
    let button = (request["mouse_button"] as? String) ?? BUTTON.left
    let count = min(max(integer(request, "click_count") ?? 1, 1), MAX_CLICKS)
    if let index = integer(request, "element_index") {
        let element = try current.element(index)
        let cursorAt = current.cursorPoint(index)
        if let point = cursorAt { await cursorTo(point, over: current.windowID, for: cursorOwner(request)) }
        // Note that a plain press goes through Accessibility, which needs no point and no focus, before an event is aimed at the element's center.
        if button == BUTTON.left, count == 1 {
            let pressed = AXUIElementPerformAction(element, kAXPressAction as CFString)
            if pressed == .success { return actedAnswer("pressed", cursorAt: cursorAt, on: current) }
            // Note that only an element that offers no press is clicked at its center instead; any other failure may have pressed it already, so it is answered rather than pressed twice.
            guard pressed == .actionUnsupported else {
                throw HelperError(
                    kind: ERROR_KIND.failed,
                    message: "Element \(index) did not confirm its press (\(pressed.rawValue)); read the app again to see whether it took it.")
            }
        }
        clickPoint(try current.center(index), session: current, button: button, count: count)
        return actedAnswer("clicked", cursorAt: cursorAt, on: current)
    }
    guard let x = number(request, "x"), let y = number(request, "y") else {
        throw HelperError(kind: ERROR_KIND.badRequest, message: "Give an element_index, or x and y.")
    }
    let point = current.point(x: x, y: y)
    await cursorTo(point, over: current.windowID, for: cursorOwner(request))
    clickPoint(point, session: current, button: button, count: count)
    return actedAnswer("clicked", cursorAt: point, on: current)
}

private func typeText(_ request: [String: Any]) async throws -> [String: Any] {
    try requireAccessibility()
    let app = try actedApp(request)
    let current = try session(app)
    let words = try string(request, "text")
    for character in words {
        let units = Array(String(character).utf16)
        for down in [true, false] {
            let event = CGEvent(keyboardEventSource: source, virtualKey: 0, keyDown: down)
            event?.keyboardSetUnicodeString(stringLength: units.count, unicodeString: units)
            post(event, to: current)
        }
    }
    return ["done": "typed"]
}

private let KEY_CODES: [String: CGKeyCode] = [
    "a": 0, "s": 1, "d": 2, "f": 3, "h": 4, "g": 5, "z": 6, "x": 7, "c": 8, "v": 9, "b": 11,
    "q": 12, "w": 13, "e": 14, "r": 15, "y": 16, "t": 17, "1": 18, "2": 19, "3": 20, "4": 21,
    "6": 22, "5": 23, "=": 24, "9": 25, "7": 26, "-": 27, "8": 28, "0": 29, "]": 30, "o": 31,
    "u": 32, "[": 33, "i": 34, "p": 35, "l": 37, "j": 38, "'": 39, "k": 40, ";": 41, "\\": 42,
    ",": 43, "/": 44, "n": 45, "m": 46, ".": 47, "`": 50,
    "return": 36, "enter": 36, "kp_enter": 76, "tab": 48, "space": 49, "backspace": 51,
    "delete": 117, "escape": 53, "esc": 53, "left": 123, "right": 124, "down": 125, "up": 126,
    "home": 115, "end": 119, "page_up": 116, "prior": 116, "page_down": 121, "next": 121,
    "f1": 122, "f2": 120, "f3": 99, "f4": 118, "f5": 96, "f6": 97, "f7": 98, "f8": 100,
    "f9": 101, "f10": 109, "f11": 103, "f12": 111,
]

private let MODIFIER_FLAGS: [String: CGEventFlags] = [
    "super": .maskCommand, "cmd": .maskCommand, "command": .maskCommand, "meta": .maskCommand,
    "ctrl": .maskControl, "control": .maskControl,
    "alt": .maskAlternate, "option": .maskAlternate,
    "shift": .maskShift, "fn": .maskSecondaryFn,
]

/// Reads an xdotool-style chord, such as `super+c`, `shift+Tab`, or `Return`, into a key and its modifiers.
private func chord(_ name: String) throws -> (key: CGKeyCode, flags: CGEventFlags) {
    var parts = name.split(separator: "+").map { $0.lowercased() }
    guard let last = parts.popLast(), let key = KEY_CODES[last] else {
        throw HelperError(kind: ERROR_KIND.badRequest, message: "\(name) is not a key this helper knows.")
    }
    var flags: CGEventFlags = []
    for part in parts {
        guard let flag = MODIFIER_FLAGS[part] else {
            throw HelperError(kind: ERROR_KIND.badRequest, message: "\(part) is not a modifier this helper knows.")
        }
        flags.insert(flag)
    }
    return (key, flags)
}

private func pressKey(_ request: [String: Any]) async throws -> [String: Any] {
    try requireAccessibility()
    let app = try actedApp(request)
    let current = try session(app)
    let pressed = try chord(try string(request, "key"))
    for down in [true, false] {
        let event = CGEvent(keyboardEventSource: source, virtualKey: pressed.key, keyDown: down)
        event?.flags = pressed.flags
        post(event, to: current)
    }
    return ["done": "pressed"]
}

private let DIRECTION = (up: "up", down: "down", left: "left", right: "right")

private func scroll(_ request: [String: Any]) async throws -> [String: Any] {
    try requireAccessibility()
    let app = try actedApp(request)
    let current = try session(app)
    let index = integer(request, "element_index")
    let point: CGPoint
    if let index {
        point = try current.center(index)
    } else {
        point = CGPoint(x: current.windowFrame.midX, y: current.windowFrame.midY)
    }
    let direction = (request["direction"] as? String) ?? DIRECTION.down
    let pages = min(max(number(request, "pages") ?? 1, 0), MAX_PAGES)
    let lines = Int32(max(1, (pages.isFinite ? pages : 1) * Double(LINES_PER_PAGE)))
    let vertical: Int32 = direction == DIRECTION.up ? lines : direction == DIRECTION.down ? -lines : 0
    let horizontal: Int32 = direction == DIRECTION.left ? lines : direction == DIRECTION.right ? -lines : 0
    await cursorTo(point, over: current.windowID, for: cursorOwner(request))
    let event = CGEvent(
        scrollWheelEvent2Source: source, units: .line, wheelCount: 2, wheel1: vertical, wheel2: horizontal,
        wheel3: 0)
    event?.location = point
    post(event, to: current)
    return actedAnswer("scrolled", cursorAt: point, on: current)
}

private func drag(_ request: [String: Any]) async throws -> [String: Any] {
    try requireAccessibility()
    let app = try actedApp(request)
    let current = try session(app)
    guard
        let fromX = number(request, "from_x"), let fromY = number(request, "from_y"),
        let toX = number(request, "to_x"), let toY = number(request, "to_y")
    else { throw HelperError(kind: ERROR_KIND.badRequest, message: "Give from_x, from_y, to_x, and to_y.") }
    let from = current.point(x: fromX, y: fromY)
    let to = current.point(x: toX, y: toY)
    let types = mouseTypes(BUTTON.left)
    let owner = cursorOwner(request)
    await cursorTo(from, over: current.windowID, for: owner)
    post(mouseEvent(types.down, at: from, session: current, clicks: 1), to: current)
    let steps = 12
    for step in 1...steps {
        let along = Double(step) / Double(steps)
        let point = CGPoint(x: from.x + (to.x - from.x) * along, y: from.y + (to.y - from.y) * along)
        await MainActor.run { agentCursors.cursor(owner).glide(to: point, over: current.windowID) }
        post(mouseEvent(types.drag, at: point, session: current, clicks: 1), to: current)
        try await Task.sleep(nanoseconds: 10_000_000)
    }
    post(mouseEvent(types.up, at: to, session: current, clicks: 1), to: current)
    return actedAnswer("dragged", cursorAt: to, on: current)
}

private func setValue(_ request: [String: Any]) async throws -> [String: Any] {
    try requireAccessibility()
    let app = try actedApp(request)
    let current = try session(app)
    let index = integer(request, "element_index") ?? -1
    let element = try current.element(index)
    let value = (request["value"] as? String) ?? ""
    let cursorAt = current.cursorPoint(index)
    if let point = cursorAt { await cursorTo(point, over: current.windowID, for: cursorOwner(request)) }
    let result = AXUIElementSetAttributeValue(element, kAXValueAttribute as CFString, value as CFString)
    guard result == .success else {
        throw HelperError(kind: ERROR_KIND.failed, message: "The element did not take the value (\(result.rawValue)).")
    }
    return actedAnswer("set", cursorAt: cursorAt, on: current)
}

private func performSecondaryAction(_ request: [String: Any]) async throws -> [String: Any] {
    try requireAccessibility()
    let app = try actedApp(request)
    let current = try session(app)
    let index = integer(request, "element_index") ?? -1
    let element = try current.element(index)
    let action = try string(request, "action")
    guard actions(element).contains(action) else {
        throw HelperError(kind: ERROR_KIND.badRequest, message: "The element offers no \(action) action.")
    }
    let cursorAt = current.cursorPoint(index)
    if let point = cursorAt { await cursorTo(point, over: current.windowID, for: cursorOwner(request)) }
    let result = AXUIElementPerformAction(element, action as CFString)
    guard result == .success else {
        throw HelperError(kind: ERROR_KIND.failed, message: "The element refused \(action) (\(result.rawValue)).")
    }
    return actedAnswer("performed", cursorAt: cursorAt, on: current)
}

// MARK: - The window after an action

/// How long an action is given to settle before its window is captured: a quarter second is macOS's standard
/// animation (`NSAnimationContext`'s default duration), so a pressed button's highlight, a menu opening, or a sheet
/// sliding in has drawn by then, with a few frames to spare, while the agent waits no longer than a glance.
private let SETTLE_SECONDS = 0.3

/**
 The window an action acted on as it settled, at the edge and quality the
 request's `shot` asks for; nothing where it asks for none, or where the
 window the read captured can't be captured again as it stood, as when the
 action closed it, moved it, or sent it to another Space. Note that a moved
 window is passed over, because the agent's cursor is answered as a share of
 the read's window, and over a picture of another frame it would land on the
 wrong spot; the next read catches the preview up.
 */
private func settledShot(_ request: [String: Any], on current: AppSession) async -> [String: Any]? {
    guard let asked = request["shot"] as? [String: Any] else { return nil }
    try? await Task.sleep(nanoseconds: UInt64(SETTLE_SECONDS * 1_000_000_000))
    guard
        CGPreflightScreenCaptureAccess(),
        let content = try? await SCShareableContent.excludingDesktopWindows(true, onScreenWindowsOnly: true),
        let window = content.windows.first(where: { $0.windowID == current.windowID }),
        sameFrame(window.frame, current.windowFrame),
        let image = try? await capture(window)
    else { return nil }
    return jpegBase64(
        image, edge: min(max(integer(asked, "edge") ?? 2560, MIN_SHOT_EDGE), 4096),
        quality: min(max(number(asked, "quality") ?? 0.8, 0.1), 1))
}

/// An action that can change its app's window, its answer carrying the window as it settled where the request asks
/// for it. Note that the picture never fails the action, which has already landed: one that can't be taken is left out.
private func settling(
    _ action: @escaping ([String: Any]) async throws -> [String: Any]
) -> ([String: Any]) async throws -> [String: Any] {
    { request in
        var answer = try await action(request)
        guard
            let app = try? actedApp(request), let current = sessions[app.processIdentifier],
            let shot = await settledShot(request, on: current)
        else { return answer }
        answer["shot"] = shot
        return answer
    }
}

// MARK: - Recording

/// The most frames a second a recording keeps, as the window draws them: a still window draws none, and its last frame holds.
private let RECORDING_FPS = 15
/// A recording's longest edge in pixels, and its bit rate while it records.
private let RECORDING_EDGE = 1600
private let RECORDING_BIT_RATE = 2_500_000
/// How long the last frame is held past the last change, so the video does not end on the very frame that changed.
private let RECORDING_TAIL_SECONDS = 0.5
/// The longest edges a recording past its byte bound is made again at, each at the bit rate that bound leaves, until one fits.
private let RECORDING_SHRINK_EDGES = [1280, 960, 720]
/// The share of the byte bound a made-again recording aims at, leaving room for the bit rate to run over.
private let RECORDING_SHRINK_SHARE = 0.85

/// Where a recording is kept on this Mac: one folder, cleared as the next recording starts, so its frames and video stay on disk until then.
private let RECORDING_FOLDER = FileManager.default.temporaryDirectory
    .appendingPathComponent("vespin-computer-recording", isDirectory: true)
/// The video as captured, and as kept once it fits.
private let CAPTURED_URL = RECORDING_FOLDER.appendingPathComponent("captured.mp4")
private let KEPT_URL = RECORDING_FOLDER.appendingPathComponent("recording.mp4")
private let SMALLER_URL = RECORDING_FOLDER.appendingPathComponent("smaller.mp4")

/// An H.264 encoding at a size and bit rate, its index ahead of its media once written, as every player streams it.
private func h264Settings(width: Int, height: Int, bitRate: Int) -> [String: Any] {
    [
        AVVideoCodecKey: AVVideoCodecType.h264,
        AVVideoWidthKey: width,
        AVVideoHeightKey: height,
        AVVideoScalingModeKey: AVVideoScalingModeResizeAspect,
        AVVideoCompressionPropertiesKey: [
            AVVideoAverageBitRateKey: bitRate,
            AVVideoProfileLevelKey: AVVideoProfileLevelH264HighAutoLevel,
            AVVideoMaxKeyFrameIntervalDurationKey: 2,
            AVVideoAllowFrameReorderingKey: false,
            AVVideoExpectedSourceFrameRateKey: RECORDING_FPS,
        ],
    ]
}

/// A size fit inside `edge` on its longest side, each side even, as 4:2:0 H.264 needs.
private func evenSize(width: Double, height: Double, edge: Int) -> (width: Int, height: Int) {
    let scale = min(1, Double(edge) / max(width, height, 1))
    return (max(2, Int(width * scale) / 2 * 2), max(2, Int(height * scale) / 2 * 2))
}

/// Whether a frame ScreenCaptureKit handed over is one the window drew, rather than a note that nothing changed.
private func isDrawnFrame(_ buffer: CMSampleBuffer) -> Bool {
    guard
        let attachments = CMSampleBufferGetSampleAttachmentsArray(buffer, createIfNecessary: false)
            as? [[SCStreamFrameInfo: Any]],
        let raw = attachments.first?[SCStreamFrameInfo.status] as? Int,
        let status = SCFrameStatus(rawValue: raw)
    else { return false }
    return status == .complete
}

/// The window's bounds now, on the window server's points, its top left the main display's; nothing where it is gone.
private func windowBounds(_ windowID: CGWindowID) -> CGRect? {
    guard
        let listed = CGWindowListCopyWindowInfo([.optionIncludingWindow], windowID) as? [[String: Any]],
        let bounds = listed.first?[kCGWindowBounds as String] as? NSDictionary,
        let rect = CGRect(dictionaryRepresentation: bounds)
    else { return nil }
    return rect
}

/// Whether the window is on the screen now: not minimized, not of a hidden app, and on the space shown.
private func windowOnScreen(_ windowID: CGWindowID) -> Bool {
    guard let listed = CGWindowListCopyWindowInfo([.optionIncludingWindow], windowID) as? [[String: Any]] else {
        return false
    }
    return (listed.first?[kCGWindowIsOnscreen as String] as? Bool) == true
}

/// How long a press's ring takes to ripple out, as the cursor's window draws it.
private let RIPPLE_SECONDS = CURSOR_GLIDE_SECONDS * 1.6

/**
 The recording agent's cursor drawn into a frame of the window, where it
 stands over the window: the browser pointer's arrow, swaying while it
 rests, and, just after a press, its ring; never its tag, nor another
 agent's cursor.
 The window fills the frame at its own shape, scaled to fit and centered,
 so a point on the window is placed by the window's bounds now, which follow
 it as it moves or resizes. Nothing is drawn where the cursor shows nowhere,
 or off the window.
 */
private func drawCursor(
    into pixels: CVPixelBuffer, window: CGRect, track: CursorTrack, color: CGColor, at now: TimeInterval
) {
    guard let cursor = track.at(now), window.width > 0, window.height > 0 else { return }
    let width = CGFloat(CVPixelBufferGetWidth(pixels))
    let height = CGFloat(CVPixelBufferGetHeight(pixels))
    let scale = min(width / window.width, height / window.height)
    let origin = CGPoint(x: (width - window.width * scale) / 2, y: (height - window.height * scale) / 2)
    let tip = CGPoint(
        x: origin.x + (cursor.point.x - window.minX) * scale, y: origin.y + (cursor.point.y - window.minY) * scale)
    guard tip.x >= 0, tip.y >= 0, tip.x <= width, tip.y <= height else { return }
    CVPixelBufferLockBaseAddress(pixels, [])
    defer { CVPixelBufferUnlockBaseAddress(pixels, []) }
    guard
        let context = CGContext(
            data: CVPixelBufferGetBaseAddress(pixels), width: Int(width), height: Int(height), bitsPerComponent: 8,
            bytesPerRow: CVPixelBufferGetBytesPerRow(pixels), space: CGColorSpaceCreateDeviceRGB(),
            bitmapInfo: CGImageAlphaInfo.premultipliedFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue)
    else { return }
    // Note that the frame's rows run top down, so the context is flipped to place points as the window server does.
    context.translateBy(x: 0, y: height)
    context.scaleBy(x: 1, y: -1)
    context.translateBy(x: tip.x, y: tip.y)
    context.scaleBy(x: scale, y: scale)
    if let since = cursor.sincePress, since < RIPPLE_SECONDS {
        let share = since / RIPPLE_SECONDS
        let radius = RIPPLE_RADIUS * (RIPPLE_FROM + (RIPPLE_TO - RIPPLE_FROM) * share)
        context.setStrokeColor(color.copy(alpha: 1 - share) ?? color)
        context.setLineWidth(RIPPLE_LINE)
        context.strokeEllipse(in: CGRect(x: -radius, y: -radius, width: radius * 2, height: radius * 2))
    }
    // Note that the arrow sways about its tip as the cursor's window draws it, while its ring stays centered there.
    context.rotate(by: cursor.angle)
    let arrow = CGMutablePath()
    arrow.move(to: CGPoint(x: 0, y: 0))
    arrow.addLine(to: CGPoint(x: 12.07, y: 4.16))
    arrow.addCurve(to: CGPoint(x: 12.56, y: 5.58), control1: CGPoint(x: 13.49, y: 4.65), control2: CGPoint(x: 13.65, y: 5.12))
    arrow.addLine(to: CGPoint(x: 7.64, y: 7.64))
    arrow.addLine(to: CGPoint(x: 5.58, y: 12.56))
    arrow.addCurve(to: CGPoint(x: 4.16, y: 12.07), control1: CGPoint(x: 5.12, y: 13.65), control2: CGPoint(x: 4.65, y: 13.49))
    arrow.closeSubpath()
    context.setLineJoin(.round)
    context.setLineWidth(2.4)
    // Note that a shadow's offset ignores the flip, so it falls a point down as the cursor's window draws it.
    context.setShadow(offset: CGSize(width: 0, height: -1), blur: 1.5, color: CGColor(gray: 0, alpha: 0.35))
    context.setStrokeColor(CGColor(gray: 1, alpha: 1))
    context.addPath(arrow)
    context.strokePath()
    context.setShadow(offset: .zero, blur: 0, color: nil)
    context.setFillColor(color)
    context.addPath(arrow)
    context.fillPath()
}

/// How a capture ended: the seconds it ran, or why it came to no video.
private enum CaptureEnd {
    case ran(Double)
    case empty
    case encoder
}

/**
 One recording as it runs: a stream of the one window alone, as a read
 captures it, so no other window, the app's own among them, is ever in its
 frames, with the agent's cursor drawn into each, written frame by frame
 into an H.264 MP4. Note that every frame is handled on its own queue,
 which the end reads through, so a frame never lands in a writer being
 finished.
 */
private final class WindowRecorder: NSObject, SCStreamOutput {
    let width: Int
    let height: Int
    private let windowID: CGWindowID
    private let pointer: CGColor
    /// The recording agent's cursor, the one cursor drawn into its frames.
    private let track: CursorTrack
    private let stream: SCStream
    private let writer: AVAssetWriter
    private let input: AVAssetWriterInput
    private let frames = DispatchQueue(label: "dev.vespin.computer-use.recording")
    private var first: CMTime?
    private var last: CMTime?
    /// When the first frame arrived, on the system's monotonic clock, so the stop holds the last frame for as long as the window stood still after it.
    private var firstUptime: TimeInterval?
    private var ended = false

    init(window: SCWindow, configuration: SCStreamConfiguration, pointer: CGColor, track: CursorTrack) throws {
        width = configuration.width
        height = configuration.height
        windowID = window.windowID
        self.pointer = pointer
        self.track = track
        writer = try AVAssetWriter(outputURL: CAPTURED_URL, fileType: .mp4)
        writer.shouldOptimizeForNetworkUse = true
        input = AVAssetWriterInput(
            mediaType: .video, outputSettings: h264Settings(width: width, height: height, bitRate: RECORDING_BIT_RATE))
        input.expectsMediaDataInRealTime = true
        guard writer.canAdd(input) else {
            throw HelperError(kind: ERROR_KIND.recordingEncoder, message: "The recording could not be encoded.")
        }
        writer.add(input)
        stream = SCStream(
            filter: SCContentFilter(desktopIndependentWindow: window), configuration: configuration, delegate: nil)
        super.init()
        try stream.addStreamOutput(self, type: .screen, sampleHandlerQueue: frames)
    }

    func start() async throws {
        guard writer.startWriting() else {
            throw HelperError(kind: ERROR_KIND.recordingEncoder, message: "The recording could not be encoded.")
        }
        try await stream.startCapture()
    }

    func stream(_ stream: SCStream, didOutputSampleBuffer buffer: CMSampleBuffer, of type: SCStreamOutputType) {
        guard type == .screen, !ended, buffer.isValid, isDrawnFrame(buffer) else { return }
        if let pixels = buffer.imageBuffer, let bounds = windowBounds(windowID) {
            drawCursor(
                into: pixels, window: bounds, track: track, color: pointer, at: ProcessInfo.processInfo.systemUptime)
        }
        let at = buffer.presentationTimeStamp
        if first == nil {
            writer.startSession(atSourceTime: at)
            first = at
            firstUptime = ProcessInfo.processInfo.systemUptime
        }
        guard input.isReadyForMoreMediaData, input.append(buffer) else { return }
        last = at
    }

    /**
     The capture stopped and its video written whole, the last frame held
     until the stop, as the window stood still that long, and for the tail at
     the least; how it ended. Note that a window that does not change draws no
     frame, so the stop's own time, measured from the first frame's arrival,
     is what keeps that stillness in the video rather than cutting it.
     */
    func finish() async -> CaptureEnd {
        let stoppedUptime = ProcessInfo.processInfo.systemUptime
        try? await stream.stopCapture()
        let span: (first: CMTime, last: CMTime, held: TimeInterval)? = frames.sync {
            ended = true
            guard let first, let last, let firstUptime else { return nil }
            return (first, last, stoppedUptime - firstUptime)
        }
        guard let span else {
            writer.cancelWriting()
            return .empty
        }
        let tailed = CMTimeAdd(span.last, CMTime(seconds: RECORDING_TAIL_SECONDS, preferredTimescale: 600))
        let stopped = CMTimeAdd(span.first, CMTime(seconds: span.held, preferredTimescale: 600))
        let end = CMTimeMaximum(tailed, stopped)
        input.markAsFinished()
        writer.endSession(atSourceTime: end)
        await writer.finishWriting()
        guard writer.status == .completed else { return .encoder }
        return .ran(CMTimeGetSeconds(CMTimeSubtract(end, span.first)))
    }
}

/**
 One copy of frames from a reader to a writer. Note that it is touched only
 on the writer's queue, which asks for frames one call at a time, so its
 parts and its flag are never read on two threads at once, which is what
 `@unchecked Sendable` vouches for.
 */
private final class FrameCopy: @unchecked Sendable {
    private let input: AVAssetWriterInput
    private let output: AVAssetReaderTrackOutput
    private var finished = false

    init(input: AVAssetWriterInput, output: AVAssetReaderTrackOutput) {
        self.input = input
        self.output = output
    }

    /// Moves every frame the writer takes now; true the one time the copy ends, at the last frame or the first the writer refuses, which its status then answers as failed.
    func moved() -> Bool {
        while !finished, input.isReadyForMoreMediaData {
            guard let buffer = output.copyNextSampleBuffer(), input.append(buffer) else {
                finished = true
                input.markAsFinished()
                return true
            }
        }
        return false
    }
}

/// The video at `source` made again at `target`, no longer than `edge` on its longest side, at `bitRate`; its size, or nothing where it could not be made.
private func madeSmaller(_ source: URL, to target: URL, edge: Int, bitRate: Int) async -> (width: Int, height: Int)? {
    try? FileManager.default.removeItem(at: target)
    let asset = AVURLAsset(url: source)
    guard
        let track = try? await asset.loadTracks(withMediaType: .video).first,
        let natural = try? await track.load(.naturalSize),
        let reader = try? AVAssetReader(asset: asset),
        let writer = try? AVAssetWriter(outputURL: target, fileType: .mp4)
    else { return nil }
    let size = evenSize(width: natural.width, height: natural.height, edge: edge)
    let output = AVAssetReaderTrackOutput(
        track: track,
        outputSettings: [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange])
    let input = AVAssetWriterInput(
        mediaType: .video, outputSettings: h264Settings(width: size.width, height: size.height, bitRate: bitRate))
    writer.shouldOptimizeForNetworkUse = true
    guard reader.canAdd(output), writer.canAdd(input) else { return nil }
    reader.add(output)
    writer.add(input)
    guard reader.startReading(), writer.startWriting() else { return nil }
    writer.startSession(atSourceTime: .zero)
    let queue = DispatchQueue(label: "dev.vespin.computer-use.recording-smaller")
    let copy = FrameCopy(input: input, output: output)
    await withCheckedContinuation { (done: CheckedContinuation<Void, Never>) in
        input.requestMediaDataWhenReady(on: queue) {
            if copy.moved() { done.resume() }
        }
    }
    await writer.finishWriting()
    guard reader.status == .completed, writer.status == .completed else { return nil }
    return size
}

private func fileBytes(_ url: URL) -> Int {
    ((try? FileManager.default.attributesOfItem(atPath: url.path))?[.size] as? Int) ?? 0
}

/// What a recording came to: its seconds and size, its video kept at `KEPT_URL`, or the helper's word for why there is none.
private enum RecordingOutcome {
    case recorded(seconds: Double, width: Int, height: Int)
    case failed(kind: String, message: String)
}

/**
 The captured video kept as one that fits `maxBytes`: as it was where it
 fits, else made again at ever smaller sizes at the bit rate the bound
 leaves for its length, until one fits.
 */
private func kept(_ recorder: WindowRecorder, maxBytes: Int) async -> RecordingOutcome {
    let encoder = RecordingOutcome.failed(kind: ERROR_KIND.recordingEncoder, message: "The recording could not be encoded.")
    let seconds: Double
    switch await recorder.finish() {
    case .empty:
        return .failed(kind: ERROR_KIND.recordingEmpty, message: "The app drew nothing while it was recorded.")
    case .encoder:
        return encoder
    case .ran(let ran):
        seconds = ran
    }
    var size = (width: recorder.width, height: recorder.height)
    var source = CAPTURED_URL
    if fileBytes(CAPTURED_URL) > maxBytes {
        let bitRate = Int(Double(maxBytes) * 8 * RECORDING_SHRINK_SHARE / max(seconds, 1))
        var fits = false
        for edge in RECORDING_SHRINK_EDGES where !fits {
            guard let made = await madeSmaller(CAPTURED_URL, to: SMALLER_URL, edge: edge, bitRate: bitRate) else {
                return encoder
            }
            size = made
            source = SMALLER_URL
            fits = fileBytes(SMALLER_URL) <= maxBytes
        }
        guard fits else {
            return .failed(
                kind: ERROR_KIND.recordingTooLarge, message: "The recording would not fit its bound even made small.")
        }
    }
    try? FileManager.default.removeItem(at: KEPT_URL)
    guard (try? FileManager.default.moveItem(at: source, to: KEPT_URL)) != nil else { return encoder }
    return .recorded(seconds: (seconds * 10).rounded() / 10, width: size.width, height: size.height)
}

/**
 The one recording this helper keeps: the one running, stopped by the
 agent or once its time runs out, and what the last one came to, which a
 stop asked again answers until the next recording starts. Note that a stop
 made while another is still finishing waits on that one, so a recording is
 finished once.
 */
private actor Recordings {
    private var running: WindowRecorder?
    private var maxBytes = 0
    private var stopping: Task<RecordingOutcome, Never>?
    private var timer: Task<Void, Never>?
    /// Whether the last recording's video is written whole, so its folder may be cleared for the next.
    private var finalized = true

    /// Whether a recording runs, or its video is still being written, during which a new one would clear the folder under it.
    var isRunning: Bool { running != nil && !finalized }

    func begin(_ recorder: WindowRecorder, maxSeconds: Double, maxBytes: Int) {
        running = recorder
        self.maxBytes = maxBytes
        stopping = nil
        finalized = false
        timer?.cancel()
        timer = Task {
            try? await Task.sleep(nanoseconds: UInt64(maxSeconds * 1_000_000_000))
            guard !Task.isCancelled else { return }
            _ = await self.stop()
        }
    }

    /// What the last recording came to, stopping it first where it runs; nothing where none ran since the helper started.
    func stop() async -> RecordingOutcome? {
        if let stopping { return await stopping.value }
        guard let running else { return nil }
        let bound = maxBytes
        let finishing = Task { await kept(running, maxBytes: bound) }
        stopping = finishing
        timer?.cancel()
        let outcome = await finishing.value
        finalized = true
        return outcome
    }
}

private let recordings = Recordings()

/// The app's window to record: the one its last `get_app_state` read where it still stands, else its largest on screen.
private func recordedWindow(_ app: NSRunningApplication, in content: SCShareableContent) throws -> SCWindow {
    let pid = app.processIdentifier
    let windows = content.windows.filter {
        $0.owningApplication?.processID == pid && $0.windowLayer == 0 && $0.isOnScreen && $0.frame.width > 1
    }
    if let read = sessions[pid], let same = windows.first(where: { $0.windowID == read.windowID }) { return same }
    guard let largest = windows.max(by: { $0.frame.width * $0.frame.height < $1.frame.width * $1.frame.height })
    else {
        throw HelperError(
            kind: ERROR_KIND.noWindow,
            message:
                "\(appName(app)) has no window on screen to record, as when it is minimized or on another Space. Ask the developer to bring it onto this Space; it can stay behind their other windows.")
    }
    return largest
}

/**
 Starts recording the app's window: that one window alone, as a read
 captures it, following it as it moves or resizes, with the agent's cursor
 drawn in. No other window is ever in the video, the developer's or the
 app's own, so a menu or popover the app opens as a window of its own is
 not either; the developer's pointer never is. A recording that runs is
 left to run, and refused, as the browser's is.
 */
private func record(_ request: [String: Any]) async throws -> [String: Any] {
    let app = try await resolveApp(try string(request, "app"))
    try requirePinned(request, app)
    guard CGPreflightScreenCaptureAccess() else {
        throw HelperError(
            kind: ERROR_KIND.noPermission,
            message: "Screen Recording is not allowed for this app, so it cannot record other apps' windows.")
    }
    guard !(await recordings.isRunning) else {
        throw HelperError(
            kind: ERROR_KIND.recordingRunning, message: "A recording already runs: stop it with stop_recording first.")
    }
    let maxSeconds = Double(min(max(integer(request, "max_seconds") ?? 120, 1), 120))
    let maxBytes = max(integer(request, "max_bytes") ?? 0, 1)
    let content = try await SCShareableContent.excludingDesktopWindows(true, onScreenWindowsOnly: true)
    let window = try recordedWindow(app, in: content)
    let scale = Double(SCContentFilter(desktopIndependentWindow: window).pointPixelScale)
    let size = evenSize(width: window.frame.width * scale, height: window.frame.height * scale, edge: RECORDING_EDGE)
    let pointer = await MainActor.run { pointerColor().cgColor }
    let configuration = SCStreamConfiguration()
    configuration.width = size.width
    configuration.height = size.height
    configuration.scalesToFit = true
    configuration.preservesAspectRatio = true
    configuration.ignoreShadowsSingleWindow = true
    // Note that the frames are BGRA, rather than the encoder's own 4:2:0, so the cursor can be drawn into them.
    configuration.pixelFormat = kCVPixelFormatType_32BGRA
    configuration.minimumFrameInterval = CMTime(value: 1, timescale: CMTimeScale(RECORDING_FPS))
    configuration.showsCursor = false
    configuration.queueDepth = 6
    // Note that the last recording's video goes only now, as the browser's does, so a stop asked again could still read it until then.
    try? FileManager.default.removeItem(at: RECORDING_FOLDER)
    try FileManager.default.createDirectory(
        at: RECORDING_FOLDER, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
    // Note that a recording draws its own agent's cursor alone, bare, never another agent's or a tag.
    let track = cursorTracks.track(cursorOwner(request).agent)
    let recorder = try WindowRecorder(window: window, configuration: configuration, pointer: pointer, track: track)
    try await recorder.start()
    await recordings.begin(recorder, maxSeconds: maxSeconds, maxBytes: maxBytes)
    return ["done": "record"]
}

/// Stops the recording, or reads the last one again, and answers its length, size, and video as base64.
private func stopRecording(_ request: [String: Any]) async throws -> [String: Any] {
    guard let outcome = await recordings.stop() else {
        throw HelperError(kind: ERROR_KIND.recordingNone, message: "No recording runs: start one with record.")
    }
    switch outcome {
    case .failed(let kind, let message):
        throw HelperError(kind: kind, message: message)
    case .recorded(let seconds, let width, let height):
        guard let video = try? Data(contentsOf: KEPT_URL) else {
            throw HelperError(kind: ERROR_KIND.recordingNone, message: "No recording runs: start one with record.")
        }
        return [
            "recorded": [
                "seconds": seconds, "width": width, "height": height, "mp4": video.base64EncodedString(),
            ]
        ]
    }
}

// MARK: - Entry

private let OPERATIONS: [String: ([String: Any]) async throws -> [String: Any]] = [
    "permissions": { _ in permissions() },
    "request_permissions": { _ in await requestPermissions() },
    "list_apps": { _ in listApps() },
    "list_installed_apps": { _ in listInstalledApps() },
    "describe_app": describeApp,
    "get_app_state": getAppState,
    "click": settling(click),
    "type_text": settling(typeText),
    "press_key": settling(pressKey),
    "scroll": settling(scroll),
    "drag": settling(drag),
    "set_value": settling(setValue),
    "perform_secondary_action": settling(performSecondaryAction),
    "record": record,
    "stop_recording": stopRecording,
    "release_cursor": { request in
        let agent = cursorOwner(request).agent
        await MainActor.run { agentCursors.release(agent) }
        return ["done": "released the cursor"]
    },
]

private func handle(_ line: String) async -> [String: Any] {
    guard
        let data = line.data(using: .utf8),
        let request = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
    else { return failed(NSNull(), HelperError(kind: ERROR_KIND.badRequest, message: "The line is not a JSON object.")) }
    let id = request["id"] ?? NSNull()
    guard let op = request["op"] as? String, let operation = OPERATIONS[op] else {
        return failed(id, HelperError(kind: ERROR_KIND.badRequest, message: "Unknown op."))
    }
    do {
        return answered(id, try await operation(request))
    } catch let error as HelperError {
        return failed(id, error)
    } catch {
        return failed(id, HelperError(kind: ERROR_KIND.failed, message: error.localizedDescription))
    }
}

@main
struct ComputerUse {
    static func main() {
        // Note that the shared application opens the window server connection that launching an app, capturing a window, and drawing the agent's cursor need; as an accessory it stands in neither the Dock nor the app switcher.
        let app = NSApplication.shared
        app.setActivationPolicy(.accessory)
        // Note that requests are read on a thread of their own and answered one at a time, in order, because an action reads the state the read before it left, while the main thread runs the cursor's window; stdin closing, as the app quits, ends the helper.
        Thread.detachNewThread {
            while let line = readLine(strippingNewline: true) {
                if line.trimmingCharacters(in: .whitespaces).isEmpty { continue }
                let answered = DispatchSemaphore(value: 0)
                Task {
                    write(await handle(line))
                    answered.signal()
                }
                answered.wait()
            }
            exit(0)
        }
        app.run()
    }
}
