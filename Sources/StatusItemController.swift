import AppKit

/// Menu-bar presence. Intentionally thin — this is a shortcut surface, not the
/// product. Everything here is also reachable through the pet itself.
final class StatusItemController: NSObject {

    private var item: NSStatusItem!
    private let menu = NSMenu()
    private var pausedUntilLabel: String?

    func build() {
        item = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
        if let button = item.button {
            button.image = StatusItemController.icon()
            button.image?.isTemplate = true
            button.toolTip = "Desktop Pet"
        }
        menu.delegate = self
        item.menu = menu
        rebuild()
    }

    /// Small paw-ish glyph drawn in code so the app needs no image assets.
    private static func icon() -> NSImage {
        let size = NSSize(width: 18, height: 18)
        let img = NSImage(size: size)
        img.lockFocus()
        NSColor.black.setFill()
        // body
        NSBezierPath(ovalIn: NSRect(x: 4.5, y: 2.5, width: 9, height: 7.5)).fill()
        // toes
        for (x, y, d) in [(3.0, 10.5, 3.6), (6.6, 12.6, 3.8), (10.6, 12.6, 3.8), (14.0, 10.5, 3.6)] {
            NSBezierPath(ovalIn: NSRect(x: x, y: y, width: d, height: d)).fill()
        }
        img.unlockFocus()
        img.isTemplate = true
        return img
    }

    func setPausedLabel(_ label: String?) {
        pausedUntilLabel = label
        rebuild()
    }

    private func petName() -> String {
        let n = Store.shared.character["displayName"] as? String
        return (n?.isEmpty == false ? n! : "your pet")
    }

    private func rebuild() {
        menu.removeAllItems()

        if let p = pausedUntilLabel {
            let header = NSMenuItem(title: "Reminders paused \(p)", action: nil, keyEquivalent: "")
            header.isEnabled = false
            menu.addItem(header)
            menu.addItem(.separator())
        }

        // The on-demand way in. Nothing here waits for the check-in frequency.
        add("Talk to \(petName()) now", "p") { AppDelegate.shared?.trigger(.summon) }
        add("Check in on today", "") { AppDelegate.shared?.emitToPet("shell:checkinNow") }
        add("Give \(petName()) a treat", "") { AppDelegate.shared?.emitToPet("shell:treats") }
        add("Show me a wellbeing reminder", "") { AppDelegate.shared?.emitToPet("shell:testReminder") }
        menu.addItem(.separator())
        add("Add task…", "n") { AppDelegate.shared?.trigger(.addTask) }
        add("Today's tasks", "t") { AppDelegate.shared?.trigger(.showToday) }
        menu.addItem(.separator())
        add(pausedUntilLabel == nil ? "Pause reminders for 1 hour" : "Resume reminders", "") {
            AppDelegate.shared?.trigger(.togglePause)
        }
        add("Pause for the rest of today", "") {
            AppDelegate.shared?.emitToPet("shell:pauseToday")
        }
        menu.addItem(.separator())
        add("Bring pet to this screen", "") { AppDelegate.shared?.pet.summon() }
        add(AppDelegate.shared?.pet.isVisible == false ? "Show pet" : "Hide pet", "") {
            AppDelegate.shared?.pet.toggleVisible()
        }
        menu.addItem(.separator())
        add("Settings…", ",") { AppDelegate.shared?.openUI(route: "settings") }
        menu.addItem(.separator())
        add("Quit Desktop Pet", "q") { NSApp.terminate(nil) }
    }

    private func add(_ title: String, _ key: String, _ action: @escaping () -> Void) {
        let mi = NSMenuItem(title: title, action: #selector(MenuAction.fire), keyEquivalent: key)
        if !key.isEmpty { mi.keyEquivalentModifierMask = [.command] }
        let target = MenuAction(action)
        mi.target = target
        mi.representedObject = target      // keep the closure box alive
        menu.addItem(mi)
    }
}

extension StatusItemController: NSMenuDelegate {
    func menuWillOpen(_ menu: NSMenu) {
        AppDelegate.shared?.pet.router.emit("shell:menuOpened", [:])
    }
}

/// Tiny box so each menu item can carry its own closure.
private final class MenuAction: NSObject {
    private let block: () -> Void
    init(_ block: @escaping () -> Void) { self.block = block }
    @objc func fire() { block() }
}
