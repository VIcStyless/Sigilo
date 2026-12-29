// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "SigiloTracker",
    platforms: [.iOS(.v16)],
    products: [.library(name: "SigiloTracker", targets: ["TrackerPlugin"])],
    dependencies: [.package(name: "capacitor-ios", path: "../../apps/mobile/ios/App/CapApp-SPM/symlinks/capacitor-ios")],
    targets: [
        .target(
            name: "TrackerPlugin",
            dependencies: [.product(name: "Capacitor", package: "capacitor-ios")],
            path: "ios/Sources/TrackerPlugin"),
        .testTarget(name: "TrackerPluginTests", dependencies: ["TrackerPlugin"], path: "ios/Tests/TrackerPluginTests"),
    ]
)
