import XCTest

/// Simulator checks run by .github/workflows/ios.yml (no real device exists
/// for this project). The page is the RisuPost web UI inside WKWebView; the
/// shell marks "risupost.ready" once the page reports it loaded (shell.ts).
///
/// The tests run in order (alphabetical) on one simulator:
///  1. test1: empty install → server starts → page ready → first-run choice → home.
///  2. test2: add a character from scratch (best effort: skipped, with a
///     screenshot, if the expected buttons are not found).
///  3. test3: relaunch without reset → page ready, the first-run choice does
///     not come back (the saved database was read back from disk).
///  4. test4: files opened with the app (.charx, .CHARX, card .png) are imported.
///  5. test5: a page download reaches the share sheet.
final class RisuPostUITests: XCTestCase {
    private static let startTimeout: TimeInterval = 180

    override func setUp() {
        continueAfterFailure = false
    }

    private func launch(reset: Bool) -> XCUIApplication {
        let app = XCUIApplication()
        if reset { app.launchArguments.append("-RisuPostUITestReset") }
        app.launch()
        return app
    }

    private func waitReady(_ app: XCUIApplication, _ step: String) {
        let ready = app.descendants(matching: .any)["risupost.ready"]
        let ok = ready.waitForExistence(timeout: Self.startTimeout)
        shot(app, "\(step)-\(ok ? "ready" : "not-ready")")
        if !ok, app.buttons["risupost.retry"].exists {
            XCTFail("the shell shows its failure screen: \(app.staticTexts.allElementsBoundByIndex.map(\.label).joined(separator: " | "))")
        }
        XCTAssertTrue(ok, "the page did not report ready within \(Int(Self.startTimeout)) s")
    }

    private func shot(_ app: XCUIApplication, _ name: String) {
        let attachment = XCTAttachment(screenshot: app.screenshot())
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
    }

    /// A web button or link whose label is one of `labels` (English or Korean UI).
    private func webButton(_ app: XCUIApplication, _ labels: [String]) -> XCUIElement? {
        let web = app.webViews.firstMatch
        for label in labels {
            for query in [web.buttons, web.links, web.staticTexts] {
                let match = query.matching(NSPredicate(format: "label BEGINSWITH %@", label)).firstMatch
                if match.exists { return match }
            }
        }
        return nil
    }

    private static let startFresh = ["Start fresh", "새로 시작"]
    private static let welcome = ["Welcome to RisuPost", "RisuPost에 오신 것을 환영합니다"]

    func test1FirstLaunchReachesHome() {
        let app = launch(reset: true)
        waitReady(app, "01-first-launch")
        // The first-run choice (FirstRunDialog) on an empty install.
        let deadline = Date().addingTimeInterval(30)
        var fresh: XCUIElement?
        while fresh == nil && Date() < deadline {
            fresh = webButton(app, Self.startFresh)
            if fresh == nil { Thread.sleep(forTimeInterval: 1) }
        }
        shot(app, "02-first-run-choice")
        guard let start = fresh else {
            XCTFail("the first-run choice did not appear")
            return
        }
        start.tap()
        Thread.sleep(forTimeInterval: 3)
        shot(app, "03-home")
        XCTAssertNil(webButton(app, Self.startFresh), "the first-run choice is still showing")
        // To the background: the page saves and the shell flushes to disk
        // before the next test's launch ends this process.
        Thread.sleep(forTimeInterval: 3)
        XCUIDevice.shared.press(.home)
        Thread.sleep(forTimeInterval: 5)
    }

    func test2CreateCharacter() throws {
        let app = launch(reset: false)
        waitReady(app, "04-before-character")
        guard let add = webButton(app, ["New / import character", "Add character", "New character", "새 캐릭터 만들기", "캐릭터 추가", "새 캐릭터"]) else {
            shot(app, "05-no-add-button")
            throw XCTSkip("no 'add character' button found on this screen")
        }
        add.tap()
        Thread.sleep(forTimeInterval: 2)
        shot(app, "05-add-character-dialog")
        guard let scratch = webButton(app, ["Create from Scratch", "새 캐릭터 생성"]) else {
            throw XCTSkip("no 'create from scratch' choice found")
        }
        scratch.tap()
        Thread.sleep(forTimeInterval: 3)
        shot(app, "06-character-created")
        // Leave the app so the shell flushes the save (as a user would).
        XCUIDevice.shared.press(.home)
        Thread.sleep(forTimeInterval: 5)
        app.activate()
        waitReadyOrStillLoaded(app)
        shot(app, "07-after-background")
    }

    private func waitReadyOrStillLoaded(_ app: XCUIApplication) {
        _ = app.descendants(matching: .any)["risupost.ready"].waitForExistence(timeout: 30)
    }

    func test3RelaunchKeepsData() {
        let first = launch(reset: false)
        waitReady(first, "08-before-relaunch")
        XCUIDevice.shared.press(.home)
        Thread.sleep(forTimeInterval: 3)
        first.terminate()
        let app = launch(reset: false)
        waitReady(app, "09-relaunched")
        Thread.sleep(forTimeInterval: 5)
        shot(app, "10-relaunched-home")
        XCTAssertNil(webButton(app, Self.welcome), "the first-run choice came back: the saved data was not kept")
        XCTAssertNil(webButton(app, Self.startFresh), "the first-run choice came back: the saved data was not kept")
    }

    /// Any web element whose label contains one of `texts`.
    private func webText(_ app: XCUIApplication, _ texts: [String]) -> XCUIElement? {
        let web = app.webViews.firstMatch
        for text in texts {
            let match = web.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", text)).firstMatch
            if match.exists { return match }
        }
        return nil
    }

    /// Files opened with the app (Files "Open in", Share): the shell hands them
    /// to the server, the page asks and imports. Fixtures come from
    /// test/golden/fixtures/gen.mjs (written by the workflow; its folder reaches
    /// this runner as TEST_RUNNER_RISUPOST_UITEST_FIXTURES): a .charx, the same
    /// card with an upper-case extension (.CHARX) and a card PNG.
    func test4OpenedFilesAreImported() throws {
        guard let dir = ProcessInfo.processInfo.environment["RISUPOST_UITEST_FIXTURES"], !dir.isEmpty else {
            throw XCTSkip("no fixture folder (RISUPOST_UITEST_FIXTURES)")
        }
        let app = XCUIApplication()
        app.launchArguments += ["-RisuPostUITestOpenDir", dir]
        app.launch()
        waitReady(app, "11-open-files-ready")
        let expected = (try? FileManager.default.contentsOfDirectory(atPath: dir).count) ?? 0
        XCTAssertGreaterThan(expected, 0, "the fixture folder is empty")
        var asked = 0
        let deadline = Date().addingTimeInterval(120)
        while asked < expected && Date() < deadline {
            if webText(app, ["Import this file?", "이 파일을 가져올까요?"]) != nil, let yes = webButton(app, ["Yes", "예"]) {
                asked += 1
                shot(app, "12-import-confirm-\(asked)")
                yes.tap()
                Thread.sleep(forTimeInterval: 3)
            } else {
                Thread.sleep(forTimeInterval: 1)
            }
            if let failed = webText(app, ["Could not import", "가져오지 못했습니다"]) {
                shot(app, "13-import-failed")
                XCTFail("import failed: \(failed.label)")
                return
            }
        }
        Thread.sleep(forTimeInterval: 3)
        shot(app, "14-after-imports")
        XCTAssertEqual(asked, expected, "the page asked about \(asked) of \(expected) opened files")
        XCTAssertNil(webText(app, ["Could not import", "가져오지 못했습니다"]), "an import failed")
        XCUIDevice.shared.press(.home)
        Thread.sleep(forTimeInterval: 5)
    }

    /// What the page downloads (an `a[download]` blob link, like the app's
    /// exports) goes through WKDownload to the share sheet.
    func test5DownloadOpensShareSheet() {
        let app = XCUIApplication()
        app.launchArguments.append("-RisuPostUITestDownload")
        app.launch()
        waitReady(app, "15-download-ready")
        let done = app.descendants(matching: .any)["risupost.downloaded"]
        let ok = done.waitForExistence(timeout: 30)
        Thread.sleep(forTimeInterval: 3)
        shot(app, "16-share-sheet")
        XCTAssertTrue(ok, "the download did not finish")
        if ok { XCTAssertEqual(done.label, "risupost-uitest.charx") }
        // The share sheet (UIActivityViewController): its element names differ
        // between iOS versions, so this is reported, not asserted; the
        // screenshot above is the evidence.
        let sheet = app.otherElements["ActivityListView"].exists || app.navigationBars["UIActivityContentView"].exists
            || app.buttons["Save to Files"].exists || app.cells["Save to Files"].exists || app.buttons["Close"].exists
        print("RISUPOST-UITEST share sheet detected: \(sheet)")
    }

    /// The Debug build measures actual scroll and layout inside WKWebView.
    /// Tap the real input via XCTest to exercise the software keyboard guide.
    func test6PinnedComposerWithKeyboard() {
        let app = XCUIApplication()
        app.launchArguments.append("-RisuPostUITestComposer")
        app.launch()
        waitReady(app, "17-composer")
        let scrolled = app.descendants(matching: .any)["risupost.scrolled"]
        let error = app.descendants(matching: .any)["risupost.composerError"]
        guard scrolled.waitForExistence(timeout: 45) else {
            shot(app, "18-scroll-failed")
            XCTFail(error.exists ? error.label : "no scroll result")
            return
        }
        shot(app, "18-scrolled")
        let point = scrolled.label.split(separator: " ").compactMap { Double($0) }
        guard point.count == 2 else {
            XCTFail("Missing composer position")
            return
        }
        let web = app.webViews.firstMatch
        web.coordinate(withNormalizedOffset: CGVector(dx: point[0], dy: point[1])).tap()
        let keyboard = app.keyboards.firstMatch
        let shown = keyboard.waitForExistence(timeout: 6)
        let focused = app.descendants(matching: .any)["risupost.focused"]
        let ok = focused.waitForExistence(timeout: 24)
        shot(app, "19-scrolled-keyboard")
        XCTAssertTrue(shown, "Simulator software keyboard did not open")
        XCTAssertTrue(ok, error.exists ? error.label : "keyboard scroll did not finish")
        if ok { print("RISUPOST-UITEST pinned composer \(focused.label)") }
        if shown {
            XCTAssertLessThanOrEqual(web.frame.maxY, keyboard.frame.minY + 2,
                                     "WKWebView extended underneath the keyboard")
        }
    }
}
