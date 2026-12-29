import Capacitor
import CoreLocation
import Foundation
import UIKit
import UserNotifications

/// The bridge with the app. The same names and answers as `TrackerPlugin` in src/lib/native.ts.
@objc(TrackerPlugin)
public class TrackerPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "TrackerPlugin"
    public let jsName = "Tracker"
    public let pluginMethods: [CAPPluginMethod] = ["start", "stop", "here", "status", "ask", "heading", "speak", "hush", "note", "awake", "inbox"].map { CAPPluginMethod(name: $0, returnType: CAPPluginReturnPromise) }
    private var core: Follower { .shared }

    override public func load() {
        DispatchQueue.main.async {
            self.core.ear = { [weak self] f in self?.notifyListeners("fix", data: f.json()) }
            self.core.sensors.aim = { [weak self] h, pitch, roll, acc, m in self?.notifyListeners("heading", data: ["h": h, "pitch": pitch, "roll": roll, "acc": acc, "m": m]) }
        }
    }

    /* ---------- positions ---------- */

    @objc func start(_ call: CAPPluginCall) {
        guard let url = URL(string: call.getString("url") ?? ""), let key = call.getString("key"), !key.isEmpty else { call.reject("key"); return }
        let c = Config(url: url, key: key, title: call.getString("title") ?? "Sigilo", lang: call.getString("lang") ?? "es", voice: call.getBool("voice") ?? false)
        let go = {
            if self.core.perm == "denied" { call.reject("denied"); return }
            self.core.start(c); call.resolve(["precise": self.core.perm == "granted"])
        }
        DispatchQueue.main.async { if self.core.perm == "prompt" { self.core.ask(go) } else { go() } }
    }

    @objc func stop(_ call: CAPPluginCall) { DispatchQueue.main.async { self.core.stop(); call.resolve() } }

    @objc func here(_ call: CAPPluginCall) {
        let go = {
            if self.core.perm == "denied" { call.reject("denied"); return }
            OneShot.ask { l in if let l { call.resolve(["lat": l.coordinate.latitude, "lng": l.coordinate.longitude, "acc": l.horizontalAccuracy]) } else { call.reject("off") } }
        }
        DispatchQueue.main.async { if self.core.perm == "prompt" { self.core.ask(go) } else { go() } }
    }

    /* ---------- permissions ---------- */

    @objc func status(_ call: CAPPluginCall) {
        let gps = CLLocationManager.locationServicesEnabled()
        UNUserNotificationCenter.current().getNotificationSettings { s in
            DispatchQueue.main.async { call.resolve(["on": self.core.on, "perm": self.core.perm, "battery": true, "gps": gps, "baro": Sensors.hasBarometer, "notify": [.authorized, .provisional, .ephemeral].contains(s.authorizationStatus)]) }
        }
    }

    @objc func ask(_ call: CAPPluginCall) {
        let done = { call.resolve(["perm": self.core.perm]) }
        switch call.getString("what") {
        case "location": DispatchQueue.main.async { self.core.ask(done) }
        case "notify":
            let n = UNUserNotificationCenter.current()
            n.getNotificationSettings { s in
                if s.authorizationStatus == .notDetermined { n.requestAuthorization(options: [.alert, .sound, .badge]) { _, _ in DispatchQueue.main.async(execute: done) } } else { DispatchQueue.main.async { self.settings(); done() } }
            }
        default: DispatchQueue.main.async { self.settings(); done() }
        }
    }

    private func settings() { if let u = URL(string: UIApplication.openSettingsURLString) { UIApplication.shared.open(u) } }

    /* ---------- the rest of the phone ---------- */

    @objc func heading(_ call: CAPPluginCall) { let on = call.getBool("on") ?? false; DispatchQueue.main.async { self.core.sensors.compass(on); call.resolve() } }
    @objc func speak(_ call: CAPPluginCall) { let x = call.getString("text") ?? "", l = call.getString("lang") ?? "es"; DispatchQueue.main.async { self.core.voice.say(x, l); call.resolve() } }
    @objc func hush(_ call: CAPPluginCall) { DispatchQueue.main.async { self.core.voice.hush(); call.resolve() } }
    @objc func note(_ call: CAPPluginCall) { Inbox.show(call.getString("key") ?? UUID().uuidString, call.getString("id") ?? "note", call.getString("title") ?? "Sigilo", call.getString("text") ?? ""); call.resolve() }
    @objc func awake(_ call: CAPPluginCall) { let on = call.getBool("on") ?? false; DispatchQueue.main.async { UIApplication.shared.isIdleTimerDisabled = on; call.resolve() } }
    @objc func inbox(_ call: CAPPluginCall) { Inbox.set(call.getString("url") ?? "", call.getString("tok") ?? ""); call.resolve() }
}
