import UIKit
import UserNotifications

/// "Reply finished" notifications (the server's notify hook, from the page's
/// /api/app/notify). Local notifications need no paid account. Permission is
/// asked the first time the page starts generating, not at launch.
final class Notifications: NSObject, UNUserNotificationCenterDelegate {
    static let shared = Notifications()
    private var asked = false

    func install() {
        UNUserNotificationCenter.current().delegate = self
    }

    /// Asks once, while the app is in front (the only time iOS shows the prompt).
    func askIfUndecided() {
        guard !asked, UIApplication.shared.applicationState == .active else { return }
        asked = true
        let center = UNUserNotificationCenter.current()
        center.getNotificationSettings { settings in
            guard settings.authorizationStatus == .notDetermined else { return }
            center.requestAuthorization(options: [.alert, .sound]) { granted, _ in
                ServerHost.log("notification permission: \(granted ? "granted" : "denied")")
            }
        }
    }

    func show(title: String, body: String) {
        // The page skips the notification while it is in front; so does the shell.
        guard UIApplication.shared.applicationState != .active else { return }
        let content = UNMutableNotificationContent()
        content.title = title.isEmpty ? "RisuPost" : title
        content.body = body
        content.sound = .default
        let request = UNNotificationRequest(identifier: "reply", content: content, trigger: nil)
        UNUserNotificationCenter.current().add(request) { error in
            if let error = error { ServerHost.log("notification failed: \(error.localizedDescription)") }
        }
    }

    func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification, withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void) {
        completionHandler([])
    }
}
