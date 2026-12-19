package gh.voicefinance.app.flow

/**
 * Builds an intent from the plan the page (or a debug command) sends, as plain strings:
 * flow (SEND_MOMO_ON_NET, SEND_OTHER_NETWORK, SEND_BANK_ACCOUNT, PAY_MOMOPAY), phone, network,
 * bankName, accountNumber, merchantId, amountPesewas, reference, clientTxnId.
 * A blocked flow name throws UnsupportedSensitiveFlowException; a bad value throws
 * IllegalArgumentException. Nothing is dialled in either case.
 */
object MtnFlowPlan {

    val FLOWS = listOf("SEND_MOMO_ON_NET", "SEND_OTHER_NETWORK", "SEND_BANK_ACCOUNT", "PAY_MOMOPAY")

    fun intent(values: Map<String, String?>): MtnFlowIntent {
        val flow = values["flow"]?.trim().orEmpty()
        MtnFlowRegistry.checkAllowed(flow)
        val amount = values["amountPesewas"]?.trim()?.toLongOrNull()
            ?: throw IllegalArgumentException("amountPesewas is needed")
        require(amount in 1..100_000_000) { "amountPesewas out of range" }
        val reference = values["reference"].orEmpty()
        val txn = values["clientTxnId"]?.takeIf { it.matches(Regex("[A-Za-z0-9_-]{6,64}")) } ?: MtnFlowIntent.newTxnId()
        fun need(key: String) = values[key]?.trim()?.takeIf { it.isNotEmpty() } ?: throw IllegalArgumentException("$key is needed")
        return when (flow) {
            "SEND_MOMO_ON_NET" -> MtnFlowIntent.SendMomoOnNet(need("phone"), amount, reference, txn)
            "SEND_OTHER_NETWORK" -> {
                val network = OtherNetwork.entries.firstOrNull { it.name == need("network").uppercase() }
                    ?: throw IllegalArgumentException("network must be TELECEL, AT or GHANAPAY")
                MtnFlowIntent.SendOtherNetwork(need("phone"), network, amount, reference, txn)
            }
            "SEND_BANK_ACCOUNT" -> MtnFlowIntent.SendBankAccount(need("bankName"), need("accountNumber"), amount, reference, txn)
            "PAY_MOMOPAY" -> MtnFlowIntent.PayMomoPay(need("merchantId"), amount, reference, txn)
            else -> throw IllegalArgumentException("Unknown flow \"$flow\"")
        }
    }
}
