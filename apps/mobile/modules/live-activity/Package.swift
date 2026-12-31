// swift-tools-version: 5.9
import PackageDescription

let package = Package(
  name: "ActivityTokens",
  platforms: [.macOS(.v13)],
  targets: [
    .target(name: "ActivityTokens", path: "ios", sources: ["ActivityTokens.swift"]),
    .testTarget(name: "ActivityTokensTests", dependencies: ["ActivityTokens"]),
  ]
)
