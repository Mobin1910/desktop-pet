import AppKit

final class AppDelegate: NSObject, NSApplicationDelegate {
    static var shared: AppDelegate?

    enum Origin { case pet, ui }

    let pet = PetController()
    let uiWindow = UIWindowController()
    private let statusItem = StatusItemController()
    private let hotKeys = HotKeyManager()

    func applicationDidFinishLaunching(_ notification: Notification) {
        AppDelegate.shared = self
        NSApp.setActivationPolicy(.accessory)   // menu-bar app, no Dock icon

        pet.build()
        statusItem.build()
        hotKeys.start { [weak self] action in self?.trigger(action) }
        observeSystemEvents()

        if Store.shared.onboarded {
            // Slides in once the renderer has the character on screen.
            pet.requestShow()
        } else {
            // First run: greet in the real window, then hand over to the pet.
            openUI(route: "onboarding")
        }

        if Store.shared.prefBool("nativeNotifications", false) { Notifier.prepare() }
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { false }

    // MARK: - Cross-window state fan-out

    func stateDidChangeExternally(from origin: Origin) {
        switch origin {
        case .pet: uiWindow.notifyStateChanged()
        case .ui:  pet.router.emit("state:changed", ["state": Store.shared.state])
        }
    }

    func openUI(route: String) { uiWindow.open(route: route) }

    /// Anything triggered from the menu bar should slide the pet back in first,
    /// otherwise the request lands on a pet nobody can see.
    func emitToPet(_ name: String, _ payload: [String: Any] = [:]) {
        pet.ensureVisible()
        pet.router.emit(name, payload)
    }

    func petMoveToCorner(_ corner: String) {
        // The controller owns geometry; route through its op table so there is
        // exactly one implementation of corner placement.
        _ = try? pet.router.invoke("pet.moveToCorner", ["corner": corner])
    }

    // MARK: - Shortcut / menu actions

    func trigger(_ action: HotKeyManager.Action) {
        pet.ensureVisible()
        switch action {
        case .summon:      pet.summon()
        case .addTask:     pet.router.emit("shell:addTask", [:])
        case .showToday:   pet.router.emit("shell:showToday", [:])
        case .togglePause: pet.router.emit("shell:togglePause", [:])
        }
    }

    func setPausedLabel(_ label: String?) { statusItem.setPausedLabel(label) }

    // MARK: - System events

    private func observeSystemEvents() {
        let nc = NSWorkspace.shared.notificationCenter

        nc.addObserver(forName: NSWorkspace.didWakeNotification, object: nil, queue: .main) { [weak self] _ in
            // Timers drift across sleep; the renderer re-evaluates its whole
            // schedule from wall-clock time when it hears this.
            self?.pet.router.emit("system:wake", ["now": Date().timeIntervalSince1970 * 1000])
            self?.pet.refreshClickThrough()
        }
        nc.addObserver(forName: NSWorkspace.willSleepNotification, object: nil, queue: .main) { [weak self] _ in
            self?.pet.router.emit("system:sleep", [:])
        }
        nc.addObserver(forName: NSWorkspace.screensDidWakeNotification, object: nil, queue: .main) { [weak self] _ in
            self?.pet.router.emit("system:wake", ["now": Date().timeIntervalSince1970 * 1000])
        }
        nc.addObserver(forName: NSWorkspace.sessionDidBecomeActiveNotification, object: nil, queue: .main) { [weak self] _ in
            self?.pet.router.emit("system:wake", ["now": Date().timeIntervalSince1970 * 1000])
        }

        // System clock / timezone moved under us.
        NotificationCenter.default.addObserver(forName: .NSSystemClockDidChange, object: nil, queue: .main) { [weak self] _ in
            self?.pet.router.emit("system:clockChanged", [
                "now": Date().timeIntervalSince1970 * 1000,
                "timezone": TimeZone.current.identifier
            ])
        }
        NotificationCenter.default.addObserver(forName: .NSSystemTimeZoneDidChange, object: nil, queue: .main) { [weak self] _ in
            self?.pet.router.emit("system:clockChanged", [
                "now": Date().timeIntervalSince1970 * 1000,
                "timezone": TimeZone.current.identifier
            ])
        }
    }

    func applicationWillTerminate(_ notification: Notification) {
        pet.router.emit("system:quitting", [:])
    }
}
