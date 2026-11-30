import UIKit
import WebKit

/// What the page downloads (character/chat exports as blob: links, backups
/// from server URLs). WKWebView hands every download to WKDownload; the file
/// is written to tmp/downloads and then offered in the share sheet, which
/// has "Save to Files" as well as other apps. The copy is removed afterwards.
final class Downloads: NSObject, WKDownloadDelegate {
    private weak var presenter: UIViewController?
    private var destinations: [ObjectIdentifier: URL] = [:]
    private let dir: URL

    init(presenter: UIViewController) {
        self.presenter = presenter
        dir = FileManager.default.temporaryDirectory.appendingPathComponent("downloads", isDirectory: true)
        super.init()
        try? FileManager.default.removeItem(at: dir)
    }

    func download(_ download: WKDownload, decideDestinationUsing response: URLResponse, suggestedFilename: String, completionHandler: @escaping (URL?) -> Void) {
        let name = Self.safeName(suggestedFilename)
        let folder = dir.appendingPathComponent(UUID().uuidString, isDirectory: true)
        do {
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        } catch {
            ServerHost.log("download: cannot create a folder: \(error.localizedDescription)")
            completionHandler(nil)
            return
        }
        let target = folder.appendingPathComponent(name)
        destinations[ObjectIdentifier(download)] = target
        ServerHost.log("download started: \(name)")
        completionHandler(target)
    }

    func downloadDidFinish(_ download: WKDownload) {
        guard let file = destinations.removeValue(forKey: ObjectIdentifier(download)) else { return }
        ServerHost.log("download finished: \(file.lastPathComponent)")
        (presenter as? WebViewController)?.noteDownloadFinished(file.lastPathComponent)
        share(file)
    }

    func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
        if let file = destinations.removeValue(forKey: ObjectIdentifier(download)) {
            try? FileManager.default.removeItem(at: file.deletingLastPathComponent())
        }
        ServerHost.log("download failed: \(error.localizedDescription)")
        presenter?.showMessage("내려받기 실패", error.localizedDescription)
    }

    private func share(_ file: URL) {
        guard let presenter = presenter else { return }
        let sheet = UIActivityViewController(activityItems: [file], applicationActivities: nil)
        sheet.completionWithItemsHandler = { _, _, _, _ in
            try? FileManager.default.removeItem(at: file.deletingLastPathComponent())
        }
        if let popover = sheet.popoverPresentationController {
            popover.sourceView = presenter.view
            popover.sourceRect = CGRect(x: presenter.view.bounds.midX, y: presenter.view.bounds.midY, width: 1, height: 1)
            popover.permittedArrowDirections = []
        }
        presenter.topmost().present(sheet, animated: true)
    }

    static func safeName(_ suggested: String) -> String {
        let cleaned = suggested
            .replacingOccurrences(of: "/", with: "_")
            .replacingOccurrences(of: ":", with: "_")
            .trimmingCharacters(in: .whitespacesAndNewlines)
        if cleaned.isEmpty || cleaned == "." || cleaned == ".." { return "download" }
        return String(cleaned.prefix(200))
    }
}

extension UIViewController {
    /// The controller currently on top (a sheet or alert over this one).
    func topmost() -> UIViewController {
        var top: UIViewController = self
        while let next = top.presentedViewController, !next.isBeingDismissed { top = next }
        return top
    }

    func showMessage(_ title: String, _ message: String) {
        let alert = UIAlertController(title: title, message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "확인", style: .default))
        topmost().present(alert, animated: true)
    }
}
