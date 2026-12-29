import CoreMotion
import Foundation

/// Rest, air pressure and attitude. One motion manager for everything, as iOS asks.
final class Sensors {
    static let hasBarometer = CMAltimeter.isRelativeAltitudeAvailable()

    private let motion = CMMotionManager()
    private let altimeter = CMAltimeter()
    private(set) var still = false
    private(set) var hPa: Double?
    private var mean = 1.0
    private var shake = 0.0
    private var since = 0.0
    private var users = 0
    /// heading, pitch, roll, accuracy and the whole matrix
    var aim: ((Double, Double, Double, Double, [Double]) -> Void)?

    func start() {
        if motion.isAccelerometerAvailable, !motion.isAccelerometerActive {
            motion.accelerometerUpdateInterval = 0.2
            motion.startAccelerometerUpdates(to: .main) { [weak self] d, _ in if let a = d?.acceleration { self?.shaken((a.x * a.x + a.y * a.y + a.z * a.z).squareRoot()) } }
        }
        if Sensors.hasBarometer {
            altimeter.startRelativeAltitudeUpdates(to: .main) { [weak self] d, _ in
                guard let self, let x = d?.pressure.doubleValue else { return }
                let p = x * 10; self.hPa = self.hPa.map { $0 + 0.3 * (p - $0) } ?? p
            }
        }
    }

    func stop() { motion.stopAccelerometerUpdates(); altimeter.stopRelativeAltitudeUpdates(); still = false; since = 0; hPa = nil }

    private func shaken(_ g: Double) {
        mean += 0.25 * (g - mean); shake += 0.25 * ((g - mean) * (g - mean) - shake)
        let t = ProcessInfo.processInfo.systemUptime
        if shake > 0.00094 { since = 0; still = false } else { if since == 0 { since = t }; still = t - since > 4 }
    }

    /* ---------- where the phone points ---------- */

    func compass(_ on: Bool) {
        users = max(0, users + (on ? 1 : -1))
        if users == 0 { motion.stopDeviceMotionUpdates() } else if !motion.isDeviceMotionActive { look() }
    }

    /// Nobody needs the compass in a pocket.
    func sleep(_ on: Bool) { if on { motion.stopDeviceMotionUpdates() } else if users > 0, !motion.isDeviceMotionActive { look() } }

    private func look() {
        guard motion.isDeviceMotionAvailable else { return }
        let have = CMMotionManager.availableAttitudeReferenceFrames(), frame: CMAttitudeReferenceFrame = have.contains(.xTrueNorthZVertical) ? .xTrueNorthZVertical : have.contains(.xMagneticNorthZVertical) ? .xMagneticNorthZVertical : .xArbitraryZVertical
        motion.deviceMotionUpdateInterval = 1.0 / 30
        motion.startDeviceMotionUpdates(using: frame, to: .main) { [weak self] d, _ in
            guard let self, let d else { return }
            let m = Sensors.axes(d.attitude.rotationMatrix, d.gravity), a = Aim.angles(m)
            let acc: Double = switch d.magneticField.accuracy { case .high: 10; case .medium: 20; case .low: 40; default: 90 }
            self.aim?(a.h, a.pitch, a.roll, acc, m)
        }
    }

    /// iOS's reference has north, west and up as its axes. Gravity, which always comes in the phone's own axes,
    /// settles whether the matrix goes from the world to the phone or the other way round.
    static func axes(_ r: CMRotationMatrix, _ g: CMAcceleration) -> [Double] {
        if r.m13 * g.x + r.m23 * g.y + r.m33 * g.z < -0.9 { return [-r.m12, -r.m22, -r.m32, r.m11, r.m21, r.m31, r.m13, r.m23, r.m33] }
        return [-r.m21, -r.m22, -r.m23, r.m11, r.m12, r.m13, r.m31, r.m32, r.m33]
    }
}
