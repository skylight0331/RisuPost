import Foundation
import Security
import UIKit

/// The Rust server inside this process (librisupost_ios.a, risupost_ios.h).
/// Same role as Android's ServerService + NativeServer: start it, keep one
/// port for good (the page's IndexedDB/localStorage belong to the origin
/// http://127.0.0.1:<port>), flush when the app leaves, restart it when it
/// stopped answering while the app was suspended.
///
/// `state` and `onChange` are main-thread only; the native calls run on `queue`.
final class ServerHost {
    static let shared = ServerHost()

    enum State: Equatable {
        case stopped
        case starting
        case ready(port: Int)
        case failed(String)
    }

    /// Same range as the Android shell (clear of 6001, which a PocketRisu would use).
    static let firstPort: UInt16 = 6117
    static let portAttempts: UInt16 = 20
    private static let portKey = "serverPort"
    private static let flushTimeoutMs: UInt64 = 5_000
    private static let stopTimeoutMs: UInt64 = 8_000

    private(set) var state: State = .stopped
    /// Per-start secret the page signs in with (window.__RISUPOST_SHELL__).
    private(set) var shellToken = ""
    /// Listeners (main thread) for every state change.
    private var listeners: [(State) -> Void] = []

    let dataDir: URL
    let payloadZip: URL?
    private let queue = DispatchQueue(label: "dev.risupost.ios.server", qos: .userInitiated)
    private var generationTask: UIBackgroundTaskIdentifier = .invalid
    private var prepared = false

    private init() {
        let support = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        dataDir = support.appendingPathComponent("RisuPost", isDirectory: true).appendingPathComponent("data", isDirectory: true)
        payloadZip = Bundle.main.url(forResource: "payload", withExtension: "zip")
    }

    var port: Int? {
        if case let .ready(port) = state { return port }
        return nil
    }

    func addListener(_ listener: @escaping (State) -> Void) {
        listeners.append(listener)
    }

    private func publish(_ next: State) {
        state = next
        listeners.forEach { $0(next) }
    }

    /// Once, at launch: folders, logging, callbacks.
    func prepare() {
        guard !prepared else { return }
        prepared = true
        #if DEBUG
        // UI tests start from an empty install (RisuPostUITests).
        if ProcessInfo.processInfo.arguments.contains("-RisuPostUITestReset") {
            try? FileManager.default.removeItem(at: dataDir)
            UserDefaults.standard.removeObject(forKey: Self.portKey)
        }
        #endif
        try? FileManager.default.createDirectory(at: dataDir, withIntermediateDirectories: true)
        risupost_ios_init(dataDir.path)
        risupost_ios_set_callbacks(nativeNotify, nativeOpenURL)
        Self.log("launch: app \(Self.appVersion), iOS \(UIDevice.current.systemVersion), payload \(payloadZip == nil ? "missing" : "present")")
    }

    static var appVersion: String {
        let info = Bundle.main.infoDictionary
        if let full = info?["RisuPostVersion"] as? String, !full.isEmpty, !full.hasPrefix("$(") { return full }
        return info?["CFBundleShortVersionString"] as? String ?? "0.0.0"
    }

    static func log(_ line: String) {
        risupost_ios_log(line)
    }

    /// Starts the server unless it is starting or running.
    func start() {
        switch state {
        case .starting, .ready: return
        case .stopped, .failed: break
        }
        guard let zip = payloadZip else {
            publish(.failed("앱 파일(payload.zip)이 없습니다. 앱을 다시 설치하세요."))
            return
        }
        publish(.starting)
        let token = Self.randomToken()
        let saved = UserDefaults.standard.integer(forKey: Self.portKey)
        let device = UIDevice.current.name
        let version = Self.appVersion
        let data = dataDir.path
        queue.async {
            // A server left from before (a restart) is stopped first, so the
            // new token is the one the running server checks.
            if risupost_ios_port() > 0 { _ = risupost_ios_stop(Self.stopTimeoutMs) }
            var port: Int32 = -1
            if saved > 0 && saved < 65_536 {
                port = Self.startNative(data: data, zip: zip.path, preferred: UInt16(saved), attempts: 1, token: token, device: device, version: version)
                if port <= 0 { Self.log("the saved port \(saved) is not available; picking another (the page's local storage starts over)") }
            }
            if port <= 0 {
                port = Self.startNative(data: data, zip: zip.path, preferred: Self.firstPort, attempts: Self.portAttempts, token: token, device: device, version: version)
            }
            let error = port > 0 ? "" : Self.lastError()
            DispatchQueue.main.async {
                if port > 0 {
                    UserDefaults.standard.set(Int(port), forKey: Self.portKey)
                    self.shellToken = token
                    self.publish(.ready(port: Int(port)))
                    IncomingFiles.shared.serverReady()
                } else {
                    self.publish(.failed(error.isEmpty ? "unknown error" : error))
                }
            }
        }
    }

    private static func startNative(data: String, zip: String, preferred: UInt16, attempts: UInt16, token: String, device: String, version: String) -> Int32 {
        risupost_ios_start(data, zip, preferred, attempts, token, device, version)
    }

    private static func lastError() -> String {
        var buffer = [CChar](repeating: 0, count: 2048)
        _ = risupost_ios_last_error(&buffer, buffer.count)
        return String(cString: buffer)
    }

    /// Stops and starts again (the retry button, a server that stopped answering).
    func restart() {
        if case .starting = state { return }
        publish(.stopped)
        start()
    }

    /// Blocking stop (app termination).
    func stopNow(timeoutMs: UInt64) {
        queue.sync { _ = risupost_ios_stop(timeoutMs) }
    }

    func releaseMemory() {
        queue.async { risupost_ios_release_memory() }
    }

    /// GET / on the server; `done(true)` when it answers (any HTTP status below 500).
    func checkHealth(_ done: @escaping (Bool) -> Void) {
        guard let port = port, let url = URL(string: "http://127.0.0.1:\(port)/") else {
            done(false)
            return
        }
        var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 5)
        request.setValue("identity", forHTTPHeaderField: "Accept-Encoding")
        let session = URLSession(configuration: .ephemeral)
        session.dataTask(with: request) { _, response, error in
            let code = (response as? HTTPURLResponse)?.statusCode ?? 0
            if error != nil || code == 0 || code >= 500 {
                Self.log("health check GET / failed: \(error?.localizedDescription ?? "HTTP \(code)")")
            }
            DispatchQueue.main.async { done(error == nil && code > 0 && code < 500) }
            session.finishTasksAndInvalidate()
        }.resume()
    }

    // MARK: background / foreground

    /// iOS suspends the whole app shortly after this, the server with it.
    /// Pending saves go to disk now; a reply being generated gets the short
    /// extra time iOS allows (beginBackgroundTask), never more.
    func enteredBackground(pageBusy: Bool) {
        risupost_ios_set_visible(false)
        let app = UIApplication.shared
        var flushTask: UIBackgroundTaskIdentifier = .invalid
        flushTask = app.beginBackgroundTask(withName: "RisuPost save") {
            app.endBackgroundTask(flushTask)
            flushTask = .invalid
        }
        queue.async {
            _ = risupost_ios_flush(Self.flushTimeoutMs)
            DispatchQueue.main.async {
                if flushTask != .invalid {
                    app.endBackgroundTask(flushTask)
                    flushTask = .invalid
                }
            }
        }
        if pageBusy { holdForGeneration() }
    }

    func enteredForeground() {
        risupost_ios_set_visible(true)
        endGenerationHold()
    }

    /// The page reports it is generating (shell.ts → "busy").
    func pageBusyChanged(_ busy: Bool) {
        guard UIApplication.shared.applicationState == .background else { return }
        if busy { holdForGeneration() } else { endGenerationHold() }
    }

    private func holdForGeneration() {
        guard generationTask == .invalid else { return }
        generationTask = UIApplication.shared.beginBackgroundTask(withName: "RisuPost reply") { [weak self] in
            // Time is up: save what arrived; the reply continues when the app is back (jobRecovery).
            Self.log("background time for the reply ran out")
            _ = risupost_ios_flush(2_000)
            self?.endGenerationHold()
        }
        Self.log("reply in progress: asked iOS for background time (remaining \(Int(UIApplication.shared.backgroundTimeRemaining)) s)")
    }

    private func endGenerationHold() {
        guard generationTask != .invalid else { return }
        UIApplication.shared.endBackgroundTask(generationTask)
        generationTask = .invalid
    }

    private static func randomToken() -> String {
        var bytes = [UInt8](repeating: 0, count: 32)
        if SecRandomCopyBytes(kSecRandomDefault, bytes.count, &bytes) != errSecSuccess {
            return (UUID().uuidString + UUID().uuidString).replacingOccurrences(of: "-", with: "").lowercased()
        }
        return bytes.map { String(format: "%02x", $0) }.joined()
    }
}

// C callbacks from server threads (risupost_ios_set_callbacks); no captures allowed.

private func nativeNotify(_ title: UnsafePointer<CChar>?, _ body: UnsafePointer<CChar>?) {
    let t = title.map { String(cString: $0) } ?? "RisuPost"
    let b = body.map { String(cString: $0) } ?? ""
    DispatchQueue.main.async { Notifications.shared.show(title: t, body: b) }
}

private func nativeOpenURL(_ url: UnsafePointer<CChar>?) {
    guard let text = url.map({ String(cString: $0) }),
          text.hasPrefix("https://github.com/"),
          let target = URL(string: text) else { return }
    DispatchQueue.main.async { UIApplication.shared.open(target) }
}
