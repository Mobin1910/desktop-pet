import Foundation
import UserNotifications
import AppKit

/// Native notifications are only a *fallback* — the pet is the primary channel.
/// We only ever reach for these when the pet cannot be seen.
enum Notifier {
    private static var authorised = false
    private static var requested = false

    static func prepare() {
        guard !requested else { return }
        requested = true
        UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound]) { granted, _ in
            authorised = granted
        }
    }

    static func show(title: String, body: String) {
        prepare()
        let content = UNMutableNotificationContent()
        content.title = title
        content.body = body
        content.sound = nil
        let req = UNNotificationRequest(identifier: UUID().uuidString, content: content, trigger: nil)
        UNUserNotificationCenter.current().add(req) { err in
            if let err = err { NSLog("[notify] %@", err.localizedDescription) }
        }
    }
}
