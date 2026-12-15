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

    private let progressID = "reply-progress"
    private var progress: (text: String, since: TimeInterval)?
    private var lastProgressAt: TimeInterval = 0
    private var showingProgress = false

    func updateProgress(_ text: String, since: Double, count: Int) {
        guard count > 0, !text.isEmpty, since.isFinite, since > 0 else {
            progress = nil
            hideProgress()
            return
        }
        progress = (String(text.prefix(120)), since / 1000)
        if UIApplication.shared.applicationState == .background { showProgress() }
    }

    func showProgress() {
        guard let progress = progress else { return }
        let now = Date().timeIntervalSince1970
        guard !showingProgress || now - lastProgressAt >= 10 else { return }
        lastProgressAt = now
        showingProgress = true
        // Replace a single quiet notification. Never put a prompt or reply
        // in it, and do not schedule guessed future completion times.
        let content = UNMutableNotificationContent()
        content.title = "RisuPost"
        let elapsed = Int(min(86400, max(0, now - progress.since)))
        content.body = progress.text + String(format: " · %d:%02d", elapsed / 60, elapsed % 60)
        if #available(iOS 15.0, *) { content.interruptionLevel = .passive }
        let request = UNNotificationRequest(identifier: progressID, content: content, trigger: nil)
        UNUserNotificationCenter.current().add(request) { error in
            if let error = error { ServerHost.log("progress notification failed: \(error.localizedDescription)") }
        }
    }

    func hideProgress() {
        showingProgress = false
        let center = UNUserNotificationCenter.current()
        center.removePendingNotificationRequests(withIdentifiers: [progressID])
        center.removeDeliveredNotifications(withIdentifiers: [progressID])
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
