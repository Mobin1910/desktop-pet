import AppKit
import WebKit
import UniformTypeIdentifiers

/// The one conventional window in the app: onboarding and settings.
/// Everything the pet does day to day happens in the transparent panel instead.
final class UIWindowController: NSObject, WKNavigationDelegate, WKUIDelegate, NSWindowDelegate {

    private var window: NSWindow?
    private var webView: WKWebView!
    let router = BridgeRouter()
    private let assetHandler = AssetSchemeHandler()
    private var pendingRoute: String = "settings"

    func open(route: String) {
        pendingRoute = route
        if let w = window {
            router.emit("route", ["route": route])
            if !w.isVisible { centre(w, on: NSScreen.main) }
            raise(w)
            return
        }
        build(route: route)
    }

    var isOpen: Bool { window?.isVisible ?? false }

    private func build(route: String) {
        let size = route == "onboarding" ? NSSize(width: 720, height: 620)
                                        : NSSize(width: 760, height: 700)
        let w = NSWindow(contentRect: NSRect(origin: .zero, size: size),
                         styleMask: [.titled, .closable, .fullSizeContentView],
                         backing: .buffered, defer: false)
        w.title = route == "onboarding" ? "Meet your desktop buddy" : "Desktop Pet"
        w.titlebarAppearsTransparent = true
        w.titleVisibility = .hidden
        w.isMovableByWindowBackground = true
        w.backgroundColor = NSColor(calibratedRed: 0.055, green: 0.067, blue: 0.09, alpha: 1)
        w.delegate = self
        w.isReleasedWhenClosed = false
        centre(w, on: NSScreen.main)

        let cfg = WKWebViewConfiguration()
        cfg.setURLSchemeHandler(assetHandler, forURLScheme: AssetSchemeHandler.scheme)
        let ucc = WKUserContentController()
        ucc.addUserScript(WKUserScript(source: BridgeRouter.injectedScript,
                                       injectionTime: .atDocumentStart, forMainFrameOnly: true))
        ucc.addScriptMessageHandler(router, contentWorld: .page, name: "pet")
        cfg.userContentController = ucc
        cfg.preferences.setValue(true, forKey: "developerExtrasEnabled")

        webView = WKWebView(frame: NSRect(origin: .zero, size: size), configuration: cfg)
        webView.autoresizingMask = [.width, .height]
        webView.navigationDelegate = self
        // Without a UI delegate, WKWebView silently ignores a click on
        // <input type="file"> — no panel, no error. This is what makes both
        // "Replace…" and onboarding's "click to choose a file" work at all.
        webView.uiDelegate = self
        webView.setValue(false, forKey: "drawsBackground")
        w.contentView = webView
        router.attach(webView)
        registerOps()

        let url = Bundle.main.url(forResource: "ui", withExtension: "html", subdirectory: "Web")
            ?? URL(fileURLWithPath: "Web/ui.html")
        webView.loadFileURL(url, allowingReadAccessTo: url.deletingLastPathComponent())

        window = w
        raise(w)
    }

    /// Centre on the display the user is actually looking at, not whichever
    /// screen AppKit happens to assign to a zero-origin window.
    private func centre(_ w: NSWindow, on screen: NSScreen?) {
        let s = screen ?? ScreenGeometry.fallbackScreen
        let vf = s.visibleFrame
        let size = w.frame.size
        w.setFrameOrigin(NSPoint(x: vf.midX - size.width / 2,
                                 y: vf.midY - size.height / 2))
    }

    /// A menu-bar app has no Dock icon, and macOS will not always let it pull a
    /// window above the frontmost app on request. So this window floats while it
    /// is the one you are using, and drops to a normal level the moment you
    /// click away — visible when wanted, never hovering over your work.
    private func raise(_ w: NSWindow) {
        w.level = .floating
        w.orderFrontRegardless()
        NSApp.activate(ignoringOtherApps: true)
        w.makeKeyAndOrderFront(nil)
    }

    func windowDidBecomeKey(_ notification: Notification) {
        window?.level = .floating
    }

    func windowDidResignKey(_ notification: Notification) {
        window?.level = .normal
    }

    private func registerOps() {
        router.register("shell.ready") { [weak self] _ in
            guard let self = self else { return nil }
            self.router.markReady()
            return [
                "state": Store.shared.state,
                "route": self.pendingRoute,
                "assetScheme": AssetSchemeHandler.scheme,
                "launchAtLogin": LaunchAtLogin.isEnabled,
                "now": Date().timeIntervalSince1970 * 1000
            ]
        }

        router.register("state.get") { _ in Store.shared.state }

        // Renderers only ever send the slice of state they own, and it is
        // merged in. Nothing here can overwrite another window's keys.
        router.register("state.patch") { payload in
            guard let s = payload["patch"] as? [String: Any] else { return false }
            Store.shared.patch(s)
            AppDelegate.shared?.stateDidChangeExternally(from: .ui)
            return true
        }

        router.register("prefs.patch") { payload in
            Store.shared.patch(payload)
            AppDelegate.shared?.stateDidChangeExternally(from: .ui)
            return true
        }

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

        /// Copy a character that ships inside the app into the user's data
        /// directory, so from that point on it behaves exactly like one they
        /// uploaded — same storage, same history, same pruning. Idempotent.
        router.register("character.installBuiltin") { payload in
            guard let name = payload["name"] as? String,
                  name.range(of: "^[a-z0-9_-]+$", options: .regularExpression) != nil else {
                throw PetError.badPayload
            }
            let id = "builtin-" + name

            if let existing = Store.shared.characterURL(id: id) {
                return ["id": id, "aspect": Store.aspectOfImage(at: existing) ?? 1.0, "installed": false]
            }
            guard let src = Bundle.main.url(forResource: name, withExtension: "png",
                                            subdirectory: "characters"),
                  let data = try? Data(contentsOf: src) else {
                throw PetError.badPayload
            }
            let url = try Store.shared.writeCharacter(id: id, pngData: data)
            return ["id": id, "aspect": Store.aspectOfImage(at: url) ?? 1.0, "installed": true]
        }

        router.register("character.prune") { payload in
            Store.shared.pruneCharacters(keeping: Set(payload["keep"] as? [String] ?? []))
            return true
        }

        router.register("pet.moveToCorner") { payload in
            guard let c = payload["corner"] as? String else { return false }
            DispatchQueue.main.async { AppDelegate.shared?.petMoveToCorner(c) }
            return true
        }

        router.register("pet.setAlwaysOnTop") { payload in
            let on = payload["enabled"] as? Bool ?? true
            DispatchQueue.main.async { AppDelegate.shared?.pet.applyAlwaysOnTop(on) }
            return true
        }

        router.register("shell.setLaunchAtLogin") { payload in
            LaunchAtLogin.set(payload["enabled"] as? Bool ?? false)
        }

        router.register("shell.testReminder") { payload in
            let id = payload["id"] as? String
            DispatchQueue.main.async {
                AppDelegate.shared?.pet.showAnimated()
                AppDelegate.shared?.pet.router.emit("shell:testReminder", id == nil ? [:] : ["id": id!])
            }
            return true
        }

        router.register("shell.previewEvent") { payload in
            guard let e = payload["event"] as? String else { return false }
            DispatchQueue.main.async { AppDelegate.shared?.pet.router.emit("ui:previewEvent", ["event": e]) }
            return true
        }

        router.register("ui.finishOnboarding") { _ in
            DispatchQueue.main.async {
                AppDelegate.shared?.pet.router.emit("ui:onboardingComplete", [:])
                AppDelegate.shared?.uiWindow.close()
                AppDelegate.shared?.pet.showAnimated()
            }
            return true
        }

        router.register("ui.close") { _ in
            DispatchQueue.main.async { AppDelegate.shared?.uiWindow.close() }
            return true
        }

        router.register("ui.resize") { [weak self] payload in
            guard let self = self, let w = num(payload["w"]), let h = num(payload["h"]) else { return false }
            DispatchQueue.main.async {
                guard let win = self.window else { return }
                var f = win.frame
                let dh = h - f.height
                f.origin.y -= dh
                f.size = NSSize(width: w, height: h)
                win.setFrame(f, display: true, animate: true)
            }
            return true
        }

        router.register("shell.log") { payload in
            NSLog("[ui] %@", String(describing: payload["msg"] ?? ""))
            return true
        }

        router.register("shell.quit") { _ in
            DispatchQueue.main.async { NSApp.terminate(nil) }
            return true
        }
    }

    func close() { window?.orderOut(nil) }

    func notifyStateChanged() { router.emit("state:changed", ["state": Store.shared.state]) }

    // MARK: - File picker

    func webView(_ webView: WKWebView,
                 runOpenPanelWith parameters: WKOpenPanelParameters,
                 initiatedByFrame frame: WKFrameInfo,
                 completionHandler: @escaping ([URL]?) -> Void) {
        let picker = NSOpenPanel()
        picker.canChooseFiles = true
        picker.canChooseDirectories = false
        picker.resolvesAliases = true
        picker.allowsMultipleSelection = parameters.allowsMultipleSelection
        picker.allowedContentTypes = [.png, .jpeg, .gif, .webP, .image]
        picker.message = "Choose a character image"
        picker.prompt = "Use this image"
        picker.directoryURL = FileManager.default.urls(for: .downloadsDirectory, in: .userDomainMask).first

        if let w = window, w.isVisible {
            // A sheet, so the picker can never end up lost behind the window.
            picker.beginSheetModal(for: w) { response in
                completionHandler(response == .OK ? picker.urls : nil)
            }
        } else {
            completionHandler(picker.runModal() == .OK ? picker.urls : nil)
        }
    }

    func windowWillClose(_ notification: Notification) {
        // Keep the instance around; rebuilding the web view on every open is wasteful.
        router.emit("ui:closing", [:])
    }
}
