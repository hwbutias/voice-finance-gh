package gh.voicefinance.app.sms

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject

/**
 * Wallet linking from the networks' own MoMo transaction messages (amount, who, transaction ID,
 * new balance), read on the phone only after the person turns it on in the app.
 *
 * - Only messages from a MoMo sender are ever taken ([isMomoSender]); every other SMS is ignored
 *   and never leaves Android.
 * - A message that mentions a PIN, an OTP or a verification code is dropped too, even from a MoMo
 *   sender ([hasSecret]): those are never forwarded, stored or logged.
 * - Nothing is parsed or guessed here: the app reads the labelled fields.
 */
object MomoSms {
    /**
     * MoMo senders, compared without spaces, dashes or case. These are the names the networks'
     * money services are known to send from; ONE place to correct them once read off a real phone.
     */
    val SENDERS = setOf(
        "mobilemoney", // MTN MoMo
        "mtnmomo",
        "telecelcash", // Telecel Cash (formerly Vodafone Cash)
        "tcash",
        "vodafonecash",
        "atmoney", // AT Money (formerly AirtelTigo Money)
        "airteltigomoney",
    )

    fun normal(sender: String?): String = (sender ?: "").lowercase().replace(Regex("[^a-z0-9]"), "")

    fun isMomoSender(sender: String?): Boolean = normal(sender) in SENDERS

    private val SECRET = Regex("""\b(pin|otp|one[- ]?time|verification code|security code|passcode)\b""", RegexOption.IGNORE_CASE)

    /**
     * A safety line such as "Never share your PIN or OTP with anyone" or "MTN will never ask for
     * your PIN": the networks add these to ordinary transaction messages. Such a sentence holds no
     * code; it is cut off here, on the phone, before anything else is checked or sent.
     */
    private val WARNING = Regex(
        """[^.!\n]*\b(?:never|not|don'?t|dont|n't)\b[^.!\n]{0,40}\b(?:share|give|disclose|tell|reveal|send|ask|request)\b[^.!\n]*\b(?:pin|otp|code|password|passcode)\b[^.!\n]*[.!]?""",
        RegexOption.IGNORE_CASE,
    )

    // A sentence with 4 or more digits in a row may hold a code: it is never cut off.
    fun withoutWarnings(body: String): String =
        WARNING.replace(body) { m -> if (Regex("""\d{4,}""").containsMatchIn(m.value)) m.value else " " }.replace(Regex("""\s+"""), " ").trim()

    /** After the safety lines are cut off, any mention of a PIN, OTP or code drops the message. */
    private val CODE = Regex("""\bcode\b[^.\d]{0,15}\d{4,8}\b|\b\d{4,8}\b[^.\d]{0,15}\bcode\b""", RegexOption.IGNORE_CASE)

    fun hasSecret(body: String): Boolean = withoutWarnings(body).let { SECRET.containsMatchIn(it) || CODE.containsMatchIn(it) }

    /** True for a message the app may receive: a MoMo sender, and nothing secret in it. */
    fun allowed(sender: String?, body: String?): Boolean =
        body != null && body.isNotBlank() && body.length <= 2000 && isMomoSender(sender) && !hasSecret(body) && withoutWarnings(body).isNotBlank()

    /**
     * What may leave the phone for a message [allowed] accepted: the text without its safety lines,
     * or null when nothing is left.
     */
    fun cleaned(sender: String?, body: String?): String? =
        if (allowed(sender, body)) withoutWarnings(body!!).takeIf { it.isNotBlank() } else null

    /**
     * A message whose text reads like a mobile money transaction (cedis, a balance and a
     * transaction ID) from a sender NOT on the list: only its sender NAME is shown in the app, so
     * the list can be corrected. The text itself never leaves the phone.
     */
    fun looksLikeMomo(body: String?): Boolean {
        val b = body ?: return false
        return Regex("""\b(?:GHS|GH¢|GH₵|GHC)\s?\d""", RegexOption.IGNORE_CASE).containsMatchIn(b) &&
            Regex("""\bbal(?:ance)?\b""", RegexOption.IGNORE_CASE).containsMatchIn(b) &&
            Regex("""\b(?:transaction|trans\.?|txn|financial transaction)\s*id\b""", RegexOption.IGNORE_CASE).containsMatchIn(b)
    }

    // ---- On/off (the in-app switch) and messages waiting for the app ----

    private const val PREFS = "momo_sms"
    private const val ON = "on"
    private const val WAITING = "waiting"
    private const val MAX_WAITING = 50

    fun isOn(context: Context): Boolean = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getBoolean(ON, false)

    /** Off also forgets any waiting messages. */
    fun setOn(context: Context, on: Boolean) {
        val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putBoolean(ON, on)
        if (!on) prefs.remove(WAITING)
        prefs.apply()
    }

    /** A MoMo message that arrived while the app was closed: kept on the phone (at most 50) until it opens. */
    fun keep(context: Context, sender: String, body: String, at: Long) {
        val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val list = try { JSONArray(prefs.getString(WAITING, "[]")) } catch (e: Exception) { JSONArray() }
        list.put(JSONObject().put("sender", sender).put("body", body).put("at", at))
        while (list.length() > MAX_WAITING) list.remove(0)
        prefs.edit().putString(WAITING, list.toString()).apply()
    }

    /** The waiting messages, oldest first; handed over once, then removed from the phone. */
    fun takeWaiting(context: Context): List<Triple<String, String, Long>> {
        val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val list = try { JSONArray(prefs.getString(WAITING, "[]")) } catch (e: Exception) { JSONArray() }
        prefs.edit().remove(WAITING).apply()
        return (0 until list.length()).mapNotNull { i ->
            val o = list.optJSONObject(i) ?: return@mapNotNull null
            Triple(o.optString("sender"), o.optString("body"), o.optLong("at"))
        }
    }
}
