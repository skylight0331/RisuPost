import UIKit

@main
final class AppDelegate: UIResponder, UIApplicationDelegate {
    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        ServerHost.shared.prepare()
        Notifications.shared.install()
        return true
    }

    func application(_ application: UIApplication, configurationForConnecting connectingSceneSession: UISceneSession, options: UIScene.ConnectionOptions) -> UISceneConfiguration {
        let config = UISceneConfiguration(name: "Default", sessionRole: connectingSceneSession.role)
        config.delegateClass = SceneDelegate.self
        return config
    }

    /// The system is short of memory: drop what the server can rebuild.
    func applicationDidReceiveMemoryWarning(_ application: UIApplication) {
        ServerHost.shared.releaseMemory()
    }

    /// Rarely called on iOS (a suspended app is killed without it); saves are
    /// also flushed every time the app goes to the background.
    func applicationWillTerminate(_ application: UIApplication) {
        ServerHost.shared.stopNow(timeoutMs: 3_000)
    }
}
