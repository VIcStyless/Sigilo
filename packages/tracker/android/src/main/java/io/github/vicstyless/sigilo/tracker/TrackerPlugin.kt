package io.github.vicstyless.sigilo.tracker

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.location.Location
import android.location.LocationManager
import android.net.Uri
import android.os.Build
import android.os.CancellationSignal
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.os.SystemClock
import android.provider.Settings
import android.view.WindowManager
import androidx.core.content.ContextCompat
import androidx.core.location.LocationManagerCompat
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.PermissionState
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback

/** The bridge with the app. The same names and answers as `TrackerPlugin` in src/lib/native.ts. */
@CapacitorPlugin(
    name = "Tracker",
    permissions = [
        Permission(alias = "location", strings = [Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION]),
        Permission(alias = "notify", strings = [Manifest.permission.POST_NOTIFICATIONS]),
    ],
)
class TrackerPlugin : Plugin() {
    private lateinit var voice: Voice
    private lateinit var compass: Compass

    override fun load() {
        voice = Voice(context)
        compass = Compass(context) { h, pitch, roll, acc, m -> notifyListeners("heading", JSObject().put("h", h.toDouble()).put("pitch", pitch.toDouble()).put("roll", roll.toDouble()).put("acc", acc.toDouble()).put("m", JSArray().apply { for (x in m) put(x.toDouble()) })) }
        TrackService.ear = { f -> compass.place(f.lat, f.lng, f.alt ?: 0.0); notifyListeners("fix", JSObject(f.json().toString())) }
    }

    override fun handleOnResume() { TrackService.visible = true; compass.sleep(false); Notes.clearAlerts(context) }
    override fun handleOnPause() { TrackService.visible = false; compass.sleep(true) }
    override fun handleOnDestroy() { TrackService.ear = null; TrackService.visible = false; compass.sleep(true); voice.close() }

    /* ---------- positions ---------- */

    @PluginMethod
    fun start(call: PluginCall) { if (perm() == "prompt") requestPermissionForAlias("location", call, "startAsked") else begin(call) }

    @PermissionCallback
    private fun startAsked(call: PluginCall) = begin(call)

    private fun begin(call: PluginCall) {
        if (!TrackService.allowed(context)) { call.reject("denied"); return }
        val key = call.getString("key").orEmpty(); if (key.isEmpty()) { call.reject("key"); return }
        Config(call.getString("url").orEmpty(), key, call.getString("title") ?: "Sigilo", call.getString("text").orEmpty(), call.getString("channel") ?: "Sigilo", call.getString("lang") ?: "es", call.getBoolean("voice") == true).save(context)
        try { ContextCompat.startForegroundService(context, Intent(context, TrackService::class.java)) } catch (e: Exception) { call.reject("background", e); return }
        call.resolve(JSObject().put("precise", perm() == "granted"))
    }

    @PluginMethod
    fun stop(call: PluginCall) { TrackService.stop(context); call.resolve() }

    /** One position now, outside a match: a recent one if there is, or the best that the receivers give in a few seconds. */
    @PluginMethod
    fun here(call: PluginCall) { if (perm() == "prompt") requestPermissionForAlias("location", call, "hereAsked") else place(call) }

    @PermissionCallback
    private fun hereAsked(call: PluginCall) = place(call)

    @SuppressLint("MissingPermission")
    private fun place(call: PluginCall) {
        if (!TrackService.allowed(context)) { call.reject("denied"); return }
        val lm = context.getSystemService(Context.LOCATION_SERVICE) as LocationManager; val from = TrackService.SOURCES.filter { it in lm.allProviders && lm.isProviderEnabled(it) }
        if (from.isEmpty()) { call.reject("off"); return }
        val h = Handler(Looper.getMainLooper()); var best: Location? = null; var left = from.size; var over = false
        fun end() { if (over) return; over = true; val l = best; if (l == null) call.reject("off") else call.resolve(JSObject().put("lat", l.latitude).put("lng", l.longitude).put("acc", l.accuracy.toDouble())) }
        fun take(l: Location?) { if (l != null && l.accuracy < (best?.accuracy ?: Float.MAX_VALUE)) best = l }
        for (p in from) runCatching { lm.getLastKnownLocation(p) }.getOrNull()?.let { if (SystemClock.elapsedRealtimeNanos() - it.elapsedRealtimeNanos < 20_000_000_000 && it.accuracy < 60) take(it) }
        if (best != null) { end(); return }
        for (p in from) runCatching { LocationManagerCompat.getCurrentLocation(lm, p, null as CancellationSignal?, ContextCompat.getMainExecutor(context)) { l -> take(l); if (--left == 0 || (l != null && l.accuracy < 30)) end() } }.onFailure { if (--left == 0) end() }
        h.postDelayed({ end() }, 12_000)
    }

    /* ---------- permissions ---------- */

    private fun perm(): String = when {
        TrackService.has(context, Manifest.permission.ACCESS_FINE_LOCATION) -> "granted"
        TrackService.has(context, Manifest.permission.ACCESS_COARSE_LOCATION) -> "coarse"
        getPermissionState("location") == PermissionState.DENIED -> "denied"
        else -> "prompt"
    }

    @PluginMethod
    fun status(call: PluginCall) {
        val pm = context.getSystemService(Context.POWER_SERVICE) as PowerManager
        call.resolve(JSObject().put("on", TrackService.live != null).put("perm", perm())
            // Plain Android respects a service like ours. These makers close it anyway unless the owner lifts the limit.
            .put("battery", !HARSH.containsMatchIn(Build.MANUFACTURER) || pm.isIgnoringBatteryOptimizations(context.packageName))
            .put("gps", LocationManagerCompat.isLocationEnabled(context.getSystemService(Context.LOCATION_SERVICE) as LocationManager)).put("baro", Motion.hasBarometer(context)).put("notify", Notes.allowed(context)))
    }

    @PluginMethod
    fun ask(call: PluginCall) {
        when (call.getString("what")) {
            "location" -> if (perm() == "denied") { details(); done(call) } else requestPermissionForAlias("location", call, "asked")
            "notify" -> if (Build.VERSION.SDK_INT >= 33 && getPermissionState("notify") != PermissionState.DENIED) requestPermissionForAlias("notify", call, "asked") else { go(Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName)); done(call) }
            "settings" -> { go(Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS)); done(call) }
            else -> { details(); done(call) }
        }
    }

    @PermissionCallback
    private fun asked(call: PluginCall) { TrackService.live?.show(); done(call) }
    private fun done(call: PluginCall) = call.resolve(JSObject().put("perm", perm()))
    private fun details() = go(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", context.packageName, null)))
    private fun go(i: Intent) { runCatching { activity.startActivity(i) } }

    /* ---------- the rest of the phone ---------- */

    @PluginMethod
    fun heading(call: PluginCall) { compass.use(call.getBoolean("on") == true); call.resolve() }

    @PluginMethod
    fun speak(call: PluginCall) { voice.say(call.getString("text").orEmpty(), call.getString("lang") ?: "es"); call.resolve() }

    @PluginMethod
    fun hush(call: PluginCall) { voice.hush(); call.resolve() }

    @PluginMethod
    fun note(call: PluginCall) { InboxJob.show(context, call.getString("key").orEmpty(), call.getString("id").orEmpty(), call.getString("title").orEmpty(), call.getString("text").orEmpty()); call.resolve() }

    @PluginMethod
    fun awake(call: PluginCall) {
        val on = call.getBoolean("on") == true
        activity.runOnUiThread { if (on) activity.window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON) else activity.window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON); call.resolve() }
    }

    @PluginMethod
    fun inbox(call: PluginCall) { InboxJob.set(context, call.getString("url").orEmpty(), call.getString("tok").orEmpty()); call.resolve() }

    private companion object { val HARSH = Regex("xiaomi|redmi|poco|huawei|honor|oppo|vivo|realme|oneplus|samsung|meizu|asus|tecno|infinix|itel|ulefone|blackview|wiko", RegexOption.IGNORE_CASE) }
}
