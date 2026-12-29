import XCTest

/// Does on the phone what e2e/ios/match.ts asks for. They talk through a folder: `3.json` says what to do and
/// `3.out` how it went. The simulator shares the Mac's disk, so nothing has to go through the network.
final class HandTests: XCTestCase {
    private let app = XCUIApplication(bundleIdentifier: "io.github.vicstyless.sigilo")
    private let phone = XCUIApplication(bundleIdentifier: "com.apple.springboard")

    func testHand() throws {
        continueAfterFailure = true
        let dir = URL(fileURLWithPath: ProcessInfo.processInfo.environment["HAND"] ?? "/tmp/sigilo-hand")
        try Data("{}".utf8).write(to: dir.appendingPathComponent("ready"))
        var n = 0
        while true {
            guard let d = try? Data(contentsOf: dir.appendingPathComponent("\(n).json")), let c = try? JSONSerialization.jsonObject(with: d) as? [String: String] else { Thread.sleep(forTimeInterval: 0.15); continue }
            let x = c["do"] == "end" ? "end" : run(c)
            try JSONSerialization.data(withJSONObject: ["ok": x != nil, "x": x ?? ""] as [String: Any]).write(to: dir.appendingPathComponent("\(n).out"), options: .atomic)
            if c["do"] == "end" { return }
            n += 1
        }
    }

    /// `x` may hold several possible names separated by bars: the first one on screen is used.
    /// A text box is read together with its help, so there the beginning is enough.
    private func find(_ a: XCUIApplication, _ x: String, _ wait: Double, _ kind: XCUIElement.ElementType = .any) -> XCUIElement? {
        let p = kind == .textField || kind == .secureTextField || kind == .textView ? NSPredicate(format: "label BEGINSWITH %@", x) : NSPredicate(format: "label IN %@", x.components(separatedBy: "|"))
        let q = a.descendants(matching: kind).matching(p).firstMatch
        return q.waitForExistence(timeout: wait) ? q : nil
    }

    /// A text box of any kind: plain, for passwords or with several lines.
    private func box(_ x: String, _ wait: Double) -> XCUIElement? {
        let end = Date().addingTimeInterval(wait)
        repeat { for k in [XCUIElement.ElementType.textField, .secureTextField, .textView] { if let e = find(app, x, 0.2, k) { return e } } } while Date() < end
        return nil
    }

    private func covered(_ e: XCUIElement) -> Bool {
        let keys = app.keyboards.firstMatch; guard keys.exists else { return false }
        // The bar with suggestions is above the keys and does not belong to them.
        let bar = app.otherElements["Predicciones de escritura"].firstMatch, top = bar.exists ? min(bar.frame.minY, keys.frame.minY) : keys.frame.minY
        return e.frame.minY < keys.frame.maxY && e.frame.maxY > top + 1
    }

    private func run(_ c: [String: String]) -> String? {
        let x = c["x"] ?? "", wait = Double(c["wait"] ?? "") ?? 10
        switch c["do"] {
        case "front": app.activate(); return "front"
        // Everything is read before touching: what is touched may leave the screen, and asking about it then ends the test.
        case "tap":
            guard let e = find(app, x, wait) else { return nil }
            // The keyboard takes the touch of whatever it covers, and nobody would touch what cannot be seen.
            let name = e.label, end = Date().addingTimeInterval(3); while covered(e) { if Date() > end { return nil }; Thread.sleep(forTimeInterval: 0.2) }
            e.tap(); return name
        case "see": return find(app, x, wait)?.label
        case "type":
            guard let e = box(x, wait) else { return nil }
            e.tap(); Thread.sleep(forTimeInterval: 1.2); let keys = app.keyboards.firstMatch
            let at = e.frame, top = keys.exists ? keys.frame.minY : .infinity; e.typeText(c["v"] ?? ""); return at.maxY > top ? "behind the keyboard: \(at) \(top)" : ""
        case "alert": guard let b = find(phone, x, wait, .button) else { return nil }; b.tap(); return x
        case "home": XCUIDevice.shared.press(.home); return "home"
        // There is no public way to press the side button in a test.
        case "side": let s = NSSelectorFromString("pressLockButton"); guard XCUIDevice.shared.responds(to: s) else { return nil }; _ = XCUIDevice.shared.perform(s); return "side"
        case "all": return app.debugDescription
        default: return nil
        }
    }
}
