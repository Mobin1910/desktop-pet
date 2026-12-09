import AppKit

/// The transparent, frameless window the character lives in.
///
/// It is a non-activating panel so that clicking the pet does not steal focus
/// from whatever the user is actually working in. It can still *become* key on
/// demand (see `allowKeyboard`) for the moments where we need typed input.
final class PetPanel: NSPanel {

    /// Set to true only while an interaction needs the keyboard.
    var allowKeyboard = false

    override var canBecomeKey: Bool { allowKeyboard }
    override var canBecomeMain: Bool { false }

    init(contentRect: NSRect) {
        super.init(contentRect: contentRect,
                   styleMask: [.borderless, .nonactivatingPanel],
                   backing: .buffered,
                   defer: false)
        isOpaque = false
        backgroundColor = .clear
        hasShadow = false
        isMovableByWindowBackground = false
        hidesOnDeactivate = false
        isReleasedWhenClosed = false
        animationBehavior = .none
        // Follow the user across Spaces, and stay usable next to full-screen apps.
        collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .ignoresCycle, .stationary]
        // Keep the pet out of screenshots-of-window lists and Mission Control churn.
        isFloatingPanel = true
        becomesKeyOnlyIfNeeded = true
    }

    /// `.floating` sits above ordinary application windows but below system UI
    /// such as the menu bar and notification banners.
    func applyAlwaysOnTop(_ on: Bool) {
        level = on ? .floating : .normal
    }
}
