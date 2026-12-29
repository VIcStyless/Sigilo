import Foundation

/// A position as it travels to the server. `t` is this phone's clock; the difference with the server's is added on the way out.
struct Fix: Equatable {
    var lat: Double
    var lng: Double
    var acc: Double
    var t: Double
    var alt: Double?
    var altAcc: Double?
    var spd: Double?
    var hdg: Double?
    var baro: Double?
    var still = false
    var mock = false

    /// iPhones already measure height from the sea, so nothing has to be corrected on the server.
    func json(_ shift: Double = 0) -> [String: Any] {
        var o: [String: Any] = ["lat": lat, "lng": lng, "acc": acc, "t": (t + shift).rounded()]
        if let alt { o["alt"] = alt }
        if let altAcc { o["altAcc"] = altAcc }
        if let spd { o["spd"] = spd }
        if let hdg { o["hdg"] = hdg }
        if let baro { o["baro"] = baro }
        if still { o["still"] = true }
        if mock { o["mock"] = true }
        return o
    }
}

/// Positions waiting for coverage. When there are too many, the oldest are thinned out instead of lost.
struct Outbox {
    private(set) var all: [Fix] = []
    var cap = 600
    var count: Int { all.count }

    mutating func add(_ f: Fix) {
        all.append(f)
        if all.count > cap { let half = all.count / 2; all = all.enumerated().filter { $0.offset >= half || $0.offset % 2 == 0 }.map(\.element) }
    }

    func peek(_ max: Int) -> [Fix] { Array(all.prefix(max)) }
    mutating func drop(_ n: Int) { all.removeFirst(min(n, all.count)) }
    mutating func clear() { all = [] }
}

/// Difference between the server's clock and this one, measured with the quickest answers.
struct ServerClock {
    private(set) var shift = 0.0
    private var best = Double.greatestFiniteMagnitude

    mutating func answer(sent: Double, got: Double, server: Double) {
        let trip = got - sent
        if trip < 0 || (trip > 400 && trip > best * 1.5) { return }
        best = trip < best ? trip : best + (trip - best) / 8 + 5
        shift = server + trip / 2 - got
    }
}

/// Attitude of the phone as rows east, north and up; the columns are the phone's own axes.
enum Aim {
    /// Heading, pitch and roll in degrees. Lying flat, a phone points where its top edge does; held up,
    /// where its back camera looks. Adding both horizontal directions covers everything in between.
    static func angles(_ m: [Double]) -> (h: Double, pitch: Double, roll: Double) {
        let up = max(0, m[7]), e = m[1] - m[2] * up, n = m[4] - m[5] * up, deg = 180 / Double.pi
        return ((atan2(e, n) * deg + 360).truncatingRemainder(dividingBy: 360), atan2(m[7], (m[1] * m[1] + m[4] * m[4]).squareRoot()) * deg, atan2(-m[6], m[8]) * deg)
    }
}
