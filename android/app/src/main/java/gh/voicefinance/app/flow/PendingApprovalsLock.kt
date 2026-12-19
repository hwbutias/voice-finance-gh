package gh.voicefinance.app.flow

/**
 * After a session breaks with money possibly moved, the same payment is not dialled again for a
 * while: the person checks My Approvals (My Wallet → My Approvals in *170#) first. Each attempt
 * still has its own clientTxnId; the lock is on what is being paid (who and how much).
 */
class PendingApprovalsLock(
    private val store: Store,
    private val now: () -> Long = System::currentTimeMillis,
    private val holdMs: Long = 15 * 60_000L,
) {

    fun lock(intent: MtnFlowIntent) {
        store.put(fingerprint(intent), now() + holdMs)
    }

    /** Milliseconds left on the lock for this payment, or 0. */
    fun heldFor(intent: MtnFlowIntent): Long {
        val key = fingerprint(intent)
        val until = store.get(key) ?: return 0
        val left = until - now()
        if (left <= 0) store.remove(key)
        return left.coerceAtLeast(0)
    }

    fun release(intent: MtnFlowIntent) {
        store.remove(fingerprint(intent))
    }

    /** Where locks are kept: the phone's preferences in the app, a map in tests. */
    interface Store {
        fun get(key: String): Long?
        fun put(key: String, until: Long)
        fun remove(key: String)
    }

    class MapStore(private val map: MutableMap<String, Long> = HashMap()) : Store {
        override fun get(key: String): Long? = map[key]
        override fun put(key: String, until: Long) { map[key] = until }
        override fun remove(key: String) { map.remove(key) }
    }

    companion object {
        fun fingerprint(intent: MtnFlowIntent): String = when (intent) {
            is MtnFlowIntent.SendMomoOnNet -> "momo:${MtnFlowRegistry.ghanaMobile(intent.phone)}:${intent.amountPesewas}"
            is MtnFlowIntent.SendOtherNetwork -> "other:${intent.network}:${MtnFlowRegistry.ghanaMobile(intent.phone)}:${intent.amountPesewas}"
            is MtnFlowIntent.SendBankAccount -> "bank:${intent.accountNumber.filter { it.isDigit() }}:${intent.amountPesewas}"
            is MtnFlowIntent.PayMomoPay -> "momopay:${intent.merchantId.trim()}:${intent.amountPesewas}"
        }
    }
}
