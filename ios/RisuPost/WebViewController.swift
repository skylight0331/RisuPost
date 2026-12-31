import UIKit
import WebKit

enum Theme {
    /// The web UI's page background (dark theme), also behind the status bar.
    static let background = UIColor(red: 0x1b / 255.0, green: 0x17 / 255.0, blue: 0x18 / 255.0, alpha: 1)
}

/// Passes script messages on without the content controller keeping the page's controller alive.
private final class WeakMessageHandler: NSObject, WKScriptMessageHandler {
    weak var target: WKScriptMessageHandler?
    init(_ target: WKScriptMessageHandler) { self.target = target }
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        target?.userContentController(controller, didReceive: message)
    }
}

/// Shows the RisuPost screen served by the in-app server (Android: MainActivity).
///
/// Page contract (src/ts/native/shell.ts, kind 'ios'):
///  - at document start, on the server's own origin only:
///    `window.__RISUPOST_SHELL__ = {token}` (sign-in without the server
///    password, /api/shell-login) and `window.__RISUPOST_IOS__ = {version}`;
///  - `webkit.messageHandlers.risupostIOS.postMessage(...)` from the page:
///    `{type: 'ready'}` once the app has loaded, `{type: 'busy', busy}` while
///    a reply is generated;
///  - everything else goes through the server's /api/app/* routes, as on
///    Windows (opened files, notifications, the new-version notice).
final class WebViewController: UIViewController, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler {
    static let messageHandler = "risupostIOS"
    /// "Starting..." this long and the screen offers a retry (Android: START_TIMEOUT_MS).
    private static let startTimeout: TimeInterval = 30
    /// More page process losses than this within `recoveryWindow` and it stops retrying.
    private static let maxRecoveries = 3
    private static let recoveryWindow: TimeInterval = 60

    weak var appLock: DeviceAppLock?
    private var webView: WKWebView!
    private var downloads: Downloads!
    private let statusPane = UIStackView()
    private let statusLabel = UILabel()
    private let spinner = UIActivityIndicatorView(style: .large)
    private let retryButton = UIButton(type: .system)
    /// For UI tests: carries the identifier "risupost.ready" once the page said it loaded.
    private let readyMarker = UILabel()
    /// For UI tests: "risupost.downloaded" (label = file name) once a download finished.
    private let downloadMarker = UILabel()
    private var loadedPort = 0
    private var loadedToken = ""
    private var gaveUp = false
    private var recoveries: [Date] = []
    private var startTimer: Timer?
    private var resumeCheck = ResumeHealthCheck()
    private(set) var pageBusy = false

    override var preferredStatusBarStyle: UIStatusBarStyle { .lightContent }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = Theme.background
        downloads = Downloads(presenter: self)
        setUpStatusPane()
        setUpReadyMarker()
        webView = makeWebView()
        ServerHost.shared.addListener { [weak self] _ in self?.render() }
        ServerHost.shared.start()
        render()
    }

    // MARK: web view

    private func makeWebView() -> WKWebView {
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .default()
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []
        config.userContentController.add(WeakMessageHandler(self), name: Self.messageHandler)
        let view = WKWebView(frame: .zero, configuration: config)
        view.navigationDelegate = self
        view.uiDelegate = self
        view.allowsBackForwardNavigationGestures = false
        view.allowsLinkPreview = false
        view.isOpaque = false
        view.backgroundColor = Theme.background
        view.scrollView.backgroundColor = Theme.background
        view.scrollView.contentInsetAdjustmentBehavior = .never
        view.isHidden = true
        #if DEBUG
        view.isInspectable = true
        #endif
        view.translatesAutoresizingMaskIntoConstraints = false
        self.view.insertSubview(view, at: 0)
        // Inside the safe area: the page does not use viewport-fit=cover.
        let guide = self.view.safeAreaLayoutGuide
        NSLayoutConstraint.activate([
            view.leadingAnchor.constraint(equalTo: guide.leadingAnchor),
            view.trailingAnchor.constraint(equalTo: guide.trailingAnchor),
            view.topAnchor.constraint(equalTo: guide.topAnchor),
            view.bottomAnchor.constraint(equalTo: self.view.keyboardLayoutGuide.topAnchor),
        ])
        return view
    }

    /// The shell token and the iOS marker, only for documents on the server's origin.
    private func installShellScript(port: Int, token: String) {
        let controller = webView.configuration.userContentController
        controller.removeAllUserScripts()
        let origin = "http://127.0.0.1:\(port)"
        let source = "if (location.origin === \(Self.jsString(origin))) { " +
            "window.__RISUPOST_SHELL__ = Object.freeze({ token: \(Self.jsString(token)) }); " +
            "window.__RISUPOST_IOS__ = Object.freeze({ version: \(Self.jsString(ServerHost.appVersion)) }); }"
        controller.addUserScript(WKUserScript(source: source, injectionTime: .atDocumentStart, forMainFrameOnly: true))
    }

    private static func jsString(_ s: String) -> String {
        let data = try? JSONSerialization.data(withJSONObject: [s], options: [])
        let array = data.flatMap { String(data: $0, encoding: .utf8) } ?? "[\"\"]"
        return String(array.dropFirst().dropLast())
    }

    private func discardWebView() {
        resumeCheck.cancel()
        Notifications.shared.updateProgress("", since: 0, count: 0)
        if pageBusy {
            pageBusy = false
            ServerHost.shared.pageBusyChanged(false)
        }
        UIApplication.shared.isIdleTimerDisabled = false
        let old = webView!
        old.configuration.userContentController.removeScriptMessageHandler(forName: Self.messageHandler)
        old.stopLoading()
        old.navigationDelegate = nil
        old.uiDelegate = nil
        old.removeFromSuperview()
        loadedPort = 0
        loadedToken = ""
        setReady(false)
        webView = makeWebView()
    }

    // MARK: state

    func lockChanged(_ status: String) {
        guard isViewLoaded, webView != nil else { return }
        if loadedPort == 0 && appLock?.covered != true { render() }
        if loadedPort != 0 {
            webView.evaluateJavaScript("window.dispatchEvent(new CustomEvent('risupost-app-lock',{detail:\(status)}))", completionHandler: nil)
        }
    }

    private func render() {
        guard !gaveUp, loadedPort != 0 || appLock?.covered != true else { return }
        startTimer?.invalidate()
        startTimer = nil
        switch ServerHost.shared.state {
        case let .ready(port):
            let token = ServerHost.shared.shellToken
            if loadedPort != port || loadedToken != token {
                loadedPort = port
                loadedToken = token
                setReady(false)
                installShellScript(port: port, token: token)
                if let url = URL(string: "http://127.0.0.1:\(port)/") {
                    webView.load(URLRequest(url: url))
                }
            }
            webView.isHidden = false
            statusPane.isHidden = true
        case .starting, .stopped:
            showStatus("로컬 서버를 시작하는 중…\nStarting the local server…")
            startTimer = Timer.scheduledTimer(withTimeInterval: Self.startTimeout, repeats: false) { [weak self] _ in
                guard let self = self else { return }
                if case .ready = ServerHost.shared.state { return }
                ServerHost.log("the server is still not ready after \(Int(Self.startTimeout)) s")
                self.showFailure("로컬 서버가 시작되지 않습니다.\nThe local server does not start.")
            }
        case let .failed(reason):
            showFailure("로컬 서버를 시작하지 못했습니다.\nThe local server could not start.\n\n\(reason)")
        }
    }

    private func showStatus(_ text: String) {
        webView.isHidden = true
        statusPane.isHidden = false
        statusLabel.text = text
        spinner.startAnimating()
        retryButton.isHidden = true
    }

    private func showFailure(_ text: String) {
        gaveUp = true
        showStatus(text)
        spinner.stopAnimating()
        retryButton.isHidden = false
    }

    @objc private func retry() {
        gaveUp = false
        recoveries.removeAll()
        discardWebView()
        ServerHost.shared.restart()
        render()
    }

    /// Back in front: a server that stopped answering while the app was
    /// suspended (iOS may take its socket) is restarted on the same port.
    /// Waits for any queued background flush first and allows brief wake retries
    /// so quick app switches never trigger unnecessary restarts.
    func appWillEnterForeground() {
        resumeCheck.cancel()
        guard !gaveUp, ServerHost.shared.port != nil else { return }
        let request = resumeCheck.begin(token: ServerHost.shared.shellToken)
        verifyServerOnResume(request)
    }

    func appDidEnterBackground() {
        resumeCheck.cancel()
    }

    private func canProbe(_ request: ResumeHealthCheck.Request) -> Bool {
        !gaveUp && UIApplication.shared.applicationState != .background
            && resumeCheck.accepts(request, token: ServerHost.shared.shellToken)
    }

    private func verifyServerOnResume(_ request: ResumeHealthCheck.Request) {
        let done: (Bool) -> Void = { [weak self] ok in
            guard let self = self, self.canProbe(request) else { return }
            switch self.resumeCheck.result(for: request, healthy: ok) {
            case .stop:
                return
            case let .retry(next, delay):
                DispatchQueue.main.asyncAfter(deadline: .now() + delay) { [weak self] in
                    guard let self = self, self.canProbe(next) else { return }
                    self.verifyServerOnResume(next)
                }
            case .restart:
                ServerHost.log("server failed \(request.attempt + 1) resume checks; restarting")
                self.loadedPort = 0
                ServerHost.shared.restart()
            }
        }
        if request.attempt == 0 {
            ServerHost.shared.checkHealthAfterFlush(ifCurrent: { [weak self] in
                self?.canProbe(request) == true
            }, done)
        } else {
            ServerHost.shared.checkHealth(done)
        }
    }

    // MARK: page messages

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.webView === webView, message.frameInfo.isMainFrame,
              message.frameInfo.securityOrigin.host == "127.0.0.1",
              message.frameInfo.securityOrigin.port == loadedPort,
              let body = message.body as? [String: Any],
              let type = body["type"] as? String else { return }
        switch type {
        case "ready":
            ServerHost.log("page ready")
            setReady(true)
            #if DEBUG
            runUITestHooks()
            #endif
        #if DEBUG
        case "composerVerified":
            if ProcessInfo.processInfo.arguments.contains("-RisuPostUITestComposer"),
               let x = body["x"] as? Double, let y = body["y"] as? Double {
                downloadMarker.accessibilityLabel = "\(x) \(y)"
                downloadMarker.accessibilityIdentifier = "risupost.scrolled"
            }
        #endif
        case "appLock":
            if let command = body["action"] as? String { appLock?.command(command) }
        case "replyPermission":
            Notifications.shared.askIfUndecided()
        case "replyProgress":
            Notifications.shared.updateProgress(body["text"] as? String ?? "",
                since: body["since"] as? Double ?? 0, count: body["count"] as? Int ?? 0)
        case "replyFinished":
            if let title = body["title"] as? String, let summary = body["body"] as? String {
                Notifications.shared.show(title: String(title.prefix(80)), body: String(summary.prefix(360)))
            }
        case "progress":
            if pageBusy { ServerHost.shared.renewGeneration() }
        case "busy":
            pageBusy = (body["busy"] as? Bool) ?? false
            let generating = body["generating"] as? Bool ?? pageBusy
            if !pageBusy { Notifications.shared.updateProgress("", since: 0, count: 0) }
            ServerHost.shared.pageBusyChanged(pageBusy, generating: generating)
        case "keepAwake":
            let on = (body["on"] as? Bool) ?? false
            UIApplication.shared.isIdleTimerDisabled = on
        default:
            break
        }
    }

    override func didReceiveMemoryWarning() {
        super.didReceiveMemoryWarning()
        // AppDelegate handles the native side once per system warning.
        ServerHost.log("iOS memory warning received; trimming UI caches")
        webView?.evaluateJavaScript("window.dispatchEvent(new CustomEvent('risupost-memory-trim',{detail:{level:15}}))", completionHandler: nil)
    }

    // MARK: navigation

    private func isServerURL(_ url: URL?) -> Bool {
        guard let url = url, url.scheme == "http" else { return false }
        return (url.host == "127.0.0.1" || url.host == "localhost") && url.port == loadedPort
    }

    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        if navigationAction.shouldPerformDownload {
            decisionHandler(.download)
            return
        }
        let url = navigationAction.request.url
        let scheme = url?.scheme?.lowercased() ?? ""
        let mainFrame = navigationAction.targetFrame?.isMainFrame ?? true
        // Plugin frames (srcdoc, blob:, about:) and embedded media stay in their frames.
        if !mainFrame || isServerURL(url) || ["about", "blob", "data"].contains(scheme) {
            decisionHandler(.allow)
            return
        }
        // Only the local server belongs in this view; anything else opens outside.
        decisionHandler(.cancel)
        if let url = url { openOutside(url) }
    }

    func webView(_ webView: WKWebView, decidePolicyFor navigationResponse: WKNavigationResponse, decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
        let disposition = (navigationResponse.response as? HTTPURLResponse)?.value(forHTTPHeaderField: "Content-Disposition") ?? ""
        if !navigationResponse.canShowMIMEType || disposition.lowercased().hasPrefix("attachment") {
            decisionHandler(.download)
        } else {
            decisionHandler(.allow)
        }
    }

    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) {
        download.delegate = downloads
    }

    func webView(_ webView: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) {
        download.delegate = downloads
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        ServerHost.log("page load failed: \(error.localizedDescription)")
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        ServerHost.log("page load failed: \(error.localizedDescription)")
    }

    /// The page's process crashed or iOS ended it (memory). The server is
    /// fine; only the page comes back. Too many in a row and it waits for the user.
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        guard webView === self.webView else { return }
        let now = Date()
        recoveries.append(now)
        recoveries.removeAll { now.timeIntervalSince($0) > Self.recoveryWindow }
        ServerHost.log("the page process ended (\(recoveries.count) in \(Int(Self.recoveryWindow)) s); reloading")
        discardWebView()
        if recoveries.count > Self.maxRecoveries {
            showFailure("화면을 다시 불러오지 못했습니다.\nThe screen could not be reloaded.")
            return
        }
        render()
    }

    private func openOutside(_ url: URL) {
        guard let scheme = url.scheme?.lowercased(), ["http", "https", "mailto"].contains(scheme) else {
            ServerHost.log("not opening a \(url.scheme ?? "?") link")
            return
        }
        UIApplication.shared.open(url)
    }

    // MARK: UI delegate (window.open, alert/confirm/prompt)

    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for navigationAction: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = navigationAction.request.url {
            if isServerURL(url) || url.scheme == "blob" {
                webView.load(navigationAction.request)
            } else {
                openOutside(url)
            }
        }
        return nil
    }

    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "확인", style: .default) { _ in completionHandler() })
        present(alert, orElse: completionHandler)
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "취소", style: .cancel) { _ in completionHandler(false) })
        alert.addAction(UIAlertAction(title: "확인", style: .default) { _ in completionHandler(true) })
        present(alert, orElse: { completionHandler(false) })
    }

    func webView(_ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String, defaultText: String?, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (String?) -> Void) {
        let alert = UIAlertController(title: nil, message: prompt, preferredStyle: .alert)
        alert.addTextField { $0.text = defaultText }
        alert.addAction(UIAlertAction(title: "취소", style: .cancel) { _ in completionHandler(nil) })
        alert.addAction(UIAlertAction(title: "확인", style: .default) { _ in completionHandler(alert.textFields?.first?.text ?? "") })
        present(alert, orElse: { completionHandler(nil) })
    }

    /// WebKit requires the handler to be called once; if nothing can be shown, answer at once.
    private func present(_ alert: UIAlertController, orElse fallback: @escaping () -> Void) {
        guard viewIfLoaded?.window != nil, appLock?.covered != true else {
            fallback()
            return
        }
        topmost().present(alert, animated: true)
    }

    // MARK: views

    private func setUpStatusPane() {
        statusLabel.textColor = .white
        statusLabel.font = .preferredFont(forTextStyle: .body)
        statusLabel.numberOfLines = 0
        statusLabel.textAlignment = .center
        spinner.color = .white
        retryButton.setTitle("다시 시도 / Retry", for: .normal)
        retryButton.titleLabel?.font = .preferredFont(forTextStyle: .headline)
        retryButton.addTarget(self, action: #selector(retry), for: .touchUpInside)
        retryButton.accessibilityIdentifier = "risupost.retry"
        retryButton.isHidden = true
        statusPane.axis = .vertical
        statusPane.alignment = .center
        statusPane.spacing = 20
        statusPane.addArrangedSubview(spinner)
        statusPane.addArrangedSubview(statusLabel)
        statusPane.addArrangedSubview(retryButton)
        statusPane.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(statusPane)
        NSLayoutConstraint.activate([
            statusPane.centerYAnchor.constraint(equalTo: view.centerYAnchor),
            statusPane.leadingAnchor.constraint(equalTo: view.layoutMarginsGuide.leadingAnchor),
            statusPane.trailingAnchor.constraint(equalTo: view.layoutMarginsGuide.trailingAnchor),
        ])
    }

    private func setUpReadyMarker() {
        readyMarker.text = ""
        readyMarker.alpha = 0.05
        readyMarker.isAccessibilityElement = true
        readyMarker.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(readyMarker)
        NSLayoutConstraint.activate([
            readyMarker.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            readyMarker.bottomAnchor.constraint(equalTo: view.bottomAnchor),
            readyMarker.widthAnchor.constraint(equalToConstant: 2),
            readyMarker.heightAnchor.constraint(equalToConstant: 2),
        ])
        setReady(false)
        downloadMarker.text = ""
        downloadMarker.alpha = 0.05
        downloadMarker.isAccessibilityElement = true
        downloadMarker.accessibilityIdentifier = "risupost.nodownload"
        downloadMarker.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(downloadMarker)
        NSLayoutConstraint.activate([
            downloadMarker.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            downloadMarker.bottomAnchor.constraint(equalTo: view.bottomAnchor),
            downloadMarker.widthAnchor.constraint(equalToConstant: 2),
            downloadMarker.heightAnchor.constraint(equalToConstant: 2),
        ])
    }

    private func setReady(_ ready: Bool) {
        ServerHost.shared.pageReadyChanged(ready)
        readyMarker.accessibilityIdentifier = ready ? "risupost.ready" : "risupost.loading"
        readyMarker.accessibilityLabel = ready ? "ready" : "loading"
    }

    /// For UI tests: the last finished download, before the share sheet opens.
    func noteDownloadFinished(_ name: String) {
        downloadMarker.accessibilityIdentifier = "risupost.downloaded"
        downloadMarker.accessibilityLabel = name
    }

    #if DEBUG
    private static var uiTestHooksRan = false

    /// Run on the actual imported character. Keep all test code out of the IPA.
    /// Long padding exercises overflow with even the shortest golden greeting.
    private func testPinnedComposer() {
        let js = #"""
        const wait = ms => new Promise(r => setTimeout(r, ms))
        const until = async (check, reason, tries = 100) => {
          for (let i = 0; i < tries; ++i) {
            const result = check()
            if (result) return result
            await wait(150)
          }
          throw Error(reason)
        }
        const input = () => document.querySelector('[data-composer][data-pinned=true] textarea.text-input-area')
        if (!input()) {
          await until(() => input() || document.querySelector('.nu-continue button, button[data-cha-id], .nu-tabbar button'), 'no home')
          if (!input()) {
            if (!document.querySelector('.nu-continue button, button[data-cha-id]')) {
              document.querySelector('.nu-tabbar button:nth-child(2)')?.click()
            }
            const open = await until(() => document.querySelector('.nu-continue button, button[data-cha-id]:not([data-archived=true])'), 'no character')
            open.click()
          }
        }
        const field = await until(input, 'no pinned composer')
        const box = document.querySelector('.default-chat-screen')
        if (!box || box.contains(field)) throw Error('composer inside chat history')
        const row = await until(() => box.querySelector('.risu-chat'), 'no greeting')
        await wait(700)
        const spacer = document.createElement('div')
        spacer.style.cssText = 'white-space:pre-line;line-height:28px;overflow-wrap:anywhere'
        const greeting = row.innerText.trim().split('\n').find(s => s.trim())?.slice(0, 42) || 'RisuPost'
        spacer.textContent = Array.from({length:100}, (_, i) => (i+1) + ' · ' + greeting).join('\n')
        spacer.setAttribute('aria-hidden', 'true')
        row.appendChild(spacer)
        await wait(500)
        const verify = () => {
          const t = field.getBoundingClientRect()
          const c = field.closest('[data-composer]').getBoundingClientRect()
          const f = field.closest('.rp-thread').getBoundingClientRect()
          const vv = window.visualViewport
          const bottom = vv ? vv.height + vv.offsetTop : innerHeight
          const left = vv?.offsetLeft || 0
          const right = left + (vv?.width || innerWidth)
          const send = field.closest('[data-composer]').querySelector('.button-icon-send')?.getBoundingClientRect()
          // Compact chat moves the assistant into the actions menu.
          const header = [...document.querySelectorAll('.nu-chat-topbar')].find(el => el.getClientRects().length)
          const headButton = header?.matches('.nu-compact-chat, .nu-work-bar')
            ? '[data-nu-chat-actions]' : '[data-post-assistant]'
          const head = header?.querySelector(headButton)?.getBoundingClientRect()
          const contains = r => r && r.left >= left-2 && r.right <= right+2 && r.width >= 20 &&
            r.top >= (vv?.offsetTop || 0)-2 && r.bottom <= bottom+2 && r.height >= 20
          const font = getComputedStyle(field).fontSize
          if (!contains(send) || !contains(head) || (vv && Math.abs(vv.scale - 1) > 0.01) || parseFloat(font) < 16) {
            throw Error('control clipped: ' + JSON.stringify({send, headButton, head, left, right, bottom, font, scale:vv?.scale}))
          }
          if (!field.isConnected || t.width < 24 || t.height < 16 || t.top < (vv?.offsetTop || 0) ||
              t.bottom > bottom + 2 || Math.abs(f.bottom - c.bottom) > 2 || box.getBoundingClientRect().bottom > c.top + 2) {
            throw Error('composer clipped: ' + JSON.stringify({t,c,f,bottom,innerHeight}))
          }
          return t
        }
        const checkScroll = async () => {
          box.scrollTop = 0
          await wait(300)
          const initial = verify()
          const start = box.scrollTop
          box.scrollTop = -Math.min(580, box.scrollHeight - box.clientHeight)
          await wait(450)
          const end = verify()
          if (Math.abs(box.scrollTop - start) < 100 || Math.abs(initial.bottom - end.bottom) > 2) {
            throw Error('scroll check: ' + JSON.stringify({start, end:box.scrollTop, before:initial.bottom, after:end.bottom, height:box.scrollHeight}))
          }
          return end
        }
        const pos = await checkScroll()
        const fullHeight = window.visualViewport.height
        field.setAttribute('aria-label','Pinned composer test')
        window.webkit.messageHandlers.risupostIOS.postMessage({
          type:'composerVerified', result:'scroll', x:(pos.left+pos.width/2)/innerWidth, y:(pos.top+pos.height/2)/innerHeight
        })
        await until(() => document.activeElement === field, 'input did not focus', 300)
        // WKWebView reports the keyboard's final visual height before the
        // layout guide and the web page have resized. On a cold simulator
        // that window can be longer than the keyboard animation. Wait for
        // both edges to agree, then repeat the original checks while scrolling.
        let stable = 0, previous = '', last = null
        for (let i = 0; i < 100; ++i) {
          await wait(140)
          const vv = window.visualViewport
          const bottom = vv.height + vv.offsetTop
          const layout = field.closest('.rp-thread').getBoundingClientRect().bottom
          const state = [vv.height, vv.width, vv.offsetTop, innerHeight, layout].map(Math.round).join('/')
          const aligned = document.activeElement === field && fullHeight - vv.height > 96 &&
            Math.abs(layout - bottom) <= 2
          stable = aligned ? (state === previous ? stable + 1 : 1) : 0
          previous = state
          last = { layout, fullHeight, height: vv.height, bottom, scale: vv.scale, innerHeight }
          if (stable >= 4) break
        }
        if (stable < 4) throw Error('keyboard did not settle: ' + JSON.stringify(last))
        const focused = await checkScroll()
        if (document.activeElement !== field || fullHeight - window.visualViewport.height <= 96) {
          throw Error('keyboard or focus lost while scrolling')
        }
        return 'focused ' + Math.round(focused.bottom) + '/' + Math.round(window.visualViewport.height) +
          ', scale ' + window.visualViewport.scale + ', ' + getComputedStyle(field).fontSize + ', Send and header control visible'
        """#
        webView.callAsyncJavaScript(js, arguments: [:], in: nil, in: .page) { [weak self] result in
            guard let self = self else { return }
            switch result {
            case .success(let value):
                self.downloadMarker.accessibilityIdentifier = "risupost.focused"
                self.downloadMarker.accessibilityLabel = value as? String ?? "focused"
                ServerHost.log("UI test pinned composer: \(String(describing: value))")
            case .failure(let error):
                let detail = (error as NSError).userInfo["WKJavaScriptExceptionMessage"] as? String ?? error.localizedDescription
                self.downloadMarker.accessibilityIdentifier = "risupost.composerError"
                self.downloadMarker.accessibilityLabel = detail
                ServerHost.log("UI test pinned composer failed: \(detail)")
            }
        }
    }


    /// Debug builds only, driven by launch arguments from RisuPostUITests:
    ///  - `-RisuPostUITestOpenDir <folder>`: every file there is handed over as
    ///    if it had been opened with the app (same path as "Open in RisuPost").
    ///  - `-RisuPostUITestDownload`: the page downloads a small blob through an
    ///    `a[download]` link, the way the app's exports do (globalApi downloadFile).
    private func runUITestHooks() {
        guard !Self.uiTestHooksRan else { return }
        Self.uiTestHooksRan = true
        let args = ProcessInfo.processInfo.arguments
        if let i = args.firstIndex(of: "-RisuPostUITestOpenDir"), i + 1 < args.count {
            let dir = URL(fileURLWithPath: args[i + 1], isDirectory: true)
            let files = ((try? FileManager.default.contentsOfDirectory(at: dir, includingPropertiesForKeys: nil)) ?? [])
                .sorted { $0.lastPathComponent < $1.lastPathComponent }
            ServerHost.log("UI test: opening \(files.count) file(s) from \(dir.path)")
            IncomingFiles.shared.receive(files)
        }
        if args.contains("-RisuPostUITestComposer") { testPinnedComposer() }
        if args.contains("-RisuPostUITestDownload") {
            let js = """
            (function(){
              var blob = new Blob(['RisuPost download test'], { type: 'application/octet-stream' });
              var a = document.createElement('a');
              a.href = URL.createObjectURL(blob);
              a.download = 'risupost-uitest.charx';
              a.style.display = 'none';
              document.body.appendChild(a);
              a.click();
              a.remove();
            })();
            """
            webView.evaluateJavaScript(js) { _, error in
                if let error = error { ServerHost.log("UI test download script failed: \(error.localizedDescription)") }
            }
        }
    }
    #endif
}
