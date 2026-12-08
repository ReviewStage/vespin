import ExpoModulesCore
import Foundation

private let untilFirstUnlock: [FileAttributeKey: Any] = [
  .protectionKey: FileProtectionType.completeUntilFirstUserAuthentication,
]

public final class FileProtectionModule: Module {
  public func definition() -> ModuleDefinition {
    Name("FileProtection")

    Function("protectUntilFirstUnlock") { (paths: [String]) -> Int in
      let files = FileManager.default
      var protected = 0

      for path in paths where files.fileExists(atPath: path) {
        guard (try? files.setAttributes(untilFirstUnlock, ofItemAtPath: path)) != nil else { continue }
        protected += 1
      }

      return protected
    }
  }
}
