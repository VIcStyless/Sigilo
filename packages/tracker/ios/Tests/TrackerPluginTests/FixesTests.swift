import CoreMotion
import XCTest
@testable import TrackerPlugin

final class FixesTests: XCTestCase {
    private func fix(_ t: Double) -> Fix { Fix(lat: 41, lng: 2, acc: 5, t: t) }

    func testThinsTheOldestWithoutCoverage() {
        var b = Outbox(cap: 100); for i in 0...5000 { b.add(fix(Double(i))) }
        XCTAssertLessThanOrEqual(b.count, 100); XCTAssertEqual(b.all.last?.t, 5000); XCTAssertLessThan(b.all.first!.t, 2500); XCTAssertEqual(b.all.map(\.t), b.all.map(\.t).sorted())
        let n = b.count; b.drop(10); XCTAssertEqual(b.count, n - 10); b.drop(500); XCTAssertEqual(b.count, 0)
    }

    func testLearnsTheServersTime() {
        var c = ServerClock(); c.answer(sent: 1000, got: 1100, server: 51_050); XCTAssertEqual(c.shift, 50_000)
        c.answer(sent: 2000, got: 5000, server: 52_100); XCTAssertEqual(c.shift, 50_000, "a slow answer says little"); c.answer(sent: 6000, got: 6080, server: 56_045); XCTAssertEqual(c.shift, 50_005, accuracy: 1)
    }

    func testKnowsWhereItPoints() {
        // Flat, top edge to the north. iOS's own axes are north, west and up.
        let flat = Sensors.axes(CMRotationMatrix(m11: 0, m12: -1, m13: 0, m21: 1, m22: 0, m23: 0, m31: 0, m32: 0, m33: 1), CMAcceleration(x: 0, y: 0, z: -1)); XCTAssertEqual(flat, [1, 0, 0, 0, 1, 0, 0, 0, 1]); XCTAssertEqual(Aim.angles(flat).h, 0, accuracy: 0.01)
        // Held up, back camera to the east: the phone's right is south, its top is up and its face looks west.
        let up = Aim.angles([0, 0, -1, -1, 0, 0, 0, 1, 0]); XCTAssertEqual(up.h, 90, accuracy: 0.01); XCTAssertEqual(up.pitch, 90, accuracy: 0.01)
    }

    func testSendsOnlyWhatItKnows() {
        XCTAssertEqual(Set(fix(1).json().keys), ["lat", "lng", "acc", "t"])
        var f = fix(1000); f.alt = 650; f.baro = 940; f.still = true; let o = f.json(500); XCTAssertEqual(o["t"] as? Double, 1500); XCTAssertEqual(o["baro"] as? Double, 940); XCTAssertNil(o["ell"])
    }
}
