package gh.voicefinance.app.sms

import android.app.Activity
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.Build
import com.google.android.gms.auth.api.phone.SmsRetriever
import com.google.android.gms.common.api.CommonStatusCodes
import com.google.android.gms.common.api.Status
import gh.voicefinance.app.UssdLog

/**
 * Google's SMS consent screen for our sign-in code. While the sign-in page waits, the next SMS that
 * arrives makes Android ask "Allow Voice Finance to read this message?". Only if the person taps
 * Allow is that one message handed over, and only our own code is taken from it ([SmsCode]).
 * No SMS permission, nothing read in the background, nothing kept.
 */
class SmsConsent(private val activity: Activity, private val host: String?, private val done: (id: String, code: String?) -> Unit) {
    private var waitingId: String? = null
    private var registered = false

    private val receiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            if (intent.action != SmsRetriever.SMS_RETRIEVED_ACTION) return
            val id = waitingId ?: return
            @Suppress("DEPRECATION")
            val status = intent.extras?.get(SmsRetriever.EXTRA_STATUS) as? Status
            when (status?.statusCode) {
                CommonStatusCodes.SUCCESS -> {
                    @Suppress("DEPRECATION")
                    val consent = intent.extras?.getParcelable<Intent>(SmsRetriever.EXTRA_CONSENT_INTENT)
                    // Only Google Play services' own consent screen is ever opened from this extra.
                    val target = consent?.resolveActivity(activity.packageManager)
                    if (consent == null || target == null || target.packageName != "com.google.android.gms") {
                        finish(id, null, "consent screen not from Google Play services")
                        return
                    }
                    consent.flags = consent.flags and (Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION).inv()
                    try {
                        @Suppress("DEPRECATION")
                        activity.startActivityForResult(consent, REQUEST)
                    } catch (e: Exception) {
                        finish(id, null, "could not open the consent screen")
                    }
                }
                else -> finish(id, null, "no SMS within 5 minutes")
            }
        }
    }

    /** Starts waiting for the next SMS (Google stops after 5 minutes). */
    fun start(id: String) {
        waitingId?.let { done(it, null) }
        waitingId = id
        if (!registered) {
            val filter = IntentFilter(SmsRetriever.SMS_RETRIEVED_ACTION)
            if (Build.VERSION.SDK_INT >= 33) {
                activity.registerReceiver(receiver, filter, SmsRetriever.SEND_PERMISSION, null, Context.RECEIVER_EXPORTED)
            } else {
                activity.registerReceiver(receiver, filter, SmsRetriever.SEND_PERMISSION, null)
            }
            registered = true
        }
        SmsRetriever.getClient(activity).startSmsUserConsent(null)
            .addOnSuccessListener { UssdLog.i("SmsConsent", "waiting for the sign-in SMS") }
            .addOnFailureListener { e -> finish(id, null, "Google Play services unavailable (${e.javaClass.simpleName})") }
    }

    /** The page stopped waiting (code typed, step left). */
    fun stop() {
        waitingId = null
        unregister()
    }

    /** From onActivityResult. Returns true when the result was ours. */
    fun onResult(requestCode: Int, resultCode: Int, data: Intent?): Boolean {
        if (requestCode != REQUEST) return false
        val id = waitingId ?: return true
        if (resultCode != Activity.RESULT_OK) {
            finish(id, null, "person chose not to share the SMS")
            return true
        }
        val code = SmsCode.extract(data?.getStringExtra(SmsRetriever.EXTRA_SMS_MESSAGE), host)
        finish(id, code, if (code == null) "shared SMS was not our sign-in code" else "sign-in code filled")
        return true
    }

    fun release() = unregister()

    private fun finish(id: String, code: String?, why: String) {
        UssdLog.i("SmsConsent", why) // never the message or the code
        if (waitingId == id) waitingId = null
        unregister()
        done(id, code)
    }

    private fun unregister() {
        if (!registered) return
        try {
            activity.unregisterReceiver(receiver)
        } catch (_: IllegalArgumentException) {
        }
        registered = false
    }

    companion object {
        const val REQUEST = 4207
    }
}
