import XCTest

final class ScrollHitchTests: XCTestCase {
    private func isOnScreen(_ element: XCUIElement, in bounds: CGRect) -> Bool {
        guard element.exists else { return false }
        let frame = element.frame
        return !frame.isEmpty && bounds.contains(CGPoint(x: frame.midX, y: frame.midY))
    }

    func testTasksScrollHitchRate() {
        continueAfterFailure = false
        XCUIDevice.shared.orientation = .portrait

        let app = XCUIApplication(bundleIdentifier: "dev.vespin.ios")
        app.launchArguments = ["-fixture", "inbox"]
        app.launch()

        let tiles = app.buttons.matching(NSPredicate(format: "identifier BEGINSWITH %@", "home-tile-"))
        XCTAssertTrue(tiles.firstMatch.waitForExistence(timeout: 30), "Inbox fixture did not load")
        let bounds = app.frame
        let tileY = (tiles.firstMatch.frame.midY - bounds.minY) / bounds.height
        let tasks = tiles["home-tile-tasks"].firstMatch
        for _ in 0..<3 where !isOnScreen(tasks, in: bounds) {
            let right = app.coordinate(withNormalizedOffset: CGVector(dx: 0.7, dy: tileY))
            let left = app.coordinate(withNormalizedOffset: CGVector(dx: 0.1, dy: tileY))
            right.press(forDuration: 0.05, thenDragTo: left)
        }
        XCTAssertTrue(isOnScreen(tasks, in: bounds), "Tasks home tile did not become visible")
        tasks.tap()
        let firstTask = app.descendants(matching: .any).matching(
            NSPredicate(format: "label == %@", "Weekly digest email")
        ).firstMatch
        XCTAssertTrue(firstTask.waitForExistence(timeout: 10), "Tasks list did not load")
        XCTAssertTrue(isOnScreen(firstTask, in: bounds), "Tasks list did not start at the top")

        let top = app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.25))
        let bottom = app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.75))
        let options = XCTMeasureOptions()
        options.iterationCount = 1

        measure(metrics: [XCTOSSignpostMetric.scrollingAndDecelerationMetric], options: options) {
            for _ in 0..<4 {
                bottom.press(forDuration: 0.05, thenDragTo: top, withVelocity: .fast, thenHoldForDuration: 0)
            }
            XCTAssertFalse(isOnScreen(firstTask, in: bounds), "The up swipes did not move through the list")
            for _ in 0..<4 {
                top.press(forDuration: 0.05, thenDragTo: bottom, withVelocity: .fast, thenHoldForDuration: 0)
            }
            XCTAssertTrue(isOnScreen(firstTask, in: bounds), "The down swipes did not return to the top")
        }
    }
}
