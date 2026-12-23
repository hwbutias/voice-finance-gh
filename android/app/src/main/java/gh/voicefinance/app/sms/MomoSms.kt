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

    fun hasSecret(body: String): Boolean = SECRET.containsMatchIn(body)

    /** True for a message the app may receive: a MoMo sender, and nothing secret in it. */
    fun allowed(sender: String?, body: String?): Boolean =
        body != null && body.isNotBlank() && body.length <= 2000 && isMomoSender(sender) && !hasSecret(body)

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
