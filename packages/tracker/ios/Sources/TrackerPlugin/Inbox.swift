import BackgroundTasks
import Foundation

/// Messages and friend requests with the app closed. iOS decides when, usually a few times a day for people
/// who open the app every day. It asks Sigilo's own server, with nobody else in the middle.
public enum Inbox {
    static let task = "io.github.vicstyless.sigilo.inbox"
    private static var store: UserDefaults { .standard }

    /// iOS wants this before the app has finished opening.
    public static func register() {
        BGTaskScheduler.shared.register(forTaskWithIdentifier: task, using: nil) { t in
            schedule(); let job = Task { await check(); t.setTaskCompleted(success: true) }; t.expirationHandler = { job.cancel() }
        }
    }

    static func set(_ url: String, _ tok: String) { store.set(url, forKey: "inbox.url"); store.set(tok, forKey: "inbox.tok"); if tok.isEmpty { BGTaskScheduler.shared.cancelAllTaskRequests() } }

    static func schedule() {
        guard let tok = store.string(forKey: "inbox.tok"), !tok.isEmpty else { return }
        let r = BGAppRefreshTaskRequest(identifier: task); r.earliestBeginDate = Date(timeIntervalSinceNow: 15 * 60); try? BGTaskScheduler.shared.submit(r)
    }

    /// Also used by the app itself, so nothing is announced twice.
    static func show(_ key: String, _ id: String, _ title: String, _ text: String) {
        var seen = store.stringArray(forKey: "inbox.seen") ?? []; if seen.contains(key) { return }
        seen.append(key); store.set(Array(seen.suffix(200)), forKey: "inbox.seen"); Notes.show(id, title, text)
    }

    private static func check() async {
        guard let url = store.string(forKey: "inbox.url").flatMap(URL.init(string:)), let tok = store.string(forKey: "inbox.tok"), !tok.isEmpty else { return }
        var r = URLRequest(url: url, timeoutInterval: 15); r.setValue("Bearer \(tok)", forHTTPHeaderField: "authorization")
        guard let (data, res) = try? await URLSession.shared.data(for: r) else { return }
        let code = (res as? HTTPURLResponse)?.statusCode; if code == 401 { set("", ""); return }
        guard code == 200, let o = try? JSONSerialization.jsonObject(with: data) as? [String: Any], let l = o["items"] as? [[String: Any]] else { return }
        for x in l { if let k = x["key"] as? String, let id = x["id"] as? String { show(k, id, x["title"] as? String ?? "Sigilo", x["text"] as? String ?? "") } }
    }
}
