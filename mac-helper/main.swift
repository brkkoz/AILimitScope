// AI LimitScope Helper for macOS 1.2 — the Mac counterpart of windows-helper.
//
// * Double-clicked: installs itself for the current user (no admin): copies the app to
//   ~/Library/Application Support/AILimitScope, finds the AI LimitScope extension ID in the
//   Chrome / Edge / Brave / Chromium profiles, and registers the Native Messaging host.
// * Started by the browser (Native Messaging, first argument "chrome-extension://…"):
//   shows a small badge on top of the ChatGPT desktop app window and a menu-bar item.
//   Messages: 4-byte length (little endian) + UTF-8 JSON on stdin / stdout.
// * Follows the ChatGPT window with the public window list (CGWindowListCopyWindowInfo):
//   no Accessibility or Screen Recording permission, nothing injected into the ChatGPT app.
// * No network access. Exits when the browser closes the connection.

import Cocoa

let helperVersion = "1.2.0"
let hostName = "com.ailimitscope.dock"
let bundleID = "com.ailimitscope.dock"

// MARK: - Limit state sent by the extension

struct LimitState {
    var five: Double? = nil, week: Double? = nil
    var fiveResetAt: Double? = nil, weekResetAt: Double? = nil, updatedAt: Double? = nil
    var bandFive = "unknown", bandWeek = "unknown"
    var fresh = false, running = false, paused = false
    var pace = "", message = ""

    static func num(_ v: Any?) -> Double? {
        if let n = v as? NSNumber, !(v is Bool) { return n.doubleValue }
        return nil
    }
    static func band(_ v: Any?) -> String {
        let s = v as? String ?? ""
        return ["normal", "ok", "warning", "critical"].contains(s) ? s : "unknown"
    }
    static func text(_ v: Any?) -> String { String((v as? String ?? "").prefix(120)) }

    init() {}
    init(_ d: [String: Any]) {
        five = LimitState.num(d["five"]); week = LimitState.num(d["week"])
        fiveResetAt = LimitState.num(d["fiveResetAt"]); weekResetAt = LimitState.num(d["weekResetAt"])
        updatedAt = LimitState.num(d["updatedAt"])
        bandFive = LimitState.band(d["bandFive"]); bandWeek = LimitState.band(d["bandWeek"])
        fresh = d["fresh"] as? Bool ?? false; running = d["running"] as? Bool ?? false; paused = d["paused"] as? Bool ?? false
        pace = LimitState.text(d["pace"]); message = LimitState.text(d["message"])
    }
}

func isPct(_ v: Double?) -> Bool { if let v = v { return v >= 0 && v <= 100 } else { return false } }
func pct(_ v: Double?) -> String { isPct(v) ? "\(Int(v!.rounded()))%" : "\u{2014}" }
func nowMs() -> Double { Date().timeIntervalSince1970 * 1000 }
func countdown(_ at: Double?) -> String {
    guard let at = at else { return "" }
    let ms = at - nowMs()
    if ms <= 0 { return "now" }
    let min = Int((ms / 60000).rounded(.up)), d = min / 1440, h = (min % 1440) / 60, m = min % 60
    if d > 0 { return "\(d)d \(h)h" }
    if h > 0 { return "\(h)h \(m)m" }
    return "\(m)m"
}
func bandColor(_ band: String) -> NSColor {
    switch band {
    case "critical": return NSColor(srgbRed: 239/255, green: 102/255, blue: 115/255, alpha: 1)
    case "warning": return NSColor(srgbRed: 237/255, green: 168/255, blue: 78/255, alpha: 1)
    case "normal", "ok": return NSColor(srgbRed: 105/255, green: 207/255, blue: 161/255, alpha: 1)
    default: return NSColor(srgbRed: 110/255, green: 120/255, blue: 138/255, alpha: 1)
    }
}

// MARK: - Native messaging

final class NativeIO {
    var onMessage: (([String: Any]) -> Void)?
    var onClose: (() -> Void)?
    private let lock = NSLock()

    func start() {
        Thread.detachNewThread { [weak self] in
            let input = FileHandle.standardInput
            while true {
                guard let head = NativeIO.read(input, 4) else { break }
                let b = [UInt8](head)
                let len = Int(UInt32(b[0]) | UInt32(b[1]) << 8 | UInt32(b[2]) << 16 | UInt32(b[3]) << 24)
                if len <= 0 || len > 1_048_576 { break }
                guard let body = NativeIO.read(input, len) else { break }
                if let obj = (try? JSONSerialization.jsonObject(with: body)) as? [String: Any] {
                    DispatchQueue.main.async { self?.onMessage?(obj) }
                }
            }
            DispatchQueue.main.async { self?.onClose?() }
        }
    }

    static func read(_ h: FileHandle, _ n: Int) -> Data? {
        var data = Data()
        while data.count < n {
            let chunk = h.readData(ofLength: n - data.count)
            if chunk.isEmpty { return nil }
            data.append(chunk)
        }
        return data
    }

    func send(_ obj: [String: Any]) {
        guard let body = try? JSONSerialization.data(withJSONObject: obj) else { return }
        let n = UInt32(body.count)
        var out = Data([UInt8(n & 0xff), UInt8((n >> 8) & 0xff), UInt8((n >> 16) & 0xff), UInt8((n >> 24) & 0xff)])
        out.append(body)
        lock.lock(); defer { lock.unlock() }
        FileHandle.standardOutput.write(out)
    }
}

// MARK: - Badge drawing

final class BadgeView: NSView {
    var state: LimitState? { didSet { needsDisplay = true } }
    var onClick: (() -> Void)?
    var onDragEnd: (() -> Void)?
    var menuProvider: (() -> NSMenu)?
    private var downAt: NSPoint = .zero, windowAt: NSPoint = .zero, moved = false

    static let bg = NSColor(srgbRed: 19/255, green: 24/255, blue: 35/255, alpha: 0.97)
    static let line = NSColor(srgbRed: 48/255, green: 58/255, blue: 77/255, alpha: 1)
    static let muted = NSColor(srgbRed: 149/255, green: 163/255, blue: 183/255, alpha: 1)
    static let text = NSColor(srgbRed: 232/255, green: 238/255, blue: 248/255, alpha: 1)
    static let labelFont = NSFont.systemFont(ofSize: 11)
    static let valueFont = NSFont.systemFont(ofSize: 11, weight: .semibold)

    enum Part { case dot(NSColor), text(String, NSFont, NSColor), bar(Double?, String), sep }

    func parts() -> [Part] {
        let s = state ?? LimitState()
        let dotColor = s.paused || !s.fresh ? bandColor("unknown")
            : s.running ? NSColor(srgbRed: 170/255, green: 154/255, blue: 250/255, alpha: 1) : bandColor("normal")
        var p: [Part] = [.dot(dotColor), .text("5h", BadgeView.labelFont, BadgeView.muted),
                         .bar(s.fresh ? s.five : nil, s.fresh ? s.bandFive : "unknown"),
                         .text(pct(s.five), BadgeView.valueFont, s.fresh ? BadgeView.text : BadgeView.muted)]
        let cd = s.fresh ? countdown(s.fiveResetAt) : ""
        if !cd.isEmpty { p.append(.text("\u{21BB}" + cd, BadgeView.labelFont, BadgeView.muted)) }
        p += [.sep, .text("7d", BadgeView.labelFont, BadgeView.muted),
              .bar(s.fresh ? s.week : nil, s.fresh ? s.bandWeek : "unknown"),
              .text(pct(s.week), BadgeView.valueFont, s.fresh ? BadgeView.text : BadgeView.muted)]
        return p
    }

    func width(_ part: Part) -> CGFloat {
        switch part {
        case .dot: return 7
        case .bar: return 34
        case .sep: return 6
        case .text(let t, let f, _): return ceil((t as NSString).size(withAttributes: [.font: f]).width)
        }
    }

    func preferredSize() -> NSSize {
        let ps = parts()
        let w = ps.reduce(CGFloat(20)) { $0 + width($1) } + CGFloat(max(0, ps.count - 1)) * 5
        return NSSize(width: ceil(w), height: 26)
    }

    override func draw(_ dirtyRect: NSRect) {
        let r = bounds.insetBy(dx: 0.5, dy: 0.5)
        let shape = NSBezierPath(roundedRect: r, xRadius: 8, yRadius: 8)
        BadgeView.bg.setFill(); shape.fill()
        BadgeView.line.setStroke(); shape.lineWidth = 1; shape.stroke()
        var x: CGFloat = 10
        let mid = bounds.midY
        for (i, part) in parts().enumerated() {
            if i > 0 { x += 5 }
            let w = width(part)
            switch part {
            case .dot(let c):
                c.setFill(); NSBezierPath(ovalIn: NSRect(x: x, y: mid - w / 2, width: w, height: w)).fill()
            case .text(let t, let f, let c):
                let attrs: [NSAttributedString.Key: Any] = [.font: f, .foregroundColor: c]
                let size = (t as NSString).size(withAttributes: attrs)
                (t as NSString).draw(at: NSPoint(x: x, y: mid - size.height / 2), withAttributes: attrs)
            case .bar(let v, let band):
                let h: CGFloat = 5, track = NSRect(x: x, y: mid - h / 2, width: w, height: h)
                BadgeView.line.setFill(); NSBezierPath(roundedRect: track, xRadius: h / 2, yRadius: h / 2).fill()
                if let v = v, isPct(v), v > 0 {
                    let fill = NSRect(x: x, y: track.minY, width: max(h, w * CGFloat(v) / 100), height: h)
                    bandColor(band).setFill(); NSBezierPath(roundedRect: fill, xRadius: h / 2, yRadius: h / 2).fill()
                }
            case .sep:
                NSColor(srgbRed: 70/255, green: 82/255, blue: 104/255, alpha: 1).setFill()
                NSBezierPath(ovalIn: NSRect(x: x + w / 2 - 1.2, y: mid - 1.2, width: 2.4, height: 2.4)).fill()
            }
            x += w
        }
    }

    // A click opens the panel; dragging moves the badge (position remembered).
    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }
    override func mouseDown(with event: NSEvent) {
        downAt = NSEvent.mouseLocation; windowAt = window?.frame.origin ?? .zero; moved = false
    }
    override func mouseDragged(with event: NSEvent) {
        let p = NSEvent.mouseLocation
        if abs(p.x - downAt.x) > 3 || abs(p.y - downAt.y) > 3 { moved = true }
        if moved { window?.setFrameOrigin(NSPoint(x: windowAt.x + p.x - downAt.x, y: windowAt.y + p.y - downAt.y)) }
    }
    override func mouseUp(with event: NSEvent) {
        if moved { onDragEnd?() } else { onClick?() }
    }
    override func rightMouseDown(with event: NSEvent) {
        if let m = menuProvider?() { NSMenu.popUpContextMenu(m, with: event, for: self) }
    }
}

// MARK: - The docked badge

final class Dock: NSObject {
    let io: NativeIO?
    let targets: [String]
    let panel: NSPanel
    let view = BadgeView(frame: NSRect(x: 0, y: 0, width: 240, height: 26))
    var statusItem: NSStatusItem?
    var timer: Timer?
    var targetID: CGWindowID = 0
    var targetRect: CGRect = .zero      // CoreGraphics coordinates (top-left origin, points)
    var attached = false
    var offsetX: CGFloat { get { CGFloat(UserDefaults.standard.double(forKey: "offsetX")) } set { UserDefaults.standard.set(Double(newValue), forKey: "offsetX") } }
    var offsetY: CGFloat {
        get { UserDefaults.standard.object(forKey: "offsetY") == nil ? 7 : CGFloat(UserDefaults.standard.double(forKey: "offsetY")) }
        set { UserDefaults.standard.set(Double(newValue), forKey: "offsetY") }
    }
    var badgeOn: Bool {
        get { UserDefaults.standard.object(forKey: "badge") as? Bool ?? true }
        set { UserDefaults.standard.set(newValue, forKey: "badge") }
    }

    init(io: NativeIO?, targets: [String]) {
        self.io = io; self.targets = targets
        panel = NSPanel(contentRect: NSRect(x: -10000, y: -10000, width: 240, height: 26),
                        styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
        super.init()
        panel.isOpaque = false; panel.backgroundColor = .clear; panel.hasShadow = true
        panel.level = .normal; panel.hidesOnDeactivate = false; panel.isReleasedWhenClosed = false
        panel.collectionBehavior = [.fullScreenAuxiliary, .ignoresCycle]
        panel.title = "AI LimitScope dock"
        panel.contentView = view
        view.onClick = { [weak self] in self?.openPanel() }
        view.onDragEnd = { [weak self] in self?.rememberPosition() }
        view.menuProvider = { [weak self] in self?.menu() ?? NSMenu() }
    }

    func begin() {
        let item = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
        item.button?.title = "AI —"
        item.menu = menu()
        statusItem = item
        timer = Timer.scheduledTimer(withTimeInterval: 0.25, repeats: true) { [weak self] _ in self?.track() }
        // React at once when apps switch or move between spaces.
        let nc = NSWorkspace.shared.notificationCenter
        for name in [NSWorkspace.didActivateApplicationNotification, NSWorkspace.activeSpaceDidChangeNotification,
                     NSWorkspace.didHideApplicationNotification, NSWorkspace.didUnhideApplicationNotification] {
            nc.addObserver(self, selector: #selector(trackNow), name: name, object: nil)
        }
        track()
    }

    @objc func trackNow() { DispatchQueue.main.asyncAfter(deadline: .now() + 0.05) { self.track() } }

    func apply(_ s: LimitState) {
        view.state = s
        let size = view.preferredSize()
        if panel.frame.size != size { panel.setContentSize(size) }
        view.toolTip = tooltip(s)
        let tight = isPct(s.five) && (!isPct(s.week) || s.five! <= s.week!) ? s.five : s.week
        let band = isPct(s.five) && (!isPct(s.week) || s.five! <= s.week!) ? s.bandFive : s.bandWeek
        let title = NSMutableAttributedString(string: "\u{25CF} ", attributes: [.foregroundColor: bandColor(s.fresh ? band : "unknown")])
        title.append(NSAttributedString(string: s.fresh ? pct(tight) : "AI \u{2014}", attributes: [.font: NSFont.menuBarFont(ofSize: 0)]))
        statusItem?.button?.attributedTitle = title
        statusItem?.button?.toolTip = "AI LimitScope \u{00B7} 5h \(pct(s.five)) \u{00B7} 7d \(pct(s.week))"
        track()
    }

    func tooltip(_ s: LimitState) -> String {
        var lines: [String] = []
        if !s.fresh && !s.message.isEmpty { lines.append(s.message) }
        lines.append("5-hour: \(pct(s.five)) left" + (s.fresh && s.fiveResetAt != nil ? " \u{00B7} resets in \(countdown(s.fiveResetAt))" : ""))
        lines.append("Weekly: \(pct(s.week)) left" + (s.fresh && s.weekResetAt != nil ? " \u{00B7} resets in \(countdown(s.weekResetAt))" : ""))
        if !s.pace.isEmpty { lines.append(s.pace) }
        if s.running { lines.append("\u{25CF} A task is running") }
        lines.append("Click to open \u{00B7} drag to move")
        return lines.joined(separator: "\n")
    }

    func menu() -> NSMenu {
        let m = NSMenu()
        func add(_ title: String, _ action: Selector) { let i = NSMenuItem(title: title, action: action, keyEquivalent: ""); i.target = self; m.addItem(i) }
        add("Open AI LimitScope", #selector(openPanel))
        add("Refresh now", #selector(refresh))
        add("Reset position", #selector(resetPosition))
        let badge = NSMenuItem(title: "Show badge on the ChatGPT app", action: #selector(toggleBadge), keyEquivalent: "")
        badge.target = self; badge.state = badgeOn ? .on : .off; m.addItem(badge)
        m.addItem(.separator())
        add("Hide badge (show again in AI LimitScope \u{2192} Settings)", #selector(disable))
        add("Uninstall helper\u{2026}", #selector(uninstall))
        return m
    }

    @objc func openPanel() {
        let f = panel.frame, primaryH = NSScreen.screens.first?.frame.height ?? f.maxY
        // Chrome positions windows in top-left-origin screen points.
        io?.send(["type": "open-panel", "left": Int(f.minX), "top": Int(primaryH - f.minY + 6), "centerX": Int(f.midX)])
    }
    @objc func refresh() { io?.send(["type": "refresh"]) }
    @objc func resetPosition() { offsetX = 0; offsetY = 7; track() }
    @objc func toggleBadge() { badgeOn.toggle(); statusItem?.menu = menu(); track() }
    @objc func disable() { io?.send(["type": "disable"]); DispatchQueue.main.asyncAfter(deadline: .now() + 0.3) { NSApp.terminate(nil) } }
    @objc func uninstall() {
        let a = NSAlert(); a.messageText = "Remove the AI LimitScope helper from this Mac?"
        a.addButton(withTitle: "Remove"); a.addButton(withTitle: "Cancel")
        NSApp.activate(ignoringOtherApps: true)
        guard a.runModal() == .alertFirstButtonReturn else { return }
        Installer.uninstall()
        disable()
    }

    func rememberPosition() {
        guard attached else { return }
        let f = panel.frame, primaryH = NSScreen.screens.first?.frame.height ?? f.maxY
        offsetX = f.midX - targetRect.midX
        offsetY = (primaryH - f.maxY) - targetRect.minY
        track()
    }

    /// Largest normal window of the ChatGPT app on the current space, front-to-back order kept.
    func findTarget(_ list: [[String: Any]]) -> (CGWindowID, CGRect)? {
        var best: (CGWindowID, CGRect)? = nil, area: CGFloat = 0
        for w in list {
            guard let owner = w[kCGWindowOwnerName as String] as? String, targets.contains(owner),
                  (w[kCGWindowLayer as String] as? Int ?? -1) == 0,
                  let bd = w[kCGWindowBounds as String] as? NSDictionary,
                  let rect = CGRect(dictionaryRepresentation: bd as CFDictionary),
                  let num = w[kCGWindowNumber as String] as? Int else { continue }
            if rect.width < 320 || rect.height < 240 { continue }
            if rect.width * rect.height > area { area = rect.width * rect.height; best = (CGWindowID(num), rect) }
        }
        return best
    }

    func track() {
        let list = (CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]]) ?? []
        let found = findTarget(list)
        let isAttached = found != nil
        if isAttached != attached { attached = isAttached; io?.send(["type": "status", "attached": isAttached]) }
        guard let target = found, badgeOn, view.state != nil else {
            if panel.isVisible { panel.orderOut(nil) }
            return
        }
        let (id, rect) = target
        targetID = id; targetRect = rect
        let size = panel.frame.size, primaryH = NSScreen.screens.first?.frame.height ?? rect.maxY
        var cx = rect.midX + offsetX, top = rect.minY + offsetY
        cx = min(max(cx, rect.minX + size.width / 2 + 2), rect.maxX - size.width / 2 - 2)
        top = min(max(top, rect.minY), rect.maxY - size.height - 2)
        let origin = NSPoint(x: (cx - size.width / 2).rounded(), y: (primaryH - top - size.height).rounded())
        if panel.frame.origin != origin { panel.setFrameOrigin(origin) }
        // Keep the badge directly above the ChatGPT window: windows covering the app cover the badge too.
        let order = list.compactMap { $0[kCGWindowNumber as String] as? Int }
        let mine = panel.windowNumber
        let directlyAbove: Bool = {
            guard let ti = order.firstIndex(of: Int(id)), let mi = order.firstIndex(of: mine) else { return false }
            return mi == ti - 1
        }()
        if !panel.isVisible || !directlyAbove { panel.order(.above, relativeTo: Int(id)) }
    }
}

// MARK: - Self-install

enum Installer {
    static let fm = FileManager.default
    static let home = fm.homeDirectoryForCurrentUser
    static var support: URL { home.appendingPathComponent("Library/Application Support") }
    static var dest: URL { support.appendingPathComponent("AILimitScope") }
    static var installedApp: URL { dest.appendingPathComponent("AI LimitScope Helper.app") }
    static var installedExe: URL { installedApp.appendingPathComponent("Contents/MacOS/AILimitScopeDock") }
    static let browserRoots = ["Google/Chrome", "Google/Chrome Beta", "Google/Chrome Dev", "Google/Chrome Canary",
                               "Microsoft Edge", "BraveSoftware/Brave-Browser", "Chromium", "Vivaldi"]

    static func json(_ url: URL) -> [String: Any]? {
        guard let d = try? Data(contentsOf: url) else { return nil }
        return (try? JSONSerialization.jsonObject(with: d)) as? [String: Any]
    }
    static func nameMatches(_ m: [String: Any]?) -> Bool {
        guard let m = m else { return false }
        return ["name", "short_name"].contains { ((m[$0] as? String) ?? "").range(of: "AI LimitScope", options: .caseInsensitive) != nil }
    }

    /// IDs of AI LimitScope in every Chromium profile (store install or unpacked).
    static func findExtensionIDs() -> [String] {
        var ids: [String] = []
        let idPattern = try! NSRegularExpression(pattern: "^[a-p]{32}$")
        for root in browserRoots {
            let dir = support.appendingPathComponent(root)
            guard let profiles = try? fm.contentsOfDirectory(at: dir, includingPropertiesForKeys: nil) else { continue }
            for profile in profiles {
                for file in ["Secure Preferences", "Preferences"] {
                    guard let prefs = json(profile.appendingPathComponent(file)),
                          let ext = prefs["extensions"] as? [String: Any],
                          let settings = ext["settings"] as? [String: Any] else { continue }
                    for (id, value) in settings {
                        guard !ids.contains(id), idPattern.firstMatch(in: id, range: NSRange(id.startIndex..., in: id)) != nil,
                              let entry = value as? [String: Any] else { continue }
                        var ok = nameMatches(entry["manifest"] as? [String: Any])
                        if !ok, let p = entry["path"] as? String {
                            let base = p.hasPrefix("/") ? URL(fileURLWithPath: p) : profile.appendingPathComponent("Extensions").appendingPathComponent(p)
                            ok = nameMatches(json(base.appendingPathComponent("manifest.json")))
                        }
                        if ok { ids.append(id) }
                    }
                }
            }
        }
        return ids
    }

    static func installedVersion() -> String? {
        let plist = installedApp.appendingPathComponent("Contents/Info.plist")
        return (NSDictionary(contentsOf: plist)?["CFBundleShortVersionString"] as? String)
    }
    static func isInstalled() -> Bool { fm.fileExists(atPath: installedExe.path) }
    static func newer(_ a: String, than b: String) -> Bool {
        let x = a.split(separator: ".").map { Int($0) ?? 0 }, y = b.split(separator: ".").map { Int($0) ?? 0 }
        for i in 0..<3 { let p = i < x.count ? x[i] : 0, q = i < y.count ? y[i] : 0; if p != q { return p > q } }
        return false
    }

    static func stopOtherCopies() {
        let me = ProcessInfo.processInfo.processIdentifier
        for app in NSRunningApplication.runningApplications(withBundleIdentifier: bundleID) where app.processIdentifier != me {
            app.forceTerminate()
        }
        Thread.sleep(forTimeInterval: 0.4)
    }

    /// Removes the download quarantine flag from our own installed copy only, so the browser can start it.
    static func clearQuarantine(_ url: URL) {
        removexattr(url.path, "com.apple.quarantine", XATTR_NOFOLLOW)
        if let e = fm.enumerator(at: url, includingPropertiesForKeys: nil) {
            for case let f as URL in e { removexattr(f.path, "com.apple.quarantine", XATTR_NOFOLLOW) }
        }
    }

    static func install(ids: [String]) throws {
        try fm.createDirectory(at: dest, withIntermediateDirectories: true)
        stopOtherCopies()
        let me = Bundle.main.bundleURL.standardizedFileURL
        if me != installedApp.standardizedFileURL {
            if fm.fileExists(atPath: installedApp.path) { try fm.removeItem(at: installedApp) }
            try fm.copyItem(at: me, to: installedApp)
        }
        clearQuarantine(installedApp)
        let manifest: [String: Any] = ["name": hostName, "description": "AI LimitScope badge for the ChatGPT desktop app",
                                       "path": installedExe.path, "type": "stdio",
                                       "allowed_origins": ids.map { "chrome-extension://\($0)/" }]
        let data = try JSONSerialization.data(withJSONObject: manifest, options: [.prettyPrinted])
        for root in browserRoots {
            let browser = support.appendingPathComponent(root)
            guard fm.fileExists(atPath: browser.path) else { continue }
            let hosts = browser.appendingPathComponent("NativeMessagingHosts")
            try fm.createDirectory(at: hosts, withIntermediateDirectories: true)
            try data.write(to: hosts.appendingPathComponent("\(hostName).json"))
        }
    }

    static func uninstall() {
        for root in browserRoots {
            try? fm.removeItem(at: support.appendingPathComponent(root).appendingPathComponent("NativeMessagingHosts/\(hostName).json"))
        }
        try? fm.removeItem(at: dest)
        UserDefaults.standard.removePersistentDomain(forName: bundleID)
    }

    static func alert(_ title: String, _ text: String, buttons: [String] = ["OK"], autoClose: Bool = false) -> NSApplication.ModalResponse {
        let a = NSAlert(); a.messageText = title; a.informativeText = text
        for b in buttons { a.addButton(withTitle: b) }
        NSApp.activate(ignoringOtherApps: true)
        if autoClose {
            let t = Timer(timeInterval: 3.5, repeats: false) { _ in NSApp.abortModal() }
            RunLoop.main.add(t, forMode: .modalPanel)
        }
        return a.runModal()
    }

    /// Double-click flow; returns the exit code.
    static func interactive() -> Int32 {
        var updating = false
        if isInstalled() {
            updating = newer(helperVersion, than: installedVersion() ?? "0")
            if !updating {
                let r = alert("The AI LimitScope helper is already installed.", "Repair it, or remove it from this Mac?",
                              buttons: ["Repair", "Uninstall", "Cancel"])
                if r == .alertThirdButtonReturn { return 0 }
                if r == .alertSecondButtonReturn {
                    stopOtherCopies(); uninstall()
                    _ = alert("Uninstalled.", "The badge is gone; AI LimitScope keeps working in your browser.")
                    return 0
                }
            }
        }
        let ids = findExtensionIDs()
        if ids.isEmpty {
            _ = alert("AI LimitScope wasn't found.", "Add the extension to Chrome (or Edge / Brave) first, then open this app again.")
            return 3
        }
        do { try install(ids: ids) } catch {
            _ = alert("Setup could not finish.", error.localizedDescription)
            return 4
        }
        _ = alert(updating ? "AI LimitScope helper updated \u{2713}" : "AI LimitScope helper installed \u{2713}",
                  "The badge appears on the ChatGPT app in a few seconds. You can delete the downloaded file.", autoClose: true)
        return 0
    }
}

// MARK: - Entry point

signal(SIGPIPE, SIG_IGN)
let args = CommandLine.arguments.dropFirst()
let fromBrowser = args.contains { $0.hasPrefix("chrome-extension://") }
let demo = args.contains("--demo")
var targets = ["ChatGPT"]
if let t = args.first(where: { $0.hasPrefix("--target=") }) { targets = t.dropFirst(9).split(separator: ",").map(String.init) }

let app = NSApplication.shared
app.setActivationPolicy(.accessory)

if !fromBrowser && !demo {
    // Opened by the user (double-click): install, update or uninstall, then quit.
    exit(Installer.interactive())
}

let io: NativeIO? = demo ? nil : NativeIO()
let dock = Dock(io: io, targets: targets)
dock.begin()
if let io = io {
    io.onMessage = { m in
        switch (m["type"] as? String) ?? "" {
        case "state": dock.apply(LimitState(m))
        case "quit": NSApp.terminate(nil)
        default: break
        }
    }
    io.onClose = { NSApp.terminate(nil) }
    io.start()
    io.send(["type": "hello", "version": helperVersion])
} else {
    var s = LimitState(); s.five = 23; s.week = 64; s.bandFive = "warning"; s.bandWeek = "normal"; s.fresh = true
    s.fiveResetAt = nowMs() + 139 * 60000; s.running = true
    dock.apply(s)
}
app.run()
