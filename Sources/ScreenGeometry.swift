import AppKit

/// Multi-monitor aware placement helpers.
///
/// Everything here works in AppKit's global (bottom-left origin) coordinate
/// space. The pet remembers a *screen identity* plus a *fractional offset*
/// inside that screen rather than raw absolute pixels, so a resolution change
/// or a display being unplugged relocates the pet sensibly instead of losing it.
enum ScreenGeometry {

    struct Anchor {
        var screenID: String       // stable-ish identity of the display
        var fx: CGFloat            // 0..1 fraction across the visible frame
        var fy: CGFloat            // 0..1 fraction up the visible frame
    }

    static func identity(for screen: NSScreen) -> String {
        if let num = screen.deviceDescription[NSDeviceDescriptionKey("NSScreenNumber")] as? NSNumber {
            // Include size so a mode change on the same display still matches.
            return "\(num.intValue)"
        }
        return "\(Int(screen.frame.width))x\(Int(screen.frame.height))"
    }

    static func screen(withIdentity id: String?) -> NSScreen? {
        guard let id = id else { return nil }
        return NSScreen.screens.first { identity(for: $0) == id }
    }

    static var fallbackScreen: NSScreen {
        NSScreen.main ?? NSScreen.screens.first ?? NSScreen()
    }

    /// Screen whose visible frame contains the largest part of `rect`.
    static func screen(containing rect: NSRect) -> NSScreen {
        var best = fallbackScreen
        var bestArea: CGFloat = -1
        for s in NSScreen.screens {
            let i = s.visibleFrame.intersection(rect)
            let area = i.isNull ? 0 : i.width * i.height
            if area > bestArea { bestArea = area; best = s }
        }
        return best
    }

    static func anchor(for rect: NSRect) -> Anchor {
        let s = screen(containing: rect)
        let vf = s.visibleFrame
        let fx = vf.width  > rect.width  ? (rect.minX - vf.minX) / (vf.width  - rect.width)  : 0
        let fy = vf.height > rect.height ? (rect.minY - vf.minY) / (vf.height - rect.height) : 0
        return Anchor(screenID: identity(for: s), fx: clamp01(fx), fy: clamp01(fy))
    }

    /// Turn a remembered anchor back into an on-screen rect of the given size.
    /// Falls back to the main display if the remembered one is gone.
    static func rect(from anchor: Anchor, size: NSSize) -> NSRect {
        let s = screen(withIdentity: anchor.screenID) ?? fallbackScreen
        let vf = s.visibleFrame
        let x = vf.minX + anchor.fx * max(0, vf.width  - size.width)
        let y = vf.minY + anchor.fy * max(0, vf.height - size.height)
        return clampToVisible(NSRect(x: x, y: y, width: size.width, height: size.height))
    }

    /// Named corner placement on the pet's current (or main) screen.
    static func rect(forCorner corner: String, size: NSSize, on screen: NSScreen?) -> NSRect {
        let s = screen ?? fallbackScreen
        let vf = s.visibleFrame
        let pad: CGFloat = 24
        var x = vf.maxX - size.width - pad
        var y = vf.minY + pad
        switch corner {
        case "bottom-left":  x = vf.minX + pad;                   y = vf.minY + pad
        case "bottom-right": x = vf.maxX - size.width - pad;      y = vf.minY + pad
        case "top-left":     x = vf.minX + pad;                   y = vf.maxY - size.height - pad
        case "top-right":    x = vf.maxX - size.width - pad;      y = vf.maxY - size.height - pad
        default: break
        }
        return clampToVisible(NSRect(x: x, y: y, width: size.width, height: size.height))
    }

    /// Guarantee the rect is reachable by the mouse on some display.
    static func clampToVisible(_ rect: NSRect) -> NSRect {
        // If it already overlaps a display meaningfully, just nudge it inside.
        let s = screen(containing: rect)
        let vf = s.visibleFrame
        var r = rect
        r.size.width = min(r.width, vf.width)
        r.size.height = min(r.height, vf.height)
        r.origin.x = min(max(r.minX, vf.minX), vf.maxX - r.width)
        r.origin.y = min(max(r.minY, vf.minY), vf.maxY - r.height)
        return r
    }

    private static func clamp01(_ v: CGFloat) -> CGFloat { min(max(v, 0), 1) }
}
