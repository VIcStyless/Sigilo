package io.github.vicstyless.sigilo.tracker

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.os.Build
import android.os.Bundle
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import androidx.core.app.NotificationCompat
import java.util.Locale

/** Everything the phone puts in the notification bar. */
internal object Notes {
    const val MATCH = 41
    private const val BACK = 42
    private const val ALERTS = "alerts"
    private const val LIVE = "match"
    private const val LIME = 0xFFC6FF3D.toInt()

    private fun manager(ctx: Context) = ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager

    private fun open(ctx: Context): PendingIntent? {
        val i = ctx.packageManager.getLaunchIntentForPackage(ctx.packageName)?.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP) ?: return null
        return PendingIntent.getActivity(ctx, 0, i, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    }

    private fun base(ctx: Context, channel: String, title: String, text: String) = NotificationCompat.Builder(ctx, channel)
        .setSmallIcon(R.drawable.ic_sigilo).setColor(LIME).setContentTitle(title).setContentText(text).setContentIntent(open(ctx))

    /** The quiet one that stays during a match. It says how long is left, so it is worth having on the lock screen. */
    fun live(ctx: Context, c: Config, text: String) = run {
        manager(ctx).createNotificationChannel(NotificationChannel(LIVE, c.channel, NotificationManager.IMPORTANCE_LOW).apply { setShowBadge(false) })
        base(ctx, LIVE, c.title, text).setOngoing(true).setOnlyAlertOnce(true).setShowWhen(false).setSilent(true)
            .setCategory(NotificationCompat.CATEGORY_NAVIGATION).setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE).build()
    }

    fun update(ctx: Context, c: Config, text: String) = manager(ctx).notify(MATCH, live(ctx, c, text))

    fun alert(ctx: Context, id: Int, title: String, text: String) {
        val es = Locale.getDefault().language == "es"
        manager(ctx).createNotificationChannel(NotificationChannel(ALERTS, if (es) "Mensajes y avisos" else "Messages and alerts", NotificationManager.IMPORTANCE_HIGH))
        manager(ctx).notify(id, base(ctx, ALERTS, title, text).setAutoCancel(true).setStyle(NotificationCompat.BigTextStyle().bigText(text)).setPriority(NotificationCompat.PRIORITY_HIGH).build())
    }

    /** Android closed the app in the middle of a match and does not let it start again on its own. */
    fun comeBack(ctx: Context, c: Config) = alert(ctx, BACK, c.title, if (c.lang == "es") "La partida sigue. Toca para volver a ella." else "The match is still on. Tap to return to it.")
    fun clearBack(ctx: Context) = manager(ctx).cancel(BACK)
    /** The app is open: what was in the bar is already in sight. */
    fun clearAlerts(ctx: Context) { runCatching { for (n in manager(ctx).activeNotifications) if (n.notification.channelId == ALERTS) manager(ctx).cancel(n.id) } }
    fun allowed(ctx: Context): Boolean = manager(ctx).areNotificationsEnabled()
}

/** Reads warnings aloud, lowering the music for a moment. */
internal class Voice(context: Context) : TextToSpeech.OnInitListener {
    private val ctx = context.applicationContext
    private val am = ctx.getSystemService(Context.AUDIO_SERVICE) as AudioManager
    private val look = AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ASSISTANCE_NAVIGATION_GUIDANCE).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build()
    private val focus = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK).setAudioAttributes(look).build()
    private var tts: TextToSpeech? = null
    private var ready = false
    private val wait = ArrayDeque<Pair<String, String>>()
    private var n = 0

    @Synchronized fun say(text: String, lang: String) {
        val t = tts ?: TextToSpeech(ctx, this).also { tts = it }
        if (!ready) { wait.addLast(text to lang); while (wait.size > 4) wait.removeFirst(); return }
        val l = if (lang == "es") Locale.forLanguageTag("es-ES") else Locale.UK
        if (t.isLanguageAvailable(l) >= TextToSpeech.LANG_AVAILABLE) t.language = l
        am.requestAudioFocus(focus); t.speak(text, TextToSpeech.QUEUE_ADD, Bundle(), "s${n++}")
    }

    @Synchronized override fun onInit(status: Int) {
        if (status != TextToSpeech.SUCCESS) { tts = null; wait.clear(); return }
        tts?.apply {
            setAudioAttributes(look); setSpeechRate(1.08f)
            setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                override fun onStart(id: String?) {}
                override fun onDone(id: String?) { rest() }
                @Deprecated("Deprecated in Java") override fun onError(id: String?) { rest() }
                override fun onError(id: String?, code: Int) { rest() }
            })
        }
        ready = true; while (wait.isNotEmpty()) wait.removeFirst().let { say(it.first, it.second) }
    }

    private fun rest() { if (tts?.isSpeaking != true) am.abandonAudioFocusRequest(focus) }
    @Synchronized fun hush() { wait.clear(); tts?.stop(); am.abandonAudioFocusRequest(focus) }
    @Synchronized fun close() { wait.clear(); ready = false; tts?.shutdown(); tts = null; am.abandonAudioFocusRequest(focus) }
}

/** The same patterns the app uses while it is on screen. */
internal fun buzz(ctx: Context, kind: String) {
    val v = if (Build.VERSION.SDK_INT >= 31) (ctx.getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as VibratorManager).defaultVibrator else @Suppress("DEPRECATION") (ctx.getSystemService(Context.VIBRATOR_SERVICE) as Vibrator)
    val p = when (kind) { "light" -> longArrayOf(0, 30); "heavy" -> longArrayOf(0, 90); "double" -> longArrayOf(0, 120, 120, 120); "long" -> longArrayOf(0, 400); "alarm" -> longArrayOf(0, 220, 120, 220, 120, 420); else -> return }
    @Suppress("DEPRECATION") v.vibrate(VibrationEffect.createWaveform(p, -1), AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build())
}
