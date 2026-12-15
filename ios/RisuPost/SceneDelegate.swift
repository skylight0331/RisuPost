import UIKit

final class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?
    private var webController: WebViewController?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        guard let windowScene = scene as? UIWindowScene else { return }
        let window = UIWindow(windowScene: windowScene)
        let controller = WebViewController()
        window.rootViewController = controller
        window.backgroundColor = Theme.background
        window.makeKeyAndVisible()
        self.window = window
        webController = controller
        // Files the app was launched with ("Open in RisuPost" from Files, Share).
        IncomingFiles.shared.receive(connectionOptions.urlContexts.map(\.url))
    }

    func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
        IncomingFiles.shared.receive(URLContexts.map(\.url))
    }

    func sceneWillEnterForeground(_ scene: UIScene) {
        ServerHost.shared.enteredForeground()
        Notifications.shared.hideProgress()
        webController?.appWillEnterForeground()
    }

    func sceneWillResignActive(_ scene: UIScene) {
        ServerHost.shared.protectGeneration()
    }

    func sceneDidBecomeActive(_ scene: UIScene) {
        ServerHost.shared.enteredForeground()
    }

    func sceneDidEnterBackground(_ scene: UIScene) {
        ServerHost.shared.enteredBackground(pageBusy: webController?.pageBusy ?? false)
        Notifications.shared.showProgress()
    }
}
