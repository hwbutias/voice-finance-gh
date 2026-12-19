package gh.voicefinance.app.flow

import gh.voicefinance.app.flow.UssdMenuParser.words

/**
 * The declared steps of each MTN MoMo (*170#) flow. Menu options are matched by their words on
 * the live screen, never by number. The menu paths come from the project owner's description of
 * MTN Ghana's menu; MTN publishes no menu screens, so each flow is checked on a real phone first.
 */
object MtnFlowRegistry {

    const val CODE = "*170#"

    private val TRANSFER_MONEY = FlowStep.Choose("Transfer Money", listOf(words("Transfer Money", "Send Money")))
    private val MOMO_USER = FlowStep.Choose("MoMo User", listOf(Regex("""^(?!non\b)(?!.*\bnon\s+momo).*\bmomo\s+user\b"""), words("MTN MoMo User", "Mobile Money User")))
    private val OTHER_NETWORKS = FlowStep.Choose("Other Networks", listOf(words("Other Networks", "Other Network", "Other Wallets")))
    private val BANK_ACCOUNT = FlowStep.Choose("Bank Account", listOf(words("Bank Account", "To Bank", "Bank Transfer", "Bank")))
    private val MOMOPAY_AND_PAY_BILL = FlowStep.Choose("MoMoPay & Pay Bill", listOf(words("MoMoPay Pay Bill", "MoMoPay and Pay Bill", "MoMoPay"), words("Pay Bill")))
    private val MOMOPAY = FlowStep.Choose("MoMoPay", listOf(words("MoMoPay", "MoMo Pay", "Pay Merchant")))

    /** Words of options the app never chooses, whatever flow is running. */
    private val SENSITIVE_OPTIONS: List<Pair<SensitiveFlow, Regex>> = listOf(
        SensitiveFlow.CHANGE_OR_RESET_PIN to Regex("""\b(change|reset|forgot|forgotten)\b.*\bpin\b|\bpin\b.*\b(change|reset)\b"""),
        SensitiveFlow.UPGRADE_PROFILE_TYPE to Regex("""\bupgrade\b"""),
        SensitiveFlow.LINK_BANK_ACCOUNT to Regex("""\b(link|unlink|linked)\b.*\b(bank|account|card)\b"""),
    )

    /** Questions the app never answers: one-time codes, passwords, security codes. */
    private val SENSITIVE_PROMPT = Regex("""\b(otp|one ?time|verification code|security code|passcode|password|secret)\b""")

    /** Refuses a flow by its name (as a caller or a voice request might name it). */
    fun refuse(name: String): Nothing {
        val n = UssdMenuParser.normal(name)
        val flow = SENSITIVE_OPTIONS.firstOrNull { it.second.containsMatchIn(n) }?.first
            ?: SensitiveFlow.entries.firstOrNull { UssdMenuParser.normal(it.label) == n || it.name.lowercase() == n.replace(' ', '_') }
        throw UnsupportedSensitiveFlowException(flow, "Voice Finance never does \"${flow?.label ?: name}\": do it yourself in *170#.")
    }

    /** Throws for a flow name on the hard-blocked list; returns normally otherwise. */
    fun checkAllowed(name: String) {
        val n = UssdMenuParser.normal(name)
        if (SENSITIVE_OPTIONS.any { it.second.containsMatchIn(n) } || SensitiveFlow.entries.any { UssdMenuParser.normal(it.label) == n || it.name.lowercase() == n.replace(' ', '_') }) refuse(name)
    }

    fun sensitiveOption(label: String): SensitiveFlow? =
        SENSITIVE_OPTIONS.firstOrNull { it.second.containsMatchIn(UssdMenuParser.normal(label)) }?.first

    fun asksSensitive(screen: ParsedScreen): Boolean = screen.asks(SENSITIVE_PROMPT)

    /** The steps for an intent. Validates values first: a bad value never reaches MTN's screen. */
    fun steps(intent: MtnFlowIntent): List<FlowStep> = when (intent) {
        is MtnFlowIntent.SendMomoOnNet -> {
            val phone = ghanaMobile(intent.phone)
            listOf(
                TRANSFER_MONEY, MOMO_USER,
                FlowStep.Enter(Field.PHONE, phone),
                FlowStep.Enter(Field.CONFIRM_PHONE, phone, optional = true),
                FlowStep.Enter(Field.AMOUNT, cedisForMenu(intent.amountPesewas)),
                FlowStep.Enter(Field.REFERENCE, reference(intent.reference), optional = true),
                FlowStep.PinHandoff,
            )
        }
        is MtnFlowIntent.SendOtherNetwork -> {
            val phone = ghanaMobile(intent.phone)
            listOf(
                TRANSFER_MONEY, OTHER_NETWORKS,
                FlowStep.Choose(intent.network.labels.first(), listOf(words(*intent.network.labels.toTypedArray()))),
                FlowStep.Enter(Field.PHONE, phone),
                FlowStep.Enter(Field.CONFIRM_PHONE, phone, optional = true),
                FlowStep.Enter(Field.AMOUNT, cedisForMenu(intent.amountPesewas)),
                FlowStep.Enter(Field.REFERENCE, reference(intent.reference), optional = true),
                FlowStep.PinHandoff,
            )
        }
        is MtnFlowIntent.SendBankAccount -> {
            val account = digits(intent.accountNumber, "Account number", 6..20)
            val bank = intent.bankName.trim()
            require(bank.length in 2..60) { "Bank name is needed" }
            listOf(
                TRANSFER_MONEY, BANK_ACCOUNT,
                // The bank: chosen from the list (across pages), or typed when MTN asks to search by name.
                FlowStep.Choose(bank, listOf(bankPattern(bank)), maxPages = 5, typeIfAsked = bank),
                FlowStep.Enter(Field.ACCOUNT_NUMBER, account),
                FlowStep.Enter(Field.CONFIRM_ACCOUNT_NUMBER, account, optional = true),
                FlowStep.Enter(Field.AMOUNT, cedisForMenu(intent.amountPesewas)),
                FlowStep.Enter(Field.REFERENCE, reference(intent.reference), optional = true),
                FlowStep.PinHandoff,
            )
        }
        is MtnFlowIntent.PayMomoPay -> listOf(
            MOMOPAY_AND_PAY_BILL, MOMOPAY,
            // Merchant IDs are digits of their own length, not phone numbers.
            FlowStep.Enter(Field.MERCHANT_ID, digits(intent.merchantId, "Merchant ID", 3..12)),
            FlowStep.Enter(Field.AMOUNT, cedisForMenu(intent.amountPesewas)),
            FlowStep.Enter(Field.REFERENCE, reference(intent.reference), optional = true),
            FlowStep.PinHandoff,
        )
    }

    /** "GCB Bank" matches "GCB", "GCB Bank Ltd"; "Ecobank" matches "Ecobank Ghana". */
    private fun bankPattern(bank: String): Regex {
        val core = UssdMenuParser.normal(bank).replace(Regex("""\b(bank|ghana|gh|ltd|limited|plc)\b"""), " ").trim().replace(Regex("\\s+"), " ")
        val key = core.ifEmpty { UssdMenuParser.normal(bank) }
        return Regex("\\b" + key.replace(" ", "\\s+") + "\\b")
    }

    /** 0XXXXXXXXX, from "024 400 1250", "+233244001250" or "233244001250". */
    fun ghanaMobile(input: String): String {
        val d = input.filter { it.isDigit() }
        val local = when {
            d.length == 12 && d.startsWith("233") -> "0" + d.substring(3)
            d.length == 10 && d.startsWith("0") -> d
            d.length == 9 -> "0$d"
            else -> throw IllegalArgumentException("Not a Ghana mobile number")
        }
        require(local[1] in "25") { "Not a Ghana mobile number" } // 02x and 05x are mobile
        return local
    }

    private fun digits(input: String, what: String, length: IntRange): String {
        val d = input.trim().replace(" ", "")
        require(d.all { it.isDigit() } && d.length in length) { "$what must be ${length.first}–${length.last} digits" }
        return d
    }

    /** Letters, digits and spaces, at most 20 characters; "Payment" when empty. Never a code-like reference. */
    fun reference(input: String): String {
        val clean = input.replace(Regex("[^A-Za-z0-9 ]"), " ").replace(Regex("\\s+"), " ").trim().take(20).trim()
        return if (clean.isEmpty() || clean.matches(Regex("\\d{4,}"))) "Payment" else clean
    }
}
