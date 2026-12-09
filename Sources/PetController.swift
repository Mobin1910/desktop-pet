import AppKit
import WebKit

/// Owns the pet window: geometry, click-through hit testing, dragging and
/// position persistence. The character itself is drawn by `Web/pet.html`.
///
/// Geometry model
/// --------------
/// The authoritative value is `charPoint` — the character's *bottom-centre* in
/// AppKit screen coordinates. The window is a fixed transparent "stage" that is
/// placed around that point and then clamped on screen; whatever offset results
/// is handed to the renderer as an anchor so the character lands exactly where
/// the user left it, while the stage stays reachable.
final class PetController: NSObject, WKNavigationDelegate {

    private(set) var panel: PetPanel!
    private(set) var webView: WKWebView!
    let router = BridgeRouter()

    /// Character bottom-centre, AppKit screen space.
    private var charPoint: NSPoint = .zero
    private var charSize: NSSize = NSSize(width: 140, height: 140)

    private var stageSize: NSSize {
        // Generous, permanently transparent stage: enough headroom for the
        // tallest bubble so we never have to resize the window mid-interaction.
        NSSize(width: max(540, charSize.width * 2.4),
               height: max(560, charSize.height + 400))
    }

    // Show/hide slide
    private var slideTimer: Timer?
    private var isSliding = false
    private var pendingShow = false
    /// Why the pet is currently off screen. A hide the user asked for is
    /// respected; one the pet did to itself is undone as soon as it has
    /// something to say.
    private enum HiddenReason { case none, auto, user }
    private var hiddenReason: HiddenReason = .none

    // Click-through state
    private var hitRects: [NSRect] = []          // window-local, CSS px, top-left origin
    private var mouseMonitor: Any?
    private var isDragging = false
    private var forceInteractive = false
    private var lastEmittedAnchor: NSPoint = NSPoint(x: -1, y: -1)

    private let assetHandler = AssetSchemeHandler()

    // MARK: - Setup

    func build() {
        charSize = readCharSize()
        charPoint = restoredCharPoint()

        let frame = stageRect(for: charPoint)
        panel = PetPanel(contentRect: frame)
        panel.applyAlwaysOnTop(Store.shared.prefBool("alwaysOnTop", true))

        let cfg = WKWebViewConfiguration()
        cfg.setURLSchemeHandler(assetHandler, forURLScheme: AssetSchemeHandler.scheme)
        let ucc = WKUserContentController()
        ucc.addUserScript(WKUserScript(source: BridgeRouter.injectedScript,
                                       injectionTime: .atDocumentStart,
                                       forMainFrameOnly: true))
        ucc.addScriptMessageHandler(router, contentWorld: .page, name: "pet")
        cfg.userContentController = ucc
        cfg.suppressesIncrementalRendering = false
        if #available(macOS 13.3, *) { cfg.preferences.isElementFullscreenEnabled = false }
        cfg.preferences.setValue(true, forKey: "developerExtrasEnabled")

        webView = WKWebView(frame: NSRect(origin: .zero, size: frame.size), configuration: cfg)
        webView.setValue(false, forKey: "drawsBackground")
        webView.autoresizingMask = [.width, .height]
        webView.navigationDelegate = self
        webView.allowsBackForwardNavigationGestures = false

        panel.contentView = webView
        router.attach(webView)
        registerOps()

        let url = Bundle.main.url(forResource: "pet", withExtension: "html", subdirectory: "Web")
            ?? URL(fileURLWithPath: "Web/pet.html")
        webView.loadFileURL(url, allowingReadAccessTo: url.deletingLastPathComponent())

        installMouseMonitor()
        observeScreenChanges()
    }

    /// Ask for the pet to appear. If the renderer has not booted yet the request
    /// is remembered, so the pet slides in with a drawn character rather than
    /// appearing blank and then filling in.
    func requestShow() {
        if router.isReady { showAnimated() } else { pendingShow = true }
    }

    func show() {
        panel.orderFrontRegardless()
        applyAnchor(force: true)
        router.emit("pet:visible", ["visible": true])
    }

    func hide() {
        panel.orderOut(nil)
        router.emit("pet:visible", ["visible": false])
    }

    // MARK: - Sliding in and out of the screen

    /// Slide up from below the bottom edge of the display into the resting spot.
    func showAnimated() {
        guard !isSliding else { return }
        if panel.isVisible && !isOffScreen() { applyAnchor(force: true); return }

        let resting = stageRect(for: clampCharPoint(charPoint))
        let start = offScreenFrame(for: resting)

        panel.setFrame(start, display: false)
        panel.ignoresMouseEvents = true
        panel.orderFrontRegardless()
        router.emit("pet:visible", ["visible": true])
        router.emit("pet:showing", [:])

        slide(from: start, to: resting, duration: 0.52, curve: .outBack,
              resumePhysics: true) { [weak self] in
            guard let self = self else { return }
            self.applyAnchor(force: true)
            self.refreshClickThrough()
        }
    }

    /// Slide down out of the bottom of the display, then actually order out so
    /// the hidden pet costs nothing and cannot be clicked.
    func hideAnimated() {
        guard !isSliding else { return }
        guard panel.isVisible else { return }

        router.emit("pet:hiding", [:])
        panel.ignoresMouseEvents = true

        let resting = panel.frame
        let target = offScreenFrame(for: resting)

        // resumePhysics: false — a hidden pet must not keep simulating and
        // dragging its own window around behind the user's back.
        slide(from: resting, to: target, duration: 0.34, curve: .inCubic,
              resumePhysics: false) { [weak self] in
            guard let self = self else { return }
            self.panel.orderOut(nil)
            // Restore the on-screen frame so the next show starts from the right
            // place even though the window is currently hidden.
            self.panel.setFrame(resting, display: false)
            self.router.emit("pet:visible", ["visible": false])
        }
    }

    func toggleVisible() {
        if panel.isVisible && !isOffScreen() {
            hiddenReason = .user
            router.emit("pet:hiddenByUser", [:])
            hideAnimated()
        } else {
            hiddenReason = .none
            showAnimated()
        }
    }

    /// The pet removing itself after being ignored.
    func autoHide() {
        guard panel.isVisible else { return }
        hiddenReason = .auto
        hideAnimated()
    }

    /// Bring it back unless the user hid it on purpose.
    /// - Returns: false if the pet is staying hidden.
    @discardableResult
    func ensureVisible() -> Bool {
        if panel.isVisible && !isOffScreen() { return true }
        if hiddenReason == .user { return false }
        hiddenReason = .none
        showAnimated()
        return true
    }

    /// A frame fully below the bottom of the display the pet lives on.
    private func offScreenFrame(for frame: NSRect) -> NSRect {
        let screen = ScreenGeometry.screen(containing: frame)
        var f = frame
        f.origin.y = screen.frame.minY - frame.height - 12
        return f
    }

    private func isOffScreen() -> Bool {
        let screen = ScreenGeometry.screen(containing: panel.frame)
        return panel.frame.maxY <= screen.frame.minY
    }

    private enum Curve { case inCubic, outBack }

    private func ease(_ p: CGFloat, _ curve: Curve) -> CGFloat {
        switch curve {
        case .inCubic:
            return p * p * p
        case .outBack:
            // A small overshoot so arriving has some weight to it.
            let c: CGFloat = 1.34
            let q = p - 1
            return 1 + (c + 1) * q * q * q + c * q * q
        }
    }

    /// Hand-rolled 60 Hz tween. `setFrame(_:display:animate:)` uses a fixed
    /// duration and stutters on a borderless panel; moving the frame ourselves is
    /// the same mechanism the physics body already uses, and it is smooth.
    private func slide(from: NSRect, to: NSRect, duration: TimeInterval,
                       curve: Curve, resumePhysics: Bool, done: @escaping () -> Void) {
        slideTimer?.invalidate()
        isSliding = true
        // Stop the physics body fighting the tween for control of the window.
        router.emit("pet:physicsPause", ["paused": true])

        let started = Date()
        slideTimer = Timer.scheduledTimer(withTimeInterval: 1.0 / 60.0, repeats: true) { [weak self] t in
            guard let self = self else { t.invalidate(); return }
            let raw = CGFloat(min(1, Date().timeIntervalSince(started) / duration))
            let e = self.ease(raw, curve)
            var f = from
            f.origin.x = from.minX + (to.minX - from.minX) * e
            f.origin.y = from.minY + (to.minY - from.minY) * e
            self.panel.setFrame(f, display: true)

            if raw >= 1 {
                t.invalidate()
                self.slideTimer = nil
                self.isSliding = false
                self.panel.setFrame(to, display: true)
                if resumePhysics { self.router.emit("pet:physicsPause", ["paused": false]) }
                done()
            }
        }
        // Keep the tween running smoothly while a menu is tracking.
        RunLoop.main.add(slideTimer!, forMode: .common)
    }

    var isVisible: Bool { panel.isVisible }

    // MARK: - Bridge ops owned by the shell

    private func registerOps() {
        router.register("shell.ready") { [weak self] _ in
            guard let self = self else { return nil }
            self.router.markReady()
            DispatchQueue.main.async {
                self.applyAnchor(force: true)
                if self.pendingShow {
                    self.pendingShow = false
                    self.showAnimated()
                }
            }
            return self.bootstrapPayload()
        }

        router.register("state.get") { _ in Store.shared.state }

        // Renderers only ever send the slice of state they own, and it is
        // merged in. Nothing here can overwrite another window's keys.
        router.register("state.patch") { payload in
            guard let s = payload["patch"] as? [String: Any] else { return false }
            Store.shared.patch(s)
            AppDelegate.shared?.stateDidChangeExternally(from: .pet)
            return true
        }

        router.register("prefs.patch") { payload in
            Store.shared.patch(payload)
            AppDelegate.shared?.stateDidChangeExternally(from: .pet)
            return true
        }

        // --- geometry -------------------------------------------------------
        router.register("pet.setHitRects") { [weak self] payload in
            guard let self = self else { return nil }
            let rects = (payload["rects"] as? [[String: Any]] ?? []).compactMap { d -> NSRect? in
                guard let x = num(d["x"]), let y = num(d["y"]),
                      let w = num(d["w"]), let h = num(d["h"]) else { return nil }
                return NSRect(x: x, y: y, width: w, height: h)
            }
            DispatchQueue.main.async {
                self.hitRects = rects
                self.refreshClickThrough()
            }
            return true
        }

        router.register("pet.dragStart") { [weak self] _ in
            DispatchQueue.main.async {
                self?.isDragging = true
                self?.panel.ignoresMouseEvents = false
            }
            return true
        }

        // Runs synchronously: script messages are delivered on the main thread,
        // and the physics loop needs the *applied* delta back to know when it has
        // hit the floor or a wall. The shell is the single authority on bounds.
        router.register("pet.dragBy") { [weak self] payload in
            guard let self = self, let dx = num(payload["dx"]), let dy = num(payload["dy"]) else {
                return false
            }
            let before = self.charPoint
            // CSS y grows downwards, AppKit y grows upwards.
            self.moveCharacter(to: NSPoint(x: before.x + dx, y: before.y - dy))
            return self.bodyGeometry(appliedFrom: before)
        }

        router.register("pet.bodyInfo") { [weak self] _ in
            guard let self = self else { return nil }
            return self.bodyGeometry(appliedFrom: self.charPoint)
        }

        // Called once the body comes to rest, so a wander or a throw is
        // remembered without writing to disk on every frame.
        router.register("pet.persistPosition") { [weak self] _ in
            self?.persistPosition(mode: "custom")
            return true
        }

        router.register("pet.dragEnd") { [weak self] _ in
            DispatchQueue.main.async {
                guard let self = self else { return }
                self.isDragging = false
                self.persistPosition(mode: "custom")
                self.refreshClickThrough()
            }
            return true
        }

        router.register("pet.moveToCorner") { [weak self] payload in
            guard let self = self, let corner = payload["corner"] as? String else { return false }
            DispatchQueue.main.async { self.snapToCorner(corner) }
            return true
        }

        router.register("pet.setSize") { [weak self] payload in
            guard let self = self, let h = num(payload["height"]) else { return false }
            DispatchQueue.main.async { self.setCharacterHeight(h, width: num(payload["width"]) ?? h) }
            return true
        }

        // --- window behaviour ----------------------------------------------
        router.register("pet.setKeyboard") { [weak self] payload in
            let want = payload["enabled"] as? Bool ?? false
            DispatchQueue.main.async {
                guard let self = self else { return }
                self.panel.allowKeyboard = want
                self.forceInteractive = want
                if want {
                    self.panel.ignoresMouseEvents = false
                    NSApp.activate(ignoringOtherApps: true)
                    self.panel.makeKeyAndOrderFront(nil)
                } else {
                    self.panel.resignKey()
                    self.refreshClickThrough()
                }
            }
            return true
        }

        router.register("pet.setAlwaysOnTop") { [weak self] payload in
            let on = payload["enabled"] as? Bool ?? true
            DispatchQueue.main.async { self?.panel.applyAlwaysOnTop(on) }
            return true
        }

        router.register("pet.setVisible") { [weak self] payload in
            let visible = payload["visible"] as? Bool ?? true
            DispatchQueue.main.async {
                guard let self = self else { return }
                self.hiddenReason = visible ? .none : .user
                visible ? self.showAnimated() : self.hideAnimated()
            }
            return true
        }

        router.register("pet.autoHide") { [weak self] _ in
            DispatchQueue.main.async { self?.autoHide() }
            return true
        }

        // Synchronous so the renderer learns straight away whether the pet is
        // coming back, and can fall back to a notification if it is not.
        router.register("pet.ensureVisible") { [weak self] _ in
            guard let self = self else { return false }
            return self.ensureVisible()
        }

        // --- character files ------------------------------------------------
        router.register("character.save") { payload in
            guard let b64 = payload["png"] as? String else { throw PetError.badPayload }
            let cleaned = b64.replacingOccurrences(of: "data:image/png;base64,", with: "")
            guard let data = Data(base64Encoded: cleaned, options: .ignoreUnknownCharacters) else {
                throw PetError.badPayload
            }
            let id = payload["id"] as? String ?? UUID().uuidString
            _ = try Store.shared.writeCharacter(id: id, pngData: data)
            return ["id": id, "url": "\(AssetSchemeHandler.scheme)://character/\(id).png"]
        }

        router.register("character.exists") { payload in
            guard let id = payload["id"] as? String else { return false }
            return Store.shared.characterURL(id: id) != nil
        }

        router.register("character.prune") { payload in
            let keep = Set(payload["keep"] as? [String] ?? [])
            Store.shared.pruneCharacters(keeping: keep)
            return true
        }

        // --- misc -----------------------------------------------------------
        router.register("shell.openSettings") { _ in
            DispatchQueue.main.async { AppDelegate.shared?.openUI(route: "settings") }
            return true
        }
        router.register("shell.openOnboarding") { _ in
            DispatchQueue.main.async { AppDelegate.shared?.openUI(route: "onboarding") }
            return true
        }
        router.register("shell.notify") { payload in
            Notifier.show(title: payload["title"] as? String ?? "Desktop Pet",
                          body: payload["body"] as? String ?? "")
            return true
        }
        router.register("shell.setLaunchAtLogin") { payload in
            let on = payload["enabled"] as? Bool ?? false
            return LaunchAtLogin.set(on)
        }
        // Seconds since the last input event anywhere on the system. Needs no
        // Accessibility permission, unlike an NSEvent keyboard monitor.
        router.register("system.idleSeconds") { _ in
            let any = CGEventType(rawValue: ~0)!
            return CGEventSource.secondsSinceLastEventType(.hidSystemState, eventType: any)
        }

        router.register("shell.setPauseLabel") { payload in
            let label = payload["label"] as? String
            DispatchQueue.main.async { AppDelegate.shared?.setPausedLabel(label) }
            return true
        }

        router.register("shell.log") { payload in
            NSLog("[pet] %@", String(describing: payload["msg"] ?? ""))
            return true
        }
        router.register("shell.quit") { _ in
            DispatchQueue.main.async { NSApp.terminate(nil) }
            return true
        }
    }

    private func bootstrapPayload() -> [String: Any] {
        return [
            "state": Store.shared.state,
            "assetScheme": AssetSchemeHandler.scheme,
            "stage": ["w": stageSize.width, "h": stageSize.height],
            "now": Date().timeIntervalSince1970 * 1000,
            "timezone": TimeZone.current.identifier,
            "launchAtLogin": LaunchAtLogin.isEnabled
        ]
    }

    // MARK: - Geometry

    private func readCharSize() -> NSSize {
        let ch = Store.shared.character
        let h = (ch["size"] as? NSNumber)?.doubleValue ?? 140
        let ar = (ch["aspect"] as? NSNumber)?.doubleValue ?? 1.0   // width / height
        return NSSize(width: max(40, h * ar), height: max(40, h))
    }

    private func setCharacterHeight(_ h: CGFloat, width: CGFloat) {
        charSize = NSSize(width: max(40, width), height: max(40, h))
        let newStage = stageRect(for: charPoint)
        panel.setFrame(newStage, display: true)
        applyAnchor(force: true)
    }

    /// Where the stage window should sit for a given character point.
    private func stageRect(for point: NSPoint) -> NSRect {
        let s = stageSize
        let raw = NSRect(x: point.x - s.width / 2,
                         y: point.y - 40,             // a little room beneath the feet
                         width: s.width, height: s.height)
        return ScreenGeometry.clampToVisible(raw)
    }

    /// Clamp the character point so the whole character stays on a display.
    private func clampCharPoint(_ p: NSPoint) -> NSPoint {
        let screen = ScreenGeometry.screen(containing: NSRect(x: p.x, y: p.y, width: 1, height: 1))
        let vf = screen.visibleFrame
        let halfW = charSize.width / 2
        return NSPoint(
            x: min(max(p.x, vf.minX + halfW), vf.maxX - halfW),
            y: min(max(p.y, vf.minY), vf.maxY - charSize.height)
        )
    }

    private func moveCharacter(to p: NSPoint) {
        guard !isSliding else { return }
        charPoint = clampCharPoint(p)
        let rect = stageRect(for: charPoint)
        if panel.frame != rect { panel.setFrame(rect, display: true) }
        applyAnchor(force: false)
    }

    /// Tell the renderer where inside the stage to draw the character.
    /// How much travel the character has left in each direction, plus its height
    /// above the floor. This is the world model the renderer integrates against.
    private func bodyGeometry(appliedFrom before: NSPoint) -> [String: Any] {
        let screen = ScreenGeometry.screen(containing: panel.frame)
        let vf = screen.visibleFrame
        let halfW = charSize.width / 2
        return [
            "dx": charPoint.x - before.x,
            "dy": -(charPoint.y - before.y),
            "altitude": max(0, charPoint.y - vf.minY),
            "roomLeft": max(0, charPoint.x - halfW - vf.minX),
            "roomRight": max(0, vf.maxX - halfW - charPoint.x),
            "roomAbove": max(0, vf.maxY - (charPoint.y + charSize.height))
        ]
    }

    private func applyAnchor(force: Bool) {
        let f = panel.frame
        let ax = charPoint.x - f.minX
        let ay = f.height - (charPoint.y - f.minY)     // convert to CSS top-left origin
        let anchor = NSPoint(x: ax, y: ay)
        if !force && abs(anchor.x - lastEmittedAnchor.x) < 0.5 && abs(anchor.y - lastEmittedAnchor.y) < 0.5 {
            return
        }
        lastEmittedAnchor = anchor

        let screen = ScreenGeometry.screen(containing: f)
        router.emit("stage", [
            "w": f.width, "h": f.height,
            "anchorX": ax, "anchorY": ay,
            "charW": charSize.width, "charH": charSize.height,
            // Travel available around the character: the bubble uses it to pick a
            // side, and the physics body uses it as its world bounds.
            "roomLeft": max(0, charPoint.x - charSize.width / 2 - screen.visibleFrame.minX),
            "roomRight": max(0, screen.visibleFrame.maxX - charSize.width / 2 - charPoint.x),
            "roomAbove": max(0, screen.visibleFrame.maxY - (charPoint.y + charSize.height)),
            "roomBelow": max(0, charPoint.y - screen.visibleFrame.minY)
        ])
    }

    private func snapToCorner(_ corner: String) {
        let screen = ScreenGeometry.screen(containing: panel.frame)
        let vf = screen.visibleFrame
        let pad: CGFloat = 28
        var p = NSPoint(x: vf.maxX - charSize.width / 2 - pad, y: vf.minY + pad)
        switch corner {
        case "bottom-left":  p = NSPoint(x: vf.minX + charSize.width / 2 + pad, y: vf.minY + pad)
        case "bottom-right": p = NSPoint(x: vf.maxX - charSize.width / 2 - pad, y: vf.minY + pad)
        case "top-left":     p = NSPoint(x: vf.minX + charSize.width / 2 + pad, y: vf.maxY - charSize.height - pad)
        case "top-right":    p = NSPoint(x: vf.maxX - charSize.width / 2 - pad, y: vf.maxY - charSize.height - pad)
        default: break
        }
        moveCharacter(to: p)
        persistPosition(mode: corner)
        // Choosing a top corner with gravity on is a deliberate "drop it from
        // there" — the renderer's world takes over from here.
        router.emit("pet:placed", ["corner": corner])
    }

    private func persistPosition(mode: String) {
        let screen = ScreenGeometry.screen(containing: panel.frame)
        let vf = screen.visibleFrame
        let fx = vf.width  > 0 ? (charPoint.x - vf.minX) / vf.width  : 0.5
        let fy = vf.height > 0 ? (charPoint.y - vf.minY) / vf.height : 0.1
        Store.shared.patch(["character": ["position": [
            "mode": mode,
            "screen": ScreenGeometry.identity(for: screen),
            "fx": fx, "fy": fy
        ]]])
        // No need to push state back: renderers now only ever patch the slice
        // they own, and neither of them writes `character`, so this cannot be
        // clobbered by a later save.
    }

    private func restoredCharPoint() -> NSPoint {
        let pos = (Store.shared.character["position"] as? [String: Any]) ?? [:]
        let mode = pos["mode"] as? String ?? "bottom-right"
        let gravity = Store.shared.prefBool("gravity", true)

        if mode != "custom", let fixed = cornerPoint(mode) {
            // With gravity on, a remembered corner still means "this side of the
            // screen" — the floor decides the height.
            return gravity ? NSPoint(x: fixed.x, y: floorY(for: fixed)) : fixed
        }

        if let fx = num(pos["fx"]) {
            let screen = ScreenGeometry.screen(withIdentity: pos["screen"] as? String) ?? ScreenGeometry.fallbackScreen
            let vf = screen.visibleFrame
            let x = vf.minX + fx * vf.width
            let y = gravity ? vf.minY : vf.minY + (num(pos["fy"]) ?? 0.1) * vf.height
            return clampCharPoint(NSPoint(x: x, y: y))
        }
        return cornerPoint("bottom-right") ?? .zero
    }

    /// The floor: the bottom of the usable area, so the pet stands on top of the
    /// Dock rather than behind it.
    private func floorY(for point: NSPoint) -> CGFloat {
        let screen = ScreenGeometry.screen(containing: NSRect(x: point.x, y: point.y, width: 1, height: 1))
        return screen.visibleFrame.minY
    }

    private func cornerPoint(_ corner: String) -> NSPoint? {
        let pos = (Store.shared.character["position"] as? [String: Any]) ?? [:]
        let screen = ScreenGeometry.screen(withIdentity: pos["screen"] as? String) ?? ScreenGeometry.fallbackScreen
        let vf = screen.visibleFrame
        let pad: CGFloat = 28
        switch corner {
        case "bottom-left":  return NSPoint(x: vf.minX + charSize.width / 2 + pad, y: vf.minY + pad)
        case "bottom-right": return NSPoint(x: vf.maxX - charSize.width / 2 - pad, y: vf.minY + pad)
        case "top-left":     return NSPoint(x: vf.minX + charSize.width / 2 + pad, y: vf.maxY - charSize.height - pad)
        case "top-right":    return NSPoint(x: vf.maxX - charSize.width / 2 - pad, y: vf.maxY - charSize.height - pad)
        default: return nil
        }
    }

    // MARK: - Click-through

    /// A borderless WKWebView swallows every click inside its bounds, so we
    /// decide per mouse position whether the window should accept events at all.
    /// The renderer publishes the rectangles that are actually "solid".
    private func installMouseMonitor() {
        mouseMonitor = NSEvent.addGlobalMonitorForEvents(matching: [.mouseMoved, .leftMouseDragged]) { [weak self] _ in
            self?.refreshClickThrough()
        }
        refreshClickThrough()
    }

    func refreshClickThrough() {
        guard let panel = panel, panel.isVisible, !isSliding else { return }
        if isDragging || forceInteractive {
            if panel.ignoresMouseEvents { panel.ignoresMouseEvents = false }
            return
        }
        let mouse = NSEvent.mouseLocation
        let f = panel.frame
        // Convert the cursor into window-local, top-left-origin CSS points.
        let local = NSPoint(x: mouse.x - f.minX, y: f.height - (mouse.y - f.minY))
        let pad: CGFloat = 3     // small forgiveness band so fast entries still register
        let inside = hitRects.contains { $0.insetBy(dx: -pad, dy: -pad).contains(local) }
        if panel.ignoresMouseEvents == inside {
            panel.ignoresMouseEvents = !inside
        }
    }

    // MARK: - Display changes

    private func observeScreenChanges() {
        NotificationCenter.default.addObserver(
            forName: NSApplication.didChangeScreenParametersNotification,
            object: nil, queue: .main) { [weak self] _ in
                guard let self = self else { return }
                // A display was added/removed or a resolution changed: re-derive a
                // safe position rather than trusting the old absolute point.
                self.charPoint = self.clampCharPoint(self.restoredCharPoint())
                self.panel.setFrame(self.stageRect(for: self.charPoint), display: true)
                self.applyAnchor(force: true)
                self.router.emit("screens:changed", ["count": NSScreen.screens.count])
            }
    }

    // MARK: - Public shell actions

    func applyAlwaysOnTop(_ on: Bool) { panel.applyAlwaysOnTop(on) }

    func summon() {
        // Bring the pet somewhere obvious and visible on the active screen.
        // An explicit summon overrides a deliberate hide.
        hiddenReason = .none
        if !panel.isVisible || isOffScreen() { showAnimated() }
        let screen = NSScreen.main ?? ScreenGeometry.fallbackScreen
        let current = ScreenGeometry.screen(containing: panel.frame)
        if ScreenGeometry.identity(for: screen) != ScreenGeometry.identity(for: current) {
            let vf = screen.visibleFrame
            moveCharacter(to: NSPoint(x: vf.maxX - charSize.width / 2 - 28, y: vf.minY + 28))
            persistPosition(mode: "custom")
        }
        if !isSliding { panel.orderFrontRegardless() }
        router.emit("shell:summon", [:])
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        NSLog("[pet] renderer failed to load: %@", error.localizedDescription)
    }
}

enum PetError: LocalizedError {
    case badPayload
    var errorDescription: String? { "Malformed payload" }
}

func num(_ v: Any?) -> CGFloat? {
    if let n = v as? NSNumber { return CGFloat(n.doubleValue) }
    if let d = v as? Double { return CGFloat(d) }
    if let i = v as? Int { return CGFloat(i) }
    return nil
}
