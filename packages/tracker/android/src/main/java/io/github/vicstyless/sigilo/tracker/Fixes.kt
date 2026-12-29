package io.github.vicstyless.sigilo.tracker

import org.json.JSONObject

/** A position as it travels to the server. `t` is this phone's clock; the difference with the server's is added on the way out. */
data class Fix(
    val lat: Double, val lng: Double, val acc: Float, val t: Long,
    val alt: Double? = null, val altAcc: Float? = null, val spd: Float? = null, val hdg: Float? = null,
    val baro: Float? = null, val still: Boolean = false, val mock: Boolean = false,
) {
    fun json(shift: Long = 0): JSONObject = JSONObject().apply {
        put("lat", lat); put("lng", lng); put("acc", acc.toDouble()); put("t", t + shift)
        // Android measures height from the ellipsoid, not from the sea. The server knows the difference in every place.
        if (alt != null) { put("alt", alt); put("ell", true) }
        if (altAcc != null) put("altAcc", altAcc.toDouble())
        if (spd != null) put("spd", spd.toDouble())
        if (hdg != null) put("hdg", hdg.toDouble())
        if (baro != null) put("baro", baro.toDouble())
        if (still) put("still", true)
        if (mock) put("mock", true)
    }
}

/**
 * A phone has several receivers that disagree by a few metres. This stays with one of them and only
 * changes when it goes quiet or another is clearly better, so a player standing still never jumps
 * between two places.
 */
class Chooser {
    private var src = ""
    private var at = 0L
    private var score = Float.MAX_VALUE

    fun take(from: String, acc: Float, now: Long): Boolean {
        val s = acc * when (from) { "fused" -> 0.9f; "network" -> 1.6f; else -> 1f }
        val ok = from == src || now - at > QUIET || s < score * 0.7f
        if (ok) { src = from; at = now; score = s }
        return ok
    }

    companion object { const val QUIET = 4000L }
}

/** Positions waiting for coverage. When there are too many, the oldest are thinned out instead of lost. */
class Outbox(private val cap: Int = 600) {
    private val l = ArrayList<Fix>()
    val size: Int get() = l.size

    fun add(f: Fix) {
        l.add(f)
        if (l.size > cap) { val half = l.size / 2; val keep = l.filterIndexed { i, _ -> i >= half || i % 2 == 0 }; l.clear(); l.addAll(keep) }
    }

    fun peek(max: Int): List<Fix> = l.take(max)
    fun drop(n: Int) { l.subList(0, minOf(n, l.size)).clear() }
    fun clear() = l.clear()
}

/** Difference between the server's clock and this one, measured with the quickest answers. */
class ServerClock {
    var shift = 0L; private set
    private var best = Long.MAX_VALUE

    fun answer(sent: Long, got: Long, server: Long) {
        val trip = got - sent
        if (trip < 0 || (trip > 400 && trip > best * 3 / 2)) return
        best = if (trip < best) trip else best + (trip - best) / 8 + 5
        shift = server + trip / 2 - got
    }
}
