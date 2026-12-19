package gh.voicefinance.app.flow

import java.util.UUID

/** The other networks MTN MoMo can send to (from "Transfer Money → Other Networks"). */
enum class OtherNetwork(val labels: List<String>) {
    TELECEL(listOf("Telecel", "Telecel Cash", "Vodafone", "Vodafone Cash")),
    AT(listOf("AT", "AT Money", "AirtelTigo", "AirtelTigo Money")),
    GHANAPAY(listOf("GhanaPay", "Ghana Pay")),
}

/**
 * What the person asked for, in plain structured values (never raw speech). Amounts are in
 * pesewas. Every attempt carries its own clientTxnId, so one request is never dialled twice
 * by mistake.
 */
sealed class MtnFlowIntent {
    abstract val clientTxnId: String

    /** Transfer Money → MoMo User → number → number again → amount → reference → PIN. */
    data class SendMomoOnNet(
        val phone: String,
        val amountPesewas: Long,
        val reference: String,
        override val clientTxnId: String = newTxnId(),
    ) : MtnFlowIntent()

    /**
     * Transfer Money → Other Networks → network → number → number again → amount → reference → PIN.
     * The network comes from the contact's saved network (networkOverride), never from the
     * number's prefix: numbers move between networks.
     */
    data class SendOtherNetwork(
        val phone: String,
        val network: OtherNetwork,
        val amountPesewas: Long,
        val reference: String,
        override val clientTxnId: String = newTxnId(),
    ) : MtnFlowIntent()

    /** Transfer Money → Bank Account → bank (by name, across pages) → account → again → amount → reference → PIN. */
    data class SendBankAccount(
        val bankName: String,
        val accountNumber: String,
        val amountPesewas: Long,
        val reference: String,
        override val clientTxnId: String = newTxnId(),
    ) : MtnFlowIntent()

    /** MoMoPay & Pay Bill → MoMoPay → merchant ID (digits) → amount → reference → PIN. */
    data class PayMomoPay(
        val merchantId: String,
        val amountPesewas: Long,
        val reference: String,
        override val clientTxnId: String = newTxnId(),
    ) : MtnFlowIntent()

    companion object {
        fun newTxnId(): String = "vf-" + UUID.randomUUID().toString()
    }
}

/** Flows the app refuses outright: they change who controls the wallet. */
enum class SensitiveFlow(val label: String) {
    CHANGE_OR_RESET_PIN("Change & Reset PIN"),
    UPGRADE_PROFILE_TYPE("Upgrade Profile Type"),
    LINK_BANK_ACCOUNT("Link Bank Account"),
}

class UnsupportedSensitiveFlowException(val flow: SensitiveFlow?, message: String) : IllegalArgumentException(message)

/** What a step fills in, and the words MTN's question uses for it. */
enum class Field(val asked: Regex) {
    PHONE(Regex("""\b(number|recipient|mobile|phone|msisdn|wallet)\b""")),
    CONFIRM_PHONE(Regex("""\b(confirm|re-?enter|again|repeat|retype|verify)\b""")),
    ACCOUNT_NUMBER(Regex("""\b(account|acct|a/c)\b""")),
    CONFIRM_ACCOUNT_NUMBER(Regex("""\b(confirm|re-?enter|again|repeat|retype|verify)\b""")),
    MERCHANT_ID(Regex("""\b(merchant|till|momopay|pay ?id|short ?code)\b""")),
    AMOUNT(Regex("""\bamount\b""")),
    REFERENCE(Regex("""\b(reference|ref|narration|description|note|purpose)\b""")),
    BANK_NAME(Regex("""\b(bank|search)\b""")),
}

/** One declared step of a flow. */
sealed class FlowStep {
    abstract val name: String

    /** Choose a menu option by its words (across up to maxPages pages). */
    data class Choose(override val name: String, val patterns: List<Regex>, val maxPages: Int = 5, val typeIfAsked: String? = null) : FlowStep()

    /** Answer a question. Optional steps are skipped when MTN doesn't ask them. */
    data class Enter(val field: Field, val value: String, val optional: Boolean = false) : FlowStep() {
        override val name: String get() = this.field.name
    }

    /** MTN asks for the PIN: the person types it. The app stops here, always. */
    object PinHandoff : FlowStep() {
        override val name: String get() = "PIN_HANDOFF"
    }
}

/** "2" for 200 pesewas, "2.50" for 250: how amounts are typed into MTN's menu. */
fun cedisForMenu(pesewas: Long): String {
    require(pesewas > 0) { "Amount must be more than zero" }
    return if (pesewas % 100 == 0L) (pesewas / 100).toString() else "%d.%02d".format(pesewas / 100, pesewas % 100)
}
