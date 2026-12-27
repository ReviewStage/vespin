// swift-tools-version: 5.9
import PackageDescription

let package = Package(
  name: "SharedItems",
  platforms: [.macOS(.v13)],
  targets: [
    .target(name: "SharedItems", path: ".", sources: ["SharedItems.swift"]),
    .testTarget(name: "SharedItemsTests", dependencies: ["SharedItems"]),
  ]
)
