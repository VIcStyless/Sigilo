package io.github.vicstyless.sigilo.tracker

import android.content.Context
import android.hardware.GeomagneticField
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.os.Handler
import android.os.SystemClock
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.sin
import kotlin.math.sqrt

/** Whether the phone is at rest, and the air pressure, which tells one floor from the next. */
internal class Motion(ctx: Context) : SensorEventListener {
    private val sm = ctx.getSystemService(Context.SENSOR_SERVICE) as SensorManager
    @Volatile var still = false; private set
    @Volatile var hPa: Float? = null; private set
    private var mean = 9.8f
    private var shake = 0f
    private var since = 0L

    fun start(h: Handler) {
        // Read in groups: the processor sleeps between them.
        sm.getDefaultSensor(Sensor.TYPE_ACCELEROMETER)?.let { sm.registerListener(this, it, 200_000, 1_000_000, h) }
        sm.getDefaultSensor(Sensor.TYPE_PRESSURE)?.let { sm.registerListener(this, it, 500_000, 1_000_000, h) }
    }

    fun stop() { sm.unregisterListener(this); still = false; since = 0; hPa = null }

    override fun onSensorChanged(e: SensorEvent) {
        if (e.sensor.type == Sensor.TYPE_PRESSURE) { val x = e.values[0]; hPa = hPa?.let { it + 0.3f * (x - it) } ?: x; return }
        val g = sqrt(e.values[0] * e.values[0] + e.values[1] * e.values[1] + e.values[2] * e.values[2])
        mean += 0.25f * (g - mean); shake += 0.25f * ((g - mean) * (g - mean) - shake)
        val t = SystemClock.elapsedRealtime()
        if (shake > 0.09f) { since = 0; still = false } else { if (since == 0L) since = t; still = t - since > 4000 }
    }

    override fun onAccuracyChanged(s: Sensor?, a: Int) {}

    companion object { fun hasBarometer(ctx: Context): Boolean = (ctx.getSystemService(Context.SENSOR_SERVICE) as SensorManager).getDefaultSensor(Sensor.TYPE_PRESSURE) != null }
}

/** Where the phone points, from true north, and its whole attitude for augmented reality. */
internal class Compass(ctx: Context, private val out: (h: Float, pitch: Float, roll: Float, acc: Float, m: FloatArray) -> Unit) : SensorEventListener {
    private val sm = ctx.getSystemService(Context.SENSOR_SERVICE) as SensorManager
    private val r = FloatArray(9)
    private var quality = SensorManager.SENSOR_STATUS_ACCURACY_MEDIUM
    private var last = 0L
    private var users = 0
    /** magnetic north is not the north of the map: the angle between them, in radians */
    private var twist = 0f

    fun place(lat: Double, lng: Double, alt: Double) { twist = Math.toRadians(GeomagneticField(lat.toFloat(), lng.toFloat(), alt.toFloat(), System.currentTimeMillis()).declination.toDouble()).toFloat() }

    fun use(on: Boolean) {
        users = maxOf(0, users + if (on) 1 else -1)
        if (users == 1 && on) sm.getDefaultSensor(Sensor.TYPE_ROTATION_VECTOR)?.let { sm.registerListener(this, it, SensorManager.SENSOR_DELAY_GAME) }
        if (users == 0) sm.unregisterListener(this)
    }

    /** The screen went off or came back: nobody needs the compass in a pocket. */
    fun sleep(on: Boolean) { sm.unregisterListener(this); if (!on && users > 0) { val n = users; users = 0; use(true); users = n } }

    override fun onSensorChanged(e: SensorEvent) {
        val now = SystemClock.elapsedRealtime(); if (now - last < 33) return; last = now
        SensorManager.getRotationMatrixFromVector(r, e.values)
        val m = trueNorth(r, twist)
        val acc = if (e.values.size > 4 && e.values[4] > 0) Math.toDegrees(e.values[4].toDouble()).toFloat() else when (quality) { 3 -> 10f; 2 -> 20f; 1 -> 40f; else -> 90f }
        val (h, pitch, roll) = aim(m)
        out(h, pitch, roll, acc, m)
    }

    override fun onAccuracyChanged(s: Sensor?, a: Int) { quality = a }

    companion object {
        /** Rows are east, north and up; columns, the phone's axes. Turns the first two from magnetic to true north. */
        fun trueNorth(r: FloatArray, d: Float): FloatArray { val c = cos(d); val s = sin(d); return FloatArray(9) { i -> when (i / 3) { 0 -> r[i] * c + r[i + 3] * s; 1 -> r[i] * c - r[i - 3] * s; else -> r[i] } } }

        /**
         * Heading, pitch and roll in degrees. Lying flat, a phone points where its top edge does; held up,
         * where its back camera looks. Adding both horizontal directions covers everything in between.
         */
        fun aim(m: FloatArray): FloatArray {
            val e = m[1] - m[2] * maxOf(0f, m[7]); val n = m[4] - m[5] * maxOf(0f, m[7])
            val h = (Math.toDegrees(atan2(e, n).toDouble()) + 360) % 360
            return floatArrayOf(h.toFloat(), Math.toDegrees(atan2(m[7], hypot(m[1], m[4])).toDouble()).toFloat(), Math.toDegrees(atan2(-m[6], m[8]).toDouble()).toFloat())
        }
    }
}
