package gh.voicefinance.app.flow

import java.util.Locale

/**
 * Carrier answers that end a flow. None is ever retried by the app. The patterns are written from
 * common USSD wording and need checking against real MTN screens (device logs); a screen that
 * matches none of them is never treated as success.
 */
enum class CarrierError(val code: String) {
    LIMIT_DAILY("limit_daily"),
    LIMIT_MONTHLY("limit_monthly"),
    LIMIT_WALLET("limit_wallet"),
    LIMIT_RECIPIENT_KYC("limit_recipient_kyc"),
    INSUFFICIENT_FUNDS("insufficient_funds"),
    INVALID_MERCHANT("invalid_merchant"),
    INVALID_ACCOUNT("invalid_account"),
    UNREGISTERED_WALLET("unregistered_wallet"),
    CONNECTION_OR_INVALID_MMI("connection_or_invalid_mmi"),
    SESSION_TIMEOUT("session_timeout"),
    NETWORK_BUSY("network_busy"),
    USER_CANCELLED("user_cancelled"),
}

object MtnErrorClassifier {

    private val RULES: List<Pair<CarrierError, Regex>> = listOf(
        // Limits first: "limit" screens often also say "insufficient" or "account".
        CarrierError.LIMIT_RECIPIENT_KYC to Regex("""(recipient|receiver|beneficiary|payee).{0,40}(limit|kyc|cannot receive|can ?not receive|not allowed to receive)|(limit|kyc).{0,40}(recipient|receiver|beneficiary)"""),
        CarrierError.LIMIT_DAILY to Regex("""daily.{0,30}limit|limit.{0,30}(daily|per day|today)"""),
        CarrierError.LIMIT_MONTHLY to Regex("""monthly.{0,30}limit|limit.{0,30}(monthly|per month|this month)"""),
        CarrierError.LIMIT_WALLET to Regex("""(wallet|account|balance).{0,30}(limit|maximum balance|max balance)|(limit|maximum).{0,30}(wallet|account balance)|exceed(s|ed)?.{0,30}limit|limit.{0,20}exceed"""),
        CarrierError.INSUFFICIENT_FUNDS to Regex("""insufficient|not enough (funds|money|balance)|low balance"""),
        CarrierError.INVALID_MERCHANT to Regex("""(invalid|unknown|incorrect|wrong).{0,30}(merchant|till|pay ?id)|(merchant|till).{0,30}(not found|invalid|does not exist|inactive)"""),
        CarrierError.UNREGISTERED_WALLET to Regex("""not (a )?(registered|momo user|mobile money (user|customer))|unregistered|is not registered|no (momo|mobile money) (account|wallet)"""),
        CarrierError.INVALID_ACCOUNT to Regex("""(invalid|unknown|incorrect|wrong).{0,30}(account|acct|number|phone|msisdn)|(account|number).{0,30}(not found|invalid|does not exist)"""),
        CarrierError.CONNECTION_OR_INVALID_MMI to Regex("""connection problem|invalid mmi|mmi code|ussd code (failed|invalid)|unknown application"""),
        CarrierError.SESSION_TIMEOUT to Regex("""time ?d? ?out|timeout|session (has )?(expired|ended|closed)|expired session"""),
        CarrierError.NETWORK_BUSY to Regex("""network (is )?busy|system (is )?busy|service (is )?(temporarily )?unavailable|try again later|temporarily unavailable"""),
        CarrierError.USER_CANCELLED to Regex("""(cancelled|canceled) by (user|you|subscriber)|you (have )?(cancelled|canceled)|transaction (cancelled|canceled)|request (cancelled|canceled)"""),
    )

    fun classify(screen: String?): CarrierError? {
        val text = screen?.lowercase(Locale.ROOT)?.replace(Regex("\\s+"), " ") ?: return null
        if (text.isBlank()) return null
        return RULES.firstOrNull { it.second.containsMatchIn(text) }?.first
    }

    /** Errors after which money may or may not have moved: the person checks My Approvals, nothing is redialled. */
    fun isAmbiguous(error: CarrierError?): Boolean =
        error == null || error == CarrierError.SESSION_TIMEOUT || error == CarrierError.NETWORK_BUSY || error == CarrierError.CONNECTION_OR_INVALID_MMI
}

/** What MTN's confirmation (PIN) screen says, read from the live screen. Money values as printed, e.g. "GHS 2.00". */
data class ConfirmationSummary(
    val name: String?,
    val amount: String?,
    val fee: String?,
    val tax: String?,
    val total: String?,
) {
    companion object {
        private const val MONEY = """(?:GHS|GH₵|GH¢|GHC|₵|¢)\s?\d{1,3}(?:,\d{3})*(?:\.\d{1,2})?|\d{1,3}(?:,\d{3})*(?:\.\d{1,2})?\s?(?:GHS|cedis?)"""
        private val AMOUNT = Regex("""(?:amount|transfer|send|sending|pay|paying)\D{0,20}?($MONEY)""", RegexOption.IGNORE_CASE)
        private val FEE = Regex("""(?:fee|charge|charges)\D{0,15}?($MONEY|0(?:\.0+)?|free)""", RegexOption.IGNORE_CASE)
        private val TAX = Regex("""(?:tax|levy|e-levy|elevy)\D{0,15}?($MONEY|0(?:\.0+)?)""", RegexOption.IGNORE_CASE)
        private val TOTAL = Regex("""total\D{0,15}?($MONEY)""", RegexOption.IGNORE_CASE)
        private val NAME = Regex("""\bto\s+([A-Z][A-Z'.\- ]{1,60}?[A-Z])(?=\s*(?:[.,(]|\d|$|on |with |fee|ref|reference|amount|total))""")
        private val ANY_MONEY = Regex(MONEY, RegexOption.IGNORE_CASE)

        /** Reads the live screen; values not printed stay null (never filled in from a fee table). */
        fun read(screen: String?): ConfirmationSummary {
            val text = screen?.replace(Regex("\\s+"), " ")?.trim().orEmpty()
            val amount = AMOUNT.find(text)?.groupValues?.get(1) ?: ANY_MONEY.find(text)?.value
            return ConfirmationSummary(
                name = NAME.find(text)?.groupValues?.get(1)?.trim(),
                amount = amount,
                fee = FEE.find(text)?.groupValues?.get(1),
                tax = TAX.find(text)?.groupValues?.get(1),
                total = TOTAL.find(text)?.groupValues?.get(1),
            )
        }
    }
}
