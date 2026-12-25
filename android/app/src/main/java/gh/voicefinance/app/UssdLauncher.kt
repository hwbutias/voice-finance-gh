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
import android.telephony.SubscriptionManager

/**
 * A SIM the person can pick for MoMo (one call-capable phone account). [number] only when the
 * phone knows the SIM's own number (many Ghana SIMs don't store it).
 */
data class SimOption(val handle: PhoneAccountHandle, val label: String, val number: String? = null)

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
            else -> savedMtnSim(sims) ?: ownNumberSim(sims)?.also { saveMtnSim(it.handle); UssdLog.i(AREA, "chose the SIM with the number the person signed in with") }
                ?: return DialResult.NeedsSimChoice(sims).also {
                    UssdLog.i(AREA, "${sims.size} SIMs and none saved: asking which is the MoMo line")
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

    /**
     * Call-capable SIMs, labelled "SIM 1 · MTN · 0244 123 456" (slot, the phone's own name for it,
     * and its number when the phone knows it); empty without READ_PHONE_STATE.
     */
    @SuppressLint("MissingPermission")
    fun simOptions(): List<SimOption> {
        if (context.checkSelfPermission(Manifest.permission.READ_PHONE_STATE) != PackageManager.PERMISSION_GRANTED) return emptyList()
        return try {
            val subs = try { context.getSystemService(SubscriptionManager::class.java)?.activeSubscriptionInfoList.orEmpty() } catch (e: SecurityException) { emptyList() }
            telecom.callCapablePhoneAccounts.mapIndexed { i, handle ->
                val name = telecom.getPhoneAccount(handle)?.label?.toString()?.takeIf { it.isNotBlank() }
                // On most phones the account id is the subscription id (older ones: the SIM's ICCID).
                val sub = subs.firstOrNull { it.subscriptionId.toString() == handle.id || (it.iccId ?: "").isNotEmpty() && it.iccId == handle.id }
                val slot = (sub?.simSlotIndex ?: i) + 1
                val number = sub?.let { simNumber(it.subscriptionId, it) }
                val label = listOfNotNull("SIM $slot", name?.takeIf { !it.equals("SIM $slot", true) }, number?.let(::spaced)).joinToString(" · ")
                SimOption(handle, label, number)
            }.sortedBy { it.label }
        } catch (e: SecurityException) {
            UssdLog.w(AREA, "cannot list SIMs", e)
            emptyList()
        }
    }

    /**
     * The active SIMs for the page to work out the network: slot (1-based), subscription id,
     * carrier name, MCC+MNC, the SIM's number when the phone knows it (often empty), and whether
     * it is the default calling SIM. No network is guessed here. Empty without READ_PHONE_STATE.
     */
    @SuppressLint("MissingPermission")
    fun simCards(): List<Map<String, Any?>> {
        if (context.checkSelfPermission(Manifest.permission.READ_PHONE_STATE) != PackageManager.PERMISSION_GRANTED) return emptyList()
        return try {
            val sm = context.getSystemService(SubscriptionManager::class.java) ?: return emptyList()
            val defaultVoice = SubscriptionManager.getDefaultVoiceSubscriptionId()
            val tm = context.getSystemService(android.telephony.TelephonyManager::class.java)
            sm.activeSubscriptionInfoList.orEmpty().sortedBy { it.simSlotIndex }.map { info ->
                val mccmnc = if (android.os.Build.VERSION.SDK_INT >= 29) listOfNotNull(info.mccString, info.mncString).joinToString("")
                else try { tm?.createForSubscriptionId(info.subscriptionId)?.simOperator.orEmpty() } catch (e: RuntimeException) { "" }
                mapOf(
                    "slot" to info.simSlotIndex + 1,
                    "subscriptionId" to info.subscriptionId,
                    "carrierName" to (info.carrierName?.toString()?.takeIf { it.isNotBlank() } ?: info.displayName?.toString().orEmpty()),
                    "mccmnc" to mccmnc,
                    "number" to (simNumber(info.subscriptionId, info) ?: ""),
                    "isDefaultVoice" to (info.subscriptionId == defaultVoice),
                )
            }
        } catch (e: SecurityException) {
            UssdLog.w(AREA, "cannot list SIM cards", e)
            emptyList()
        }
    }

    /** Saves the SIM with this subscription id as the MoMo line (the page chose it from [simCards]). */
    fun useSubscription(subscriptionId: Int): Boolean {
        if (context.checkSelfPermission(Manifest.permission.READ_PHONE_STATE) != PackageManager.PERMISSION_GRANTED) return false
        return try {
            val subs = context.getSystemService(SubscriptionManager::class.java)?.activeSubscriptionInfoList.orEmpty()
            val sub = subs.firstOrNull { it.subscriptionId == subscriptionId } ?: return false
            val handle = telecom.callCapablePhoneAccounts.firstOrNull { it.id == sub.subscriptionId.toString() || (sub.iccId ?: "").isNotEmpty() && it.id == sub.iccId } ?: return false
            saveMtnSim(handle)
            true
        } catch (e: SecurityException) {
            false
        }
    }

    /** The SIM's own number, when the phone knows it (READ_PHONE_NUMBERS); else null. */
    @SuppressLint("MissingPermission")
    @Suppress("DEPRECATION")
    private fun simNumber(subId: Int, info: android.telephony.SubscriptionInfo): String? = try {
        val n = if (android.os.Build.VERSION.SDK_INT >= 33) context.getSystemService(SubscriptionManager::class.java)?.getPhoneNumber(subId) else info.number
        n?.takeIf { it.count(Char::isDigit) >= 9 }
    } catch (e: SecurityException) {
        null
    } catch (e: RuntimeException) {
        null
    }

    /** The number the person signed in with (set by the app), to find their MoMo SIM by itself. */
    fun setOwnNumber(e164: String?) {
        prefs.edit().apply { if (e164 == null) remove(KEY_OWN) else putString(KEY_OWN, e164) }.apply()
    }

    /** The one SIM whose number is the signed-in number; null when unknown or not exactly one. */
    private fun ownNumberSim(options: List<SimOption>): SimOption? {
        val own = prefs.getString(KEY_OWN, null)?.let(::lastNine) ?: return null
        return options.filter { it.number != null && lastNine(it.number) == own }.singleOrNull()
    }

    /** The saved MoMo SIM's label, or null (none saved, or it was removed). */
    fun savedLabel(): String? = savedMtnSim(simOptions())?.label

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
        private const val KEY_OWN = "own_number"

        /** "+233244123456", "0244123456", "233 24 412 3456" → "244123456" (Ghana numbers: the last 9 digits). */
        @JvmStatic
        fun lastNine(n: String): String? = n.filter(Char::isDigit).takeIf { it.length >= 9 }?.takeLast(9)

        private fun spaced(n: String): String = lastNine(n)?.let { "0${it.take(2)} ${it.substring(2, 5)} ${it.substring(5)}" } ?: n
        private val VALID = Regex("""\*[0-9*]{1,20}#""")

        /** "tel:*170%23": '#' encoded, or the phone drops everything after it. */
        @JvmStatic
        fun ussdUri(code: String): Uri = Uri.parse("tel:" + code.replace("#", "%23"))
    }
}
