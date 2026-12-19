package gh.voicefinance.app

import android.Manifest
import android.annotation.SuppressLint
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Bundle
import android.telecom.PhoneAccountHandle
import android.telecom.TelecomManager

/** A SIM the person can pick for MTN MoMo (one call-capable phone account). */
data class SimOption(val handle: PhoneAccountHandle, val label: String)

sealed class DialResult {
    /** Handed to the system: the USSD screen opens without tapping Call. */
    data class Dialing(val uri: Uri, val sim: String) : DialResult()
    /** Several SIMs and none saved: ask, then [UssdLauncher.saveMtnSim] and dial again. */
    data class NeedsSimChoice(val options: List<SimOption>) : DialResult()
    data class Failed(val reason: String) : DialResult()
}

/**
 * Dials a USSD code directly: ACTION_CALL, or TelecomManager.placeCall on the saved MTN SIM.
 * Never ACTION_DIAL (that only opens the keypad) and never the dialer's screen. The caller has
 * CALL_PHONE already; READ_PHONE_STATE is optional (without it the phone's default SIM dials).
 */
class UssdLauncher(private val context: Context) {

    private val telecom: TelecomManager = context.getSystemService(TelecomManager::class.java)
    private val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    fun dial(code: String): DialResult {
        if (!VALID.matches(code)) return DialResult.Failed("not a USSD code").also { UssdLog.w(AREA, it.reason, null) }
        if (!context.packageManager.hasSystemFeature(PackageManager.FEATURE_TELEPHONY)) {
            return DialResult.Failed("this device has no telephony").also { UssdLog.w(AREA, it.reason, null) }
        }
        val sims = simOptions()
        val chosen: SimOption? = when {
            sims.size <= 1 -> null // one SIM, or the SIM list isn't allowed: the default SIM dials
            else -> savedMtnSim(sims) ?: return DialResult.NeedsSimChoice(sims).also {
                UssdLog.i(AREA, "${sims.size} SIMs and none saved: asking which is MTN")
            }
        }
        val uri = ussdUri(code)
        return try {
            if (chosen == null) {
                UssdLog.i(AREA, "placing $code via ACTION_CALL uri=$uri sim=default")
                context.startActivity(Intent(Intent.ACTION_CALL, uri).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            } else {
                UssdLog.i(AREA, "placing $code via TelecomManager.placeCall uri=$uri sim=${chosen.label}")
                placeCall(uri, chosen.handle)
            }
            DialResult.Dialing(uri, chosen?.label ?: "default")
        } catch (e: SecurityException) {
            UssdLog.w(AREA, "call refused", e)
            DialResult.Failed("the phone refused the call")
        } catch (e: RuntimeException) {
            UssdLog.w(AREA, "call failed", e)
            DialResult.Failed("could not place the call")
        }
    }

    /** Call-capable SIMs with the phone's own labels; empty without READ_PHONE_STATE. */
    @SuppressLint("MissingPermission")
    fun simOptions(): List<SimOption> {
        if (context.checkSelfPermission(Manifest.permission.READ_PHONE_STATE) != PackageManager.PERMISSION_GRANTED) return emptyList()
        return try {
            telecom.callCapablePhoneAccounts.map { handle ->
                SimOption(handle, telecom.getPhoneAccount(handle)?.label?.toString()?.takeIf { it.isNotBlank() } ?: "SIM ${handle.id}")
            }
        } catch (e: SecurityException) {
            UssdLog.w(AREA, "cannot list SIMs", e)
            emptyList()
        }
    }

    fun saveMtnSim(handle: PhoneAccountHandle) {
        prefs.edit().putString(KEY_COMPONENT, handle.componentName.flattenToString()).putString(KEY_ID, handle.id).apply()
        UssdLog.i(AREA, "saved the MTN SIM")
    }

    fun clearMtnSim() {
        prefs.edit().remove(KEY_COMPONENT).remove(KEY_ID).apply()
    }

    private fun savedMtnSim(options: List<SimOption>): SimOption? {
        val component = prefs.getString(KEY_COMPONENT, null)?.let(ComponentName::unflattenFromString) ?: return null
        val id = prefs.getString(KEY_ID, null) ?: return null
        // A removed or swapped SIM no longer matches: ask again.
        return options.firstOrNull { it.handle.componentName == component && it.handle.id == id }
    }

    @SuppressLint("MissingPermission")
    private fun placeCall(uri: Uri, handle: PhoneAccountHandle) {
        telecom.placeCall(uri, Bundle().apply { putParcelable(TelecomManager.EXTRA_PHONE_ACCOUNT_HANDLE, handle) })
    }

    companion object {
        private const val AREA = "UssdLauncher"
        private const val PREFS = "ussd_launcher"
        private const val KEY_COMPONENT = "mtn_sim_component"
        private const val KEY_ID = "mtn_sim_id"
        private val VALID = Regex("""\*[0-9*]{1,20}#""")

        /** "tel:*170%23": '#' encoded, or the phone drops everything after it. */
        @JvmStatic
        fun ussdUri(code: String): Uri = Uri.parse("tel:" + code.replace("#", "%23"))
    }
}
