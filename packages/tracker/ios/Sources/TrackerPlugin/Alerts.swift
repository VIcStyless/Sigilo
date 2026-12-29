import AudioToolbox
import AVFoundation
import Foundation
import UserNotifications

/// Everything the phone puts on the lock screen.
enum Notes {
    static func show(_ id: String, _ title: String, _ text: String, loud: Bool = true) {
        let c = UNMutableNotificationContent()
        c.title = title; c.body = text; if loud { c.sound = .default }
        UNUserNotificationCenter.current().add(UNNotificationRequest(identifier: id, content: c, trigger: nil))
    }

    static func clear(_ id: String? = nil) {
        let n = UNUserNotificationCenter.current()
        if let id { n.removeDeliveredNotifications(withIdentifiers: [id]) } else { n.removeAllDeliveredNotifications() }
    }
}

/// Reads warnings aloud, lowering the music for a moment.
final class Voice: NSObject, AVSpeechSynthesizerDelegate {
    private let synth = AVSpeechSynthesizer()
    override init() { super.init(); synth.delegate = self }

    func say(_ text: String, _ lang: String) {
        let s = AVAudioSession.sharedInstance()
        try? s.setCategory(.playback, mode: .voicePrompt, options: [.duckOthers, .interruptSpokenAudioAndMixWithOthers]); try? s.setActive(true)
        let u = AVSpeechUtterance(string: text)
        u.voice = AVSpeechSynthesisVoice(language: lang == "es" ? "es-ES" : "en-GB"); u.rate = AVSpeechUtteranceDefaultSpeechRate * 1.05
        synth.speak(u)
    }

    func hush() { synth.stopSpeaking(at: .immediate) }
    func speechSynthesizer(_ s: AVSpeechSynthesizer, didFinish u: AVSpeechUtterance) { rest() }
    func speechSynthesizer(_ s: AVSpeechSynthesizer, didCancel u: AVSpeechUtterance) { rest() }
    private func rest() { DispatchQueue.main.async { if !self.synth.isSpeaking { try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation) } } }
}

/// iOS has a single vibration, so the stronger patterns repeat it.
func buzz(_ kind: String) {
    let times = switch kind { case "": 0; case "double", "heavy": 2; case "alarm": 3; default: 1 }
    for i in 0..<times { DispatchQueue.main.asyncAfter(deadline: .now() + 0.6 * Double(i)) { AudioServicesPlaySystemSound(kSystemSoundID_Vibrate) } }
}
