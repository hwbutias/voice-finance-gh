package gh.voicefinance.app.flow

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test

class MtnFlowGuardsTest {

    @Test
    fun blockedFlowsThrowBeforeAnythingIsDialled() {
        for (name in listOf("Change & Reset PIN", "CHANGE_OR_RESET_PIN", "Reset PIN", "Upgrade Profile Type", "Link Bank Account", "UPGRADE_PROFILE_TYPE")) {
            try {
                MtnFlowPlan.intent(mapOf("flow" to name, "amountPesewas" to "100"))
                fail("$name should be refused")
            } catch (e: UnsupportedSensitiveFlowException) {
                assertTrue(e.message!!.contains("never"))
            }
        }
    }

    @Test
    fun buildsIntentsFromPlainValues() {
        val i = MtnFlowPlan.intent(mapOf("flow" to "SEND_OTHER_NETWORK", "phone" to "0551234567", "network" to "at", "amountPesewas" to "250", "reference" to "Rent", "clientTxnId" to "vf-abc123"))
        assertEquals(MtnFlowIntent.SendOtherNetwork("0551234567", OtherNetwork.AT, 250, "Rent", "vf-abc123"), i)
        try {
            MtnFlowPlan.intent(mapOf("flow" to "SEND_OTHER_NETWORK", "phone" to "0551234567", "amountPesewas" to "250"))
            fail("network is needed: never guessed from the number")
        } catch (e: IllegalArgumentException) { }
    }

    @Test
    fun everyAttemptHasItsOwnTransactionId() {
        val a = MtnFlowIntent.SendMomoOnNet("0244001250", 100, "")
        val b = MtnFlowIntent.SendMomoOnNet("0244001250", 100, "")
        assertTrue(a.clientTxnId != b.clientTxnId)
    }

    @Test
    fun classifiesCarrierErrors() {
        val cases = mapOf(
            "You have exceeded your daily transaction limit" to CarrierError.LIMIT_DAILY,
            "Monthly limit reached for your profile" to CarrierError.LIMIT_MONTHLY,
            "Transaction will exceed wallet balance limit" to CarrierError.LIMIT_WALLET,
            "Recipient cannot receive this amount. KYC limit" to CarrierError.LIMIT_RECIPIENT_KYC,
            "Insufficient funds in your wallet" to CarrierError.INSUFFICIENT_FUNDS,
            "Invalid merchant ID" to CarrierError.INVALID_MERCHANT,
            "Invalid account number" to CarrierError.INVALID_ACCOUNT,
            "0244001250 is not a registered MoMo user" to CarrierError.UNREGISTERED_WALLET,
            "Connection problem or invalid MMI code." to CarrierError.CONNECTION_OR_INVALID_MMI,
            "Session timed out" to CarrierError.SESSION_TIMEOUT,
            "System busy, please try again later" to CarrierError.NETWORK_BUSY,
            "Transaction cancelled by user" to CarrierError.USER_CANCELLED,
        )
        for ((screen, error) in cases) assertEquals(screen, error, MtnErrorClassifier.classify(screen))
        assertNull(MtnErrorClassifier.classify("Enter amount"))
    }

    @Test
    fun readsOnlyWhatTheScreenPrints() {
        val s = ConfirmationSummary.read("Pay GHS 15.00 to KOFI CHOP BAR. Enter PIN")
        assertEquals("KOFI CHOP BAR", s.name)
        assertEquals("GHS 15.00", s.amount)
        assertNull(s.fee) // not printed: never filled in from a fee table
        assertNull(s.tax)
        assertNull(s.total)
    }

    @Test
    fun theSamePaymentIsHeldAfterABrokenSession() {
        var now = 1_000L
        val lock = PendingApprovalsLock(PendingApprovalsLock.MapStore(), { now }, holdMs = 60_000)
        val first = MtnFlowIntent.SendMomoOnNet("0244001250", 200, "Food")
        lock.lock(first)
        val retry = MtnFlowIntent.SendMomoOnNet("+233244001250", 200, "Food again") // new attempt, same payment
        assertTrue(lock.heldFor(retry) > 0)
        assertEquals(0L, lock.heldFor(MtnFlowIntent.SendMomoOnNet("0244001250", 300, "")))
        now += 60_001
        assertEquals(0L, lock.heldFor(retry))
    }

    @Test
    fun amountsAndNumbersAreTypedTheWayMtnExpects() {
        assertEquals("5", cedisForMenu(500))
        assertEquals("5.50", cedisForMenu(550))
        assertEquals("0.05", cedisForMenu(5))
        assertEquals("0244001250", MtnFlowRegistry.ghanaMobile("233244001250"))
        assertEquals("Payment", MtnFlowRegistry.reference("123456"))
        assertEquals("School fees Jan", MtnFlowRegistry.reference("School fees, Jan!"))
    }
}
