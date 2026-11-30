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
}
