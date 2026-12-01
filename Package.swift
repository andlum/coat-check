// swift-tools-version: 6.0
import PackageDescription

let package = Package(
    name: "CoatCheck",
    platforms: [.iOS(.v18), .macOS(.v15)],
    products: [
        .library(name: "CoatCheck", targets: ["CoatCheck"])
    ],
    targets: [
        .target(name: "CoatCheck"),
        .testTarget(name: "CoatCheckTests", dependencies: ["CoatCheck"]),
    ]
)
