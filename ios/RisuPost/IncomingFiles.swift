import Foundation

/// Files opened with the app (Files "Open in", Share sheet, AirDrop). Each is
/// copied into tmp/incoming under a fresh name and handed to the server
/// (risupost_ios_open_file) with its real name, which decides the type; the
/// page then asks the user and imports it (/api/app/page-events, the same
/// path the Windows shell uses). Until the server runs they wait here.
final class IncomingFiles {
    static let shared = IncomingFiles()
    static let extensions: Set<String> = ["charx", "png", "risum", "risup"]

    private let dir: URL
    private var pending: [(copy: URL, name: String)] = []

    private init() {
        dir = FileManager.default.temporaryDirectory.appendingPathComponent("incoming", isDirectory: true)
        // Copies left from an earlier run.
        try? FileManager.default.removeItem(at: dir)
    }

    /// Main thread.
    func receive(_ urls: [URL]) {
        for url in urls where url.isFileURL {
            let name = url.lastPathComponent
            guard Self.extensions.contains(url.pathExtension.lowercased()) else {
                ServerHost.log("opened file \(name) is not a type RisuPost imports")
                continue
            }
            let scoped = url.startAccessingSecurityScopedResource()
            defer { if scoped { url.stopAccessingSecurityScopedResource() } }
            do {
                try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
                let copy = dir.appendingPathComponent(UUID().uuidString)
                try FileManager.default.copyItem(at: url, to: copy)
                // The system's copy in Documents/Inbox is ours to remove.
                if url.path.contains("/Documents/Inbox/") { try? FileManager.default.removeItem(at: url) }
                pending.append((copy, name))
            } catch {
                ServerHost.log("could not read the opened file \(name): \(error.localizedDescription)")
            }
        }
        serverReady()
    }

    /// Hands waiting files to the server once it runs.
    func serverReady() {
        guard ServerHost.shared.port != nil, !pending.isEmpty else { return }
        let files = pending
        pending.removeAll()
        for file in files where !risupost_ios_open_file(file.copy.path, file.name) {
            try? FileManager.default.removeItem(at: file.copy)
        }
    }
}
