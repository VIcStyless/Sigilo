package io.github.vicstyless.sigilo.tracker

import android.content.Context
import android.content.SharedPreferences
import androidx.core.content.edit

/** What the service needs to go on by itself if Android closes the app. */
internal data class Config(val url: String, val key: String, val title: String, val text: String, val channel: String, val lang: String, val voice: Boolean) {
    fun save(ctx: Context) = prefs(ctx).edit(commit = true) { putString("url", url); putString("key", key); putString("title", title); putString("text", text); putString("channel", channel); putString("lang", lang); putBoolean("voice", voice) }

    companion object {
        fun prefs(ctx: Context): SharedPreferences = ctx.getSharedPreferences("sigilo.tracker", Context.MODE_PRIVATE)
        fun load(ctx: Context): Config? = prefs(ctx).run { val key = getString("key", null); if (key.isNullOrEmpty()) null else Config(getString("url", "")!!, key, getString("title", "Sigilo")!!, getString("text", "")!!, getString("channel", "Sigilo")!!, getString("lang", "es")!!, getBoolean("voice", false)) }
        fun clear(ctx: Context) = prefs(ctx).edit(commit = true) { remove("key") }
    }
}
