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
            if (sender == null || !MomoSms.allowed(sender, body)) return@forEach
            val at = pieces.first().timestampMillis
            val live = deliver
            if (live != null) live(sender, body, at) else MomoSms.keep(context, sender, body, at)
            UssdLog.i("MoMo SMS", "one message from a MoMo sender passed on")
        }
    }

    companion object {
        /** Set while the app's page is open: hands a message straight to it. */
        @Volatile
        var deliver: ((sender: String, body: String, at: Long) -> Unit)? = null

        /** The last 30 days of MoMo messages in the inbox (READ_SMS, asked for separately), newest first, at most 200. */
        fun history(resolver: ContentResolver, now: Long = System.currentTimeMillis()): List<Triple<String, String, Long>> {
            val since = now - 30L * 24 * 60 * 60 * 1000
            val out = ArrayList<Triple<String, String, Long>>()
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
                    if (MomoSms.allowed(sender, body)) out.add(Triple(sender, body, c.getLong(2)))
                }
            }
            return out
        }
    }
}
