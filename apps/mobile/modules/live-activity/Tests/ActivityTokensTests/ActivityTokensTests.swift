import XCTest

@testable import ActivityTokens

final class ActivityTokensTests: XCTestCase {
  func testATokenStaysUnsentAcrossLaunchesUntilTheServiceTakesIt() throws {
    let suite = "ActivityTokensTests"
    let defaults = try XCTUnwrap(UserDefaults(suiteName: suite))
    defaults.removePersistentDomain(forName: suite)
    defer { defaults.removePersistentDomain(forName: suite) }

    func launched() -> ActivityTokens {
      var tokens = ActivityTokens(defaults: defaults)
      tokens.restore(standing: ["activity"])
      return tokens
    }

    var tokens = launched()
    tokens.hold("first", for: "activity")
    tokens.answered("first", status: nil)
    tokens.answered("first", status: 401)
    XCTAssertEqual(tokens.unsent, ["first"])

    tokens = launched()
    tokens.hold("first", for: "activity")
    XCTAssertEqual(tokens.unsent, ["first"])

    tokens.answered("first", status: 200)
    XCTAssertEqual(tokens.unsent, [])
    XCTAssertEqual(launched().unsent, [])

    tokens.hold("second", for: "activity")
    XCTAssertEqual(tokens.unsent, ["second"])
  }
}
