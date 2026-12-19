package gh.voicefinance.app

import android.util.Log

/**
 * The USSD engine's diagnostic log: tag "VF-USSD" (`adb logcat -s VF-USSD`). Debug builds only;
 * release builds log nothing. Never pass text typed into a box, and nothing from a PIN screen
 * except the fact that it was reached.
 */
object UssdLog {
    const val TAG = "VF-USSD"

    @JvmStatic
    fun i(area: String, message: String) {
        if (BuildConfig.DEBUG) Log.i(TAG, "$area: $message")
    }

    @JvmStatic
    fun w(area: String, message: String, error: Throwable?) {
        if (BuildConfig.DEBUG) Log.w(TAG, "$area: $message", error)
    }
}
