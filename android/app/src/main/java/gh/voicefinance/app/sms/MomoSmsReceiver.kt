package gh.voicefinance.app.sms

import android.content.BroadcastReceiver
import android.content.ContentResolver
import android.content.Context
import android.content.Intent
import android.provider.Telephony
import gh.voicefinance.app.UssdLog

/**
 * New SMS, only while the person has MoMo messages turned on in the app ([MomoSms.isOn]). A
 * message is passed on only if it's from a MoMo sender with nothing secret in it
 * ([MomoSms.allowed]): to the open app straight away, or kept on the phone until the app opens.
 * Anything else is ignored. Never logs a message's text.
 */
class MomoSmsReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != Telephony.Sms.Intents.SMS_RECEIVED_ACTION || !MomoSms.isOn(context)) return
        val parts = try { Telephony.Sms.Intents.getMessagesFromIntent(intent) } catch (e: Exception) { null } ?: return
        // One message can arrive in several parts: join them per sender.
        parts.groupBy { it.displayOriginatingAddress ?: it.originatingAddress }.forEach { (sender, pieces) ->
            val body = pieces.joinToString("") { it.displayMessageBody ?: it.messageBody ?: "" }
            val clean = MomoSms.cleaned(sender, body)
            if (sender == null || clean == null) return@forEach
            val at = pieces.first().timestampMillis
            val live = deliver
            if (live != null) live(sender, clean, at) else MomoSms.keep(context, sender, clean, at)
            UssdLog.i("MoMo SMS", "one message from a MoMo sender passed on")
        }
    }

    companion object {
        /** Set while the app's page is open: hands a message straight to it. */
        @Volatile
        var deliver: ((sender: String, body: String, at: Long) -> Unit)? = null

        /** The last 30 days of MoMo messages in the inbox (READ_SMS, asked for separately), newest first, at most 200. */
        /** What was found on the phone: counts and, at most 3, the names of unlisted senders (never texts). */
        class Found(val messages: List<Triple<String, String, Long>>, val fromMomo: Int, val withSecret: Int, val unlisted: List<String>)

        fun history(resolver: ContentResolver, now: Long = System.currentTimeMillis()): Found {
            val since = now - 30L * 24 * 60 * 60 * 1000
            val out = ArrayList<Triple<String, String, Long>>()
            var fromMomo = 0
            var withSecret = 0
            val unlisted = LinkedHashSet<String>()
            resolver.query(
                Telephony.Sms.Inbox.CONTENT_URI,
                arrayOf(Telephony.Sms.ADDRESS, Telephony.Sms.BODY, Telephony.Sms.DATE),
                "${Telephony.Sms.DATE} >= ?",
                arrayOf(since.toString()),
                "${Telephony.Sms.DATE} DESC",
            )?.use { c ->
                while (c.moveToNext() && out.size < 200) {
                    val sender = c.getString(0)
                    val body = c.getString(1)
                    if (MomoSms.isMomoSender(sender)) {
                        fromMomo++
                        val clean = MomoSms.cleaned(sender, body)
                        if (clean != null) out.add(Triple(sender, clean, c.getLong(2))) else if (body != null && MomoSms.hasSecret(body)) withSecret++
                    } else if (unlisted.size < 3 && sender != null && !sender.any { it.isDigit() } && MomoSms.looksLikeMomo(body)) {
                        unlisted.add(sender.take(20))
                    }
                }
            }
            return Found(out, fromMomo, withSecret, unlisted.toList())
        }
    }
}
