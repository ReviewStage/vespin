import ExpoModulesCore
import Foundation
import OSLog
import UIKit

private let untilFirstUnlock: [FileAttributeKey: Any] = [
  .protectionKey: FileProtectionType.completeUntilFirstUserAuthentication,
]

private let protectionLog = Logger(subsystem: "dev.vespin.ios", category: "file-protection")

private func nameOf(_ path: String) -> String {
  let name = (path as NSString).lastPathComponent

  return name.contains(".sqlite") ? name : "account folder"
}

private func protectionOf(_ files: FileManager, _ path: String) -> String {
  guard let protection = try? files.attributesOfItem(atPath: path)[.protectionKey] as? FileProtectionType else {
    return "none"
  }

  return protection.rawValue
}

public final class FileProtectionModule: Module {
  public func definition() -> ModuleDefinition {
    Name("FileProtection")

    Function("protectUntilFirstUnlock") { (paths: [String]) -> Int in
      let files = FileManager.default
      var protected = 0

      for path in paths where files.fileExists(atPath: path) {
        let name = nameOf(path)

        do {
          try files.setAttributes(untilFirstUnlock, ofItemAtPath: path)
          protected += 1
          protectionLog.notice("\(name, privacy: .public) reads back \(protectionOf(files, path), privacy: .public)")
        } catch {
          let failure = error as NSError
          protectionLog.error(
            "\(name, privacy: .public) kept its class: \(failure.domain, privacy: .public) \(failure.code, privacy: .public)"
          )
        }
      }

      return protected
    }

    AsyncFunction("keptFileState") { (path: String) -> [String: Any] in
      [
        "protection": protectionOf(FileManager.default, path),
        "protectedDataAvailable": UIApplication.shared.isProtectedDataAvailable,
      ]
    }.runOnQueue(.main)
  }
}
