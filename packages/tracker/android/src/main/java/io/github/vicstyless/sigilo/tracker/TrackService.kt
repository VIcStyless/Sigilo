package io.github.vicstyless.sigilo.tracker

import android.Manifest
import android.annotation.SuppressLint
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.location.Location
import android.location.LocationManager
import android.net.ConnectivityManager
import android.net.Network
import android.os.Build
import android.os.Handler
import android.os.HandlerThread
import android.os.IBinder
import android.os.PowerManager
import android.os.SystemClock
import android.util.Log
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import androidx.core.location.LocationListenerCompat
import androidx.core.location.LocationManagerCompat
import androidx.core.location.LocationRequestCompat
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors
import kotlin.math.min
import kotlin.math.pow

/**
 * Keeps a player in the match with the screen off, the app in the background or even closed. It listens
 * to every receiver the phone has, starts them again when they go quiet, posts positions straight to the
 * server and keeps them when there is no coverage. It lives exactly as long as the match: the server's
 * answer says when to stop.
 */
class TrackService : Service() {
    private lateinit var lm: LocationManager
    private lateinit var h: Handler
    private lateinit var thread: HandlerThread
    private lateinit var lock: PowerManager.WakeLock
    private lateinit var motion: Motion
    private var voice: Voice? = null
    private val net = Executors.newSingleThreadExecutor()
    private val pick = Chooser()
    private val box = Outbox()
    private val clock = ServerClock()
    private val ears = HashMap<String, LocationListenerCompat>()

    private var cfg: Config? = null
    private var on = false
    private var last: Fix? = null
    /** when the last position came, when it was real and not repeated, and when the receivers were last restarted */
    private var heardAt = 0L
    private var realAt = 0L
    private var askedAt = 0L
    private var tries = 0
    private var rate = 0L
    private var rateAt = 0L
    private var every = 3
    private var boxedAt = 0L
    private var busy = false
    private var postAt = 0L
    private var fails = 0
    private var told = 0L
    private var note = ""
    /** the phone's location is switched off: nothing else matters until it is back */
    private var dark = false

    override fun onBind(i: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        lm = getSystemService(Context.LOCATION_SERVICE) as LocationManager
        lock = (getSystemService(Context.POWER_SERVICE) as PowerManager).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "sigilo:match").apply { setReferenceCounted(false) }
        thread = HandlerThread("sigilo-gps").apply { start() }; h = Handler(thread.looper); motion = Motion(this)
        ContextCompat.registerReceiver(this, gpsSwitch, IntentFilter(LocationManager.PROVIDERS_CHANGED_ACTION), ContextCompat.RECEIVER_NOT_EXPORTED)
        runCatching { (getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager).registerDefaultNetworkCallback(online, h) }
    }

    override fun onStartCommand(i: Intent?, flags: Int, id: Int): Int {
        // Android demands the notification from whoever was told to start, even if the match ended meanwhile: first that, then the rest.
        val c = Config.load(this) ?: Config("", "", "Sigilo", "", "Sigilo", "es", false)
        try {
            ServiceCompat.startForeground(this, Notes.MATCH, Notes.live(this, c, note.ifEmpty { c.text }), if (Build.VERSION.SDK_INT >= 29) ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION else 0)
        } catch (e: Exception) {
            // Android closed us and brought us back without the app on screen, where it does not allow the GPS. Ask the player to return.
            Log.w(TAG, "cannot go on in the background", e); Notes.comeBack(this, c); stopSelf(); return START_NOT_STICKY
        }
        if (c.key.isEmpty() || !allowed(this)) { ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE); stopSelf(); return START_NOT_STICKY }
        Notes.clearBack(this); h.post { begin(c) }; return START_STICKY
    }

    private fun begin(c: Config) {
        if (Config.load(this)?.key != c.key) { finish(); return }
        val same = cfg?.key == c.key; cfg = c; live = this
        if (!same) { box.clear(); told = 0; every = 3; fails = 0; postAt = 0 }
        if (on) { listen(true); return }
        on = true; heardAt = now(); realAt = now(); motion.start(h); listen(true); h.post(beat)
    }

    /** Once a second: is somebody still talking to us, and is there something to send? */
    private val beat = object : Runnable {
        override fun run() { if (!on) return; try { step() } catch (e: Exception) { Log.e(TAG, "step", e) }; h.postDelayed(this, 1000) }
    }

    @SuppressLint("WakelockTimeout")
    private fun step() {
        val t = now(); if (!lock.isHeld) lock.acquire()
        val gap = t - heardAt
        // At rest, some receivers stop talking. The phone has not moved, so its last position is still true.
        if (motion.still && gap > 7000 && t - realAt < REST) last?.let { take(it.copy(t = System.currentTimeMillis(), still = true, spd = 0f, baro = motion.hPa), false) }
        else if (t - realAt > QUIET && t - askedAt > min(60_000L, QUIET * (1 shl min(tries, 3)))) { tries++; Log.i(TAG, "quiet for ${(t - realAt) / 1000} s, starting the receivers again"); listen(true) }
        val want = if (every >= 8) 5000L else if (motion.still && every > 1) 3000L else 1000L
        if (want != rate && (want < rate || t - rateAt > 15_000)) listen(false)
        if (!busy && t >= postAt) post()
    }

    @SuppressLint("MissingPermission")
    private fun listen(kick: Boolean) {
        rate = if (every >= 8) 5000L else if (motion.still && every > 1) 3000L else 1000L; rateAt = now(); if (kick) askedAt = now()
        val ask = LocationRequestCompat.Builder(rate).setQuality(LocationRequestCompat.QUALITY_HIGH_ACCURACY).setMinUpdateIntervalMillis(rate / 2).build()
        for (p in SOURCES) try {
            if (p !in lm.allProviders) continue
            val ear = ears.getOrPut(p) { LocationListenerCompat { l -> hear(p, l) } }
            if (kick) LocationManagerCompat.removeUpdates(lm, ear)
            LocationManagerCompat.requestLocationUpdates(lm, p, ask, ear, thread.looper)
        } catch (e: Exception) { Log.w(TAG, "$p: ${e.message}") }
        val off = !LocationManagerCompat.isLocationEnabled(lm)
        if (off && !dark) { warn(if (cfg?.lang == "es") "Enciende la ubicación del móvil" else "Turn on your phone's location", "double"); dark = true } else if (!off) dark = false
    }

    private fun hear(src: String, l: Location) {
        val age = (SystemClock.elapsedRealtimeNanos() - l.elapsedRealtimeNanos) / 1_000_000
        if (!on || age > 6000 || !l.hasAccuracy() || l.accuracy > 3000) return
        if (l.accuracy < 100) { realAt = now(); tries = 0 }
        if (!pick.take(src, l.accuracy, now())) return
        take(Fix(
            l.latitude, l.longitude, l.accuracy, System.currentTimeMillis() - age,
            if (l.hasAltitude()) l.altitude else null, if (l.hasVerticalAccuracy()) l.verticalAccuracyMeters else null,
            if (l.hasSpeed()) l.speed else null, if (l.hasBearing()) l.bearing else null, motion.hPa, motion.still,
            if (Build.VERSION.SDK_INT >= 31) l.isMock else @Suppress("DEPRECATION") l.isFromMockProvider,
        ), true)
    }

    private fun take(f: Fix, fresh: Boolean) {
        val t = now(); heardAt = t; last = f; ear?.invoke(f)
        if (!fresh || t - boxedAt >= every * 1000L - 350) { boxedAt = t; box.add(f) }
    }

    /* ---------- the server ---------- */

    private fun post() {
        val c = cfg ?: return; busy = true; val l = box.peek(100); val shift = clock.shift; val seen = told
        net.execute {
            var code = 0; var body: JSONObject? = null; val sent = System.currentTimeMillis()
            try {
                val u = URL(c.url).openConnection() as HttpURLConnection
                try {
                    u.requestMethod = "POST"; u.doOutput = true; u.connectTimeout = 7000; u.readTimeout = 9000
                    u.setRequestProperty("content-type", "application/json"); u.setRequestProperty("x-track", c.key); u.setRequestProperty("x-heard", seen.toString())
                    val out = JSONArray().apply { for (f in l) put(f.json(shift)) }.toString().toByteArray(); u.setFixedLengthStreamingMode(out.size)
                    u.outputStream.use { it.write(out) }; code = u.responseCode
                    val x = (if (code < 400) u.inputStream else u.errorStream)?.use { it.readBytes().decodeToString() }.orEmpty(); if (code == 200) body = JSONObject(x)
                } finally { if (code == 0) u.disconnect() }
            } catch (e: Exception) { Log.i(TAG, "post: ${e.message}") }
            val got = System.currentTimeMillis(); h.post { busy = false; if (on && cfg?.key == c.key) answer(code, body, l.size, sent, got) }
        }
    }

    private fun answer(code: Int, b: JSONObject?, n: Int, sent: Long, got: Long) {
        if (code in listOf(401, 403, 404)) { finish(); return }
        if (b == null) { fails++; if (code in 400..499 && code != 408 && code != 429) box.drop(n); postAt = now() + (1000 * min(6.0, 1.6.pow(fails))).toLong(); return }
        fails = 0; box.drop(n); if (b.has("now")) clock.answer(sent, got, b.getLong("now"))
        if (!b.optBoolean("on")) { finish(); return }
        every = b.optInt("every", 3).coerceIn(1, 30); if (b.has("note")) say(b.getString("note"))
        b.optJSONArray("say")?.let { l -> for (i in 0 until l.length()) l.getJSONObject(i).let { s -> if (s.getLong("n") > told) { told = s.getLong("n"); if (!visible) warn(s.getString("x"), s.optString("hap")) } } }
        // On screen, the app has its own live connection: this one only makes sure nothing is missing.
        postAt = now() + if (box.size > 0) 0L else if (visible && every > 1) 8000L else maxOf(every, 2) * 1000L - 200
    }

    private fun warn(x: String, hap: String) {
        val c = cfg ?: return; if (hap.isNotEmpty()) buzz(this, hap)
        if (c.voice) (voice ?: Voice(this).also { voice = it }).say(x, c.lang); say(x)
    }

    private fun say(x: String) { val c = cfg ?: return; if (x == note || dark) return; note = x; runCatching { Notes.update(this, c, x) } }

    /** Puts the notification back, for when permission for it comes after the match has started. */
    internal fun show() { h.post { val c = cfg; if (on && c != null) runCatching { Notes.update(this, c, note.ifEmpty { c.text }) } } }

    private fun finish() { Config.clear(this); quiet(); ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE); stopSelf() }
    private fun quiet() { on = false; h.removeCallbacks(beat); for (e in ears.values) runCatching { LocationManagerCompat.removeUpdates(lm, e) }; motion.stop(); if (lock.isHeld) lock.release(); if (live === this) live = null }

    private val gpsSwitch = object : BroadcastReceiver() { override fun onReceive(c: Context?, i: Intent?) { h.post { if (on) { tries = 0; listen(true) } } } }
    private val online = object : ConnectivityManager.NetworkCallback() { override fun onAvailable(n: Network) { if (on) { fails = 0; postAt = 0 } } }

    override fun onDestroy() {
        runCatching { unregisterReceiver(gpsSwitch) }; runCatching { (getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager).unregisterNetworkCallback(online) }
        h.post { quiet(); thread.quitSafely() }; net.shutdown(); voice?.close(); super.onDestroy()
    }

    companion object {
        private const val TAG = "SigiloTracker"
        /** silence that means something is wrong, and how long a resting phone's last position is trusted */
        private const val QUIET = 12_000L
        private const val REST = 20 * 60_000L
        internal val SOURCES = listOf(LocationManager.GPS_PROVIDER, "fused", LocationManager.NETWORK_PROVIDER)
        private fun now() = SystemClock.elapsedRealtime()

        /** the running service, the app's ear while it is alive, and whether it is on screen */
        @Volatile internal var live: TrackService? = null
        @Volatile internal var ear: ((Fix) -> Unit)? = null
        @Volatile internal var visible = false

        internal fun allowed(ctx: Context): Boolean = has(ctx, Manifest.permission.ACCESS_FINE_LOCATION) || has(ctx, Manifest.permission.ACCESS_COARSE_LOCATION)
        internal fun has(ctx: Context, p: String): Boolean = ContextCompat.checkSelfPermission(ctx, p) == PackageManager.PERMISSION_GRANTED
        /** One that is still starting finds nothing to do and leaves by itself. */
        internal fun stop(ctx: Context) { Config.clear(ctx); live?.let { s -> s.h.post { s.finish() } } }
    }
}
