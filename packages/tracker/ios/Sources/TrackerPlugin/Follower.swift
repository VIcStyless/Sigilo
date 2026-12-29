import CoreLocation
import Foundation
import UIKit

struct Config: Equatable { var url: URL; var key: String; var title: String; var lang: String; var voice: Bool }

/// Keeps a player in the match with the screen off or another app open. iOS puts the page to sleep in a
/// pocket, so this side posts positions straight to the server, keeps them when there is no coverage and
/// says out loud what the server warns about. It lives exactly as long as the match.
/// Everything here runs on the main thread.
final class Follower: NSObject, CLLocationManagerDelegate {
    static let shared = Follower()

    let sensors = Sensors()
    private(set) lazy var voice = Voice()
    private let lm = CLLocationManager()
    private var session: Any?
    private var cfg: Config?
    private(set) var on = false
    private var beat: Timer?
    private var box = Outbox()
    private var clock = ServerClock()
    private var last: Fix?
    private var heardAt = 0.0
    private var realAt = 0.0
    private var askedAt = 0.0
    private var tries = 0
    private var every = 3.0
    private var boxedAt = 0.0
    private var busy = false
    private var postAt = 0.0
    private var fails = 0
    private var told = 0.0
    private var note = ""
    private var waiting: [() -> Void] = []

    var ear: ((Fix) -> Void)?
    private(set) var visible = true
    private var now: Double { ProcessInfo.processInfo.systemUptime }
    private static let quiet = 12.0, rest = 20 * 60.0

    private override init() {
        super.init(); lm.delegate = self
        lm.desiredAccuracy = kCLLocationAccuracyBest; lm.distanceFilter = kCLDistanceFilterNone; lm.activityType = .fitness; lm.pausesLocationUpdatesAutomatically = false
        let n = NotificationCenter.default
        n.addObserver(self, selector: #selector(hidden), name: UIApplication.didEnterBackgroundNotification, object: nil)
        n.addObserver(self, selector: #selector(shown), name: UIApplication.willEnterForegroundNotification, object: nil)
    }

    @objc private func hidden() { visible = false; sensors.sleep(true); if !on { Inbox.schedule() } }
    @objc private func shown() { visible = true; sensors.sleep(false); Notes.clear() }

    /* ---------- permission ---------- */

    var perm: String {
        switch lm.authorizationStatus {
        case .authorizedAlways, .authorizedWhenInUse: return lm.accuracyAuthorization == .fullAccuracy ? "granted" : "coarse"
        case .notDetermined: return "prompt"
        default: return "denied"
        }
    }

    /// Asks only what is missing and answers when the player has decided.
    func ask(_ done: @escaping () -> Void) {
        switch perm {
        case "prompt": waiting.append(done); lm.requestWhenInUseAuthorization()
        case "coarse": lm.requestTemporaryFullAccuracyAuthorization(withPurposeKey: "match") { _ in DispatchQueue.main.async(execute: done) }
        case "denied": if let u = URL(string: UIApplication.openSettingsURLString) { UIApplication.shared.open(u) }; done()
        default: done()
        }
    }

    func locationManagerDidChangeAuthorization(_ m: CLLocationManager) {
        if m.authorizationStatus != .notDetermined { let l = waiting; waiting = []; l.forEach { $0() } }
        guard on else { return }
        if perm == "denied" { warn(cfg?.lang == "es" ? "Enciende la ubicación del móvil" : "Turn on your phone's location", "double") } else { listen(true) }
    }

    /* ---------- the match ---------- */

    func start(_ c: Config) {
        let same = cfg?.key == c.key; cfg = c
        if !same { box.clear(); told = 0; every = 3; fails = 0; postAt = 0; note = "" }
        if on { listen(true); return }
        on = true; heardAt = now; realAt = now; sensors.start()
        lm.allowsBackgroundLocationUpdates = true; lm.showsBackgroundLocationIndicator = true
        if #available(iOS 17.0, *) { session = CLBackgroundActivitySession() }
        listen(true)
        beat = Timer.scheduledTimer(withTimeInterval: 1, repeats: true) { [weak self] _ in self?.step() }
        if let beat { RunLoop.main.add(beat, forMode: .common) }
    }

    func stop() {
        cfg = nil; on = false; beat?.invalidate(); beat = nil; lm.stopUpdatingLocation(); sensors.stop(); last = nil; Notes.clear("match")
        if #available(iOS 17.0, *) { (session as? CLBackgroundActivitySession)?.invalidate() }
        session = nil; if !visible { Inbox.schedule() }
    }

    /// Once a second: is somebody still talking to us, and is there something to send?
    private func step() {
        guard on else { return }
        let t = now
        if sensors.still, t - heardAt > 7, t - realAt < Follower.rest, var f = last { f.t = Date().timeIntervalSince1970 * 1000; f.still = true; f.spd = 0; f.baro = sensors.hPa; take(f, false) } else if t - realAt > Follower.quiet, t - askedAt > min(60, Follower.quiet * Double(1 << min(tries, 3))) { tries += 1; listen(true) }
        if !busy, t >= postAt { post() }
    }

    private func listen(_ kick: Bool) { if kick { askedAt = now; lm.stopUpdatingLocation() }; lm.startUpdatingLocation() }

    func locationManager(_ m: CLLocationManager, didUpdateLocations l: [CLLocation]) { for x in l { hear(x) } }
    /// Nothing to do: the watchdog starts it again, and the app reads the permission by itself.
    func locationManager(_ m: CLLocationManager, didFailWithError e: Error) {}

    private func hear(_ l: CLLocation) {
        let age = -l.timestamp.timeIntervalSinceNow
        guard on, age < 6, l.horizontalAccuracy >= 0, l.horizontalAccuracy < 3000 else { return }
        if l.horizontalAccuracy < 100 { realAt = now; tries = 0 }
        take(Fix(
            lat: l.coordinate.latitude, lng: l.coordinate.longitude, acc: l.horizontalAccuracy, t: l.timestamp.timeIntervalSince1970 * 1000,
            alt: l.verticalAccuracy > 0 ? l.altitude : nil, altAcc: l.verticalAccuracy > 0 ? l.verticalAccuracy : nil,
            spd: l.speed >= 0 ? l.speed : nil, hdg: l.course >= 0 ? l.course : nil, baro: sensors.hPa, still: sensors.still,
            mock: l.sourceInformation?.isSimulatedBySoftware ?? false), true)
    }

    private func take(_ f: Fix, _ fresh: Bool) {
        let t = now; heardAt = t; last = f; ear?(f)
        if !fresh || t - boxedAt >= every - 0.35 { boxedAt = t; box.add(f) }
    }

    /* ---------- the server ---------- */

    private func post() {
        guard let c = cfg else { return }
        busy = true
        let l = box.peek(100), shift = clock.shift, sent = Date().timeIntervalSince1970 * 1000
        var r = URLRequest(url: c.url, timeoutInterval: 12)
        r.httpMethod = "POST"; r.setValue("application/json", forHTTPHeaderField: "content-type"); r.setValue(c.key, forHTTPHeaderField: "x-track"); r.setValue(String(Int64(told)), forHTTPHeaderField: "x-heard")
        r.httpBody = try? JSONSerialization.data(withJSONObject: l.map { $0.json(shift) })
        URLSession.shared.dataTask(with: r) { data, res, _ in
            let got = Date().timeIntervalSince1970 * 1000, code = (res as? HTTPURLResponse)?.statusCode ?? 0
            let body = code == 200 ? data.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] } : nil
            DispatchQueue.main.async { self.busy = false; if self.on, self.cfg?.key == c.key { self.answer(code, body, l.count, sent, got) } }
        }.resume()
    }

    private func answer(_ code: Int, _ b: [String: Any]?, _ n: Int, _ sent: Double, _ got: Double) {
        if [401, 403, 404].contains(code) { stop(); return }
        guard let b else { fails += 1; if (400..<500).contains(code), code != 408, code != 429 { box.drop(n) }; postAt = now + min(6, pow(1.6, Double(fails))); return }
        fails = 0; box.drop(n)
        if let t = b["now"] as? Double { clock.answer(sent: sent, got: got, server: t) }
        for s in b["say"] as? [[String: Any]] ?? [] { if let k = s["n"] as? Double, k > told { told = k; if !visible { warn(s["x"] as? String ?? "", s["hap"] as? String ?? "") } } }
        if b["on"] as? Bool != true { let end = note; stop(); if !visible, !end.isEmpty { Notes.show("match", "Sigilo", end) }; return }
        every = min(30, max(1, b["every"] as? Double ?? 3))
        // On screen, the app has its own live connection: this one only makes sure nothing is missing.
        postAt = now + (box.count > 0 ? 0 : visible && every > 1 ? 8 : max(every, 2) - 0.2)
    }

    private func warn(_ x: String, _ hap: String) {
        guard let c = cfg, !x.isEmpty else { return }
        note = x; buzz(hap); if c.voice { voice.say(x, c.lang) }
        Notes.show("match", c.title, x, loud: !c.voice && !hap.isEmpty)
    }
}

/// One position now, outside a match.
final class OneShot: NSObject, CLLocationManagerDelegate {
    private static var alive: Set<OneShot> = []
    private let lm = CLLocationManager()
    private var done: ((CLLocation?) -> Void)?

    static func ask(_ done: @escaping (CLLocation?) -> Void) {
        let o = OneShot(); o.done = done; alive.insert(o); o.lm.delegate = o; o.lm.desiredAccuracy = kCLLocationAccuracyNearestTenMeters
        if let l = o.lm.location, -l.timestamp.timeIntervalSinceNow < 20, l.horizontalAccuracy >= 0, l.horizontalAccuracy < 60 { o.end(l) } else { o.lm.requestLocation() }
    }

    private func end(_ l: CLLocation?) { done?(l); done = nil; OneShot.alive.remove(self) }
    func locationManager(_ m: CLLocationManager, didUpdateLocations l: [CLLocation]) { end(l.last) }
    func locationManager(_ m: CLLocationManager, didFailWithError e: Error) { end(nil) }
}
