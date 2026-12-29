package io.github.vicstyless.sigilo.tracker

import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.ComponentName
import android.content.Context
import androidx.core.content.edit
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import kotlin.concurrent.thread

/**
 * Messages and friend requests with the app closed. Every quarter of an hour, the shortest that Android
 * allows, it asks Sigilo's own server: no Google or anybody else in the middle.
 */
class InboxJob : JobService() {
    override fun onStartJob(p: JobParameters): Boolean {
        if (TrackService.visible) return false
        thread { val again = runCatching { check(this) }.isFailure; jobFinished(p, again) }; return true
    }

    override fun onStopJob(p: JobParameters): Boolean = true

    companion object {
        private const val ID = 7

        fun set(ctx: Context, url: String, tok: String) {
            val s = ctx.getSystemService(Context.JOB_SCHEDULER_SERVICE) as JobScheduler; Config.prefs(ctx).edit { putString("inbox.url", url); putString("inbox.tok", tok) }
            if (tok.isEmpty()) { s.cancel(ID); return }; if (s.getPendingJob(ID) != null) return
            s.schedule(JobInfo.Builder(ID, ComponentName(ctx, InboxJob::class.java)).setPeriodic(15 * 60_000L).setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setPersisted(true).build())
        }

        /** Also used by the app itself while it is alive in the background, so nothing is announced twice. */
        fun show(ctx: Context, key: String, id: String, title: String, text: String) { val p = Config.prefs(ctx); val old = p.getStringSet("inbox.seen", emptySet())!!; if (key in old) return; p.edit { putStringSet("inbox.seen", old + key) }; Notes.alert(ctx, id.hashCode(), title, text) }

        fun check(ctx: Context) {
            val p = Config.prefs(ctx); val url = p.getString("inbox.url", "").orEmpty(); val tok = p.getString("inbox.tok", "").orEmpty(); if (tok.isEmpty()) return
            val u = URL(url).openConnection() as HttpURLConnection; u.connectTimeout = 10_000; u.readTimeout = 10_000; u.setRequestProperty("authorization", "Bearer $tok")
            try {
                if (u.responseCode == 401) { set(ctx, "", ""); return }; if (u.responseCode != 200) return
                val l = JSONObject(u.inputStream.use { it.readBytes().decodeToString() }).getJSONArray("items"); val old = p.getStringSet("inbox.seen", emptySet())!!; val seen = HashSet<String>()
                for (i in 0 until l.length()) l.getJSONObject(i).let { x -> val k = x.getString("key"); seen.add(k); if (k !in old) Notes.alert(ctx, x.getString("id").hashCode(), x.getString("title"), x.getString("text")) }
                p.edit { putStringSet("inbox.seen", seen) }
            } finally { u.disconnect() }
        }
    }
}
