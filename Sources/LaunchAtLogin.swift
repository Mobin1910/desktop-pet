import Foundation
import ServiceManagement
import AppKit

/// Start-with-the-computer support.
///
/// `SMAppService` is the modern path but only works for a bundle macOS trusts.
/// For an ad-hoc-signed local build we fall back to a plain LaunchAgent plist,
/// which works for any app the user can run.
enum LaunchAtLogin {

    private static var agentLabel: String { "com.desktoppet.launcher" }
    private static var agentURL: URL {
        FileManager.default.homeDirectoryForCurrentUser
            .appendingPathComponent("Library/LaunchAgents/\(agentLabel).plist")
    }

    static var isEnabled: Bool {
        if #available(macOS 13.0, *) {
            if SMAppService.mainApp.status == .enabled { return true }
        }
        return FileManager.default.fileExists(atPath: agentURL.path)
    }

    @discardableResult
    static func set(_ enabled: Bool) -> Bool {
        // Try the first-class API; if the bundle is not registerable, use the agent.
        if #available(macOS 13.0, *) {
            do {
                if enabled {
                    if SMAppService.mainApp.status != .enabled { try SMAppService.mainApp.register() }
                } else {
                    if SMAppService.mainApp.status == .enabled { try SMAppService.mainApp.unregister() }
                    removeAgent()
                }
                if SMAppService.mainApp.status == .enabled || !enabled { return true }
            } catch {
                NSLog("[launch] SMAppService unavailable (%@), falling back to LaunchAgent",
                      error.localizedDescription)
            }
        }
        return enabled ? writeAgent() : removeAgent()
    }

    private static func writeAgent() -> Bool {
        let exec = Bundle.main.bundlePath
        let plist: [String: Any] = [
            "Label": agentLabel,
            "ProgramArguments": ["/usr/bin/open", "-a", exec],
            "RunAtLoad": true,
            "ProcessType": "Interactive"
        ]
        do {
            try FileManager.default.createDirectory(at: agentURL.deletingLastPathComponent(),
                                                   withIntermediateDirectories: true)
            let data = try PropertyListSerialization.data(fromPropertyList: plist, format: .xml, options: 0)
            try data.write(to: agentURL, options: .atomic)
            return true
        } catch {
            NSLog("[launch] could not write LaunchAgent: %@", error.localizedDescription)
            return false
        }
    }

    @discardableResult
    private static func removeAgent() -> Bool {
        try? FileManager.default.removeItem(at: agentURL)
        return true
    }
}
