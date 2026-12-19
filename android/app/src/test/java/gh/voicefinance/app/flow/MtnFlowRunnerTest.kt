package gh.voicefinance.app.flow

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test

class MtnFlowRunnerTest {

    private fun reply(d: FlowDecision): String = (d as? FlowDecision.Reply)?.value ?: throw AssertionError("expected a reply, got $d")

    private val home = "1. Transfer Money\n2. MoMoPay & Pay Bill\n3. Airtime & Bundles\n4. Allow Cash Out\n5. Financial Services\n6. My Wallet"
    private val transfer = "Transfer Money\n1. MoMo User\n2. Non MoMo User\n3. Other Networks\n4. Bank Account\n5. Send with Care"
    private val pin = "Transfer GHS 2.00 to ZELIA AWINI. Fee GHS 0.00. Tax GHS 0.00. Total GHS 2.00. Enter MM PIN"

    @Test
    fun sendsToAnMtnNumberUpToThePin() {
        val r = MtnFlowRunner(MtnFlowIntent.SendMomoOnNet("+233 24 400 1250", 200, "Food"))
        assertEquals("1", reply(r.next(home, true)))
        assertEquals("1", reply(r.next(transfer, true)))
        assertEquals("0244001250", reply(r.next("Enter MoMo number", true)))
        assertEquals("0244001250", reply(r.next("Confirm number", true)))
        assertEquals("2", reply(r.next("Enter amount", true)))
        assertEquals("Food", reply(r.next("Enter reference", true)))
        val stop = r.next(pin, true) as FlowDecision.PinHandoff
        assertEquals(ConfirmationSummary("ZELIA AWINI", "GHS 2.00", "GHS 0.00", "GHS 0.00", "GHS 2.00"), stop.summary)
    }

    @Test
    fun skipsQuestionsMtnDoesntAsk() {
        val r = MtnFlowRunner(MtnFlowIntent.SendMomoOnNet("0244001250", 550, ""))
        r.next(home, true); r.next(transfer, true); r.next("Enter number", true)
        assertEquals("5.50", reply(r.next("Enter amount", true))) // no "confirm number" screen
        assertTrue(r.next("Send GHS 5.50 to KOFI. Enter PIN", true) is FlowDecision.PinHandoff) // no reference screen
    }

    @Test
    fun neverAnswersAPinQuestionWhateverStepIsNext() {
        val r = MtnFlowRunner(MtnFlowIntent.SendMomoOnNet("0244001250", 200, "Food"))
        r.next(home, true); r.next(transfer, true)
        // Even a PIN screen mentioning "number" or "reference" stops the flow.
        assertTrue(r.next("Enter PIN to confirm transfer to number 0244001250, ref Food", true) is FlowDecision.PinHandoff)
    }

    @Test
    fun sendsToAnotherNetworkByTheContactsSavedNetwork() {
        val r = MtnFlowRunner(MtnFlowIntent.SendOtherNetwork("0204001250", OtherNetwork.TELECEL, 1000, "Rent"))
        assertEquals("1", reply(r.next(home, true)))
        assertEquals("3", reply(r.next(transfer, true)))
        assertEquals("2", reply(r.next("Select network\n1. AT Money\n2. Telecel Cash\n3. GhanaPay", true)))
        assertEquals("0204001250", reply(r.next("Enter recipient number", true)))
        assertEquals("0204001250", reply(r.next("Re-enter recipient number", true)))
        assertEquals("10", reply(r.next("Enter amount", true)))
    }

    @Test
    fun findsTheBankAcrossPagesOrTypesItWhenAskedToSearch() {
        val r = MtnFlowRunner(MtnFlowIntent.SendBankAccount("Zenith Bank", "1234567890", 5000, "School"))
        r.next(home, true)
        assertEquals("4", reply(r.next(transfer, true)))
        assertEquals("#", reply(r.next("Select bank\n1. Absa\n2. Access Bank\n3. ADB\n#. Next", true)))
        assertEquals("98", reply(r.next("Select bank\n1. GCB\n2. CalBank\n98) More", true)))
        assertEquals("3", reply(r.next("1. Stanbic\n2. UBA\n3. Zenith Bank Ghana\n0. Back", true)))
        assertEquals("1234567890", reply(r.next("Enter account number", true)))
        assertEquals("1234567890", reply(r.next("Confirm account number", true)))
        assertEquals("50", reply(r.next("Enter amount", true)))

        val search = MtnFlowRunner(MtnFlowIntent.SendBankAccount("Ecobank", "0011223344", 100, ""))
        search.next(home, true); search.next(transfer, true)
        assertEquals("Ecobank", reply(search.next("Enter bank name to search", true)))
    }

    @Test
    fun stopsAfterTheLastPageInsteadOfGuessing() {
        val r = MtnFlowRunner(MtnFlowIntent.SendBankAccount("Nowhere Bank", "1234567890", 100, ""))
        r.next(home, true); r.next(transfer, true)
        repeat(5) { i -> assertEquals("#", reply(r.next("Page $i\n1. Absa\n#. Next", true))) }
        assertTrue(r.next("Page 6\n1. Absa\n#. Next", true) is FlowDecision.Lost)
    }

    @Test
    fun paysAMerchantByIdDigitsNotAPhoneNumber() {
        val r = MtnFlowRunner(MtnFlowIntent.PayMomoPay("123456", 1500, "Lunch"))
        assertEquals("2", reply(r.next(home, true)))
        assertEquals("1", reply(r.next("1. MoMoPay\n2. Pay Bill", true)))
        assertEquals("123456", reply(r.next("Enter Merchant ID", true)))
        assertEquals("15", reply(r.next("Enter amount", true)))
        try {
            MtnFlowRegistry.steps(MtnFlowIntent.PayMomoPay("12-ab", 100, ""))
            fail("letters in a merchant ID")
        } catch (e: IllegalArgumentException) { }
    }

    @Test
    fun aRearrangedMenuStillWorks() {
        val r = MtnFlowRunner(MtnFlowIntent.SendMomoOnNet("0244001250", 200, ""))
        assertEquals("3", reply(r.next("1. My Wallet\n2. Airtime & Bundles\n3. Transfer Money", true)))
        assertEquals("4", reply(r.next("1. Bank Account\n2. Other Networks\n3. Non MoMo User\n4. MoMo User", true)))
    }

    @Test
    fun neverChoosesASensitiveOptionOrAnswersAOneTimeCode() {
        val r = MtnFlowRunner(MtnFlowIntent.SendBankAccount("GCB", "1234567890", 100, ""))
        r.next(home, true)
        // "Link Bank Account" matches "bank", but is never chosen: the plain "Bank Account" is.
        assertEquals("2", reply(r.next("1. Link Bank Account\n2. Bank Account", true)))
        assertTrue(r.next("Enter the OTP sent to you", true) is FlowDecision.Handoff)
    }

    @Test
    fun leavesAFinalConfirmChoiceToThePerson() {
        val r = MtnFlowRunner(MtnFlowIntent.SendMomoOnNet("0244001250", 200, "Food"))
        r.next(home, true); r.next(transfer, true); r.next("Enter number", true); r.next("Enter amount", true); r.next("Enter reference", true)
        assertEquals(FlowDecision.Handoff("confirm_screen"), r.next("Send GHS 2 to AMA?\n1. Confirm\n2. Cancel", true))
    }

    @Test
    fun carrierErrorsBeforeTheAmountAreFinalAndNotRetried() {
        val r = MtnFlowRunner(MtnFlowIntent.PayMomoPay("999999", 100, ""))
        r.next(home, true); r.next("1. MoMoPay\n2. Pay Bill", true); r.next("Enter Merchant ID", true)
        assertEquals(FlowDecision.Failed(CarrierError.INVALID_MERCHANT), r.next("Invalid Merchant ID. Please check and try again.", false))
        assertFalse(r.pastAmount)
    }

    @Test
    fun aBrokenSessionAfterTheAmountMeansCheckMyApprovals() {
        val r = MtnFlowRunner(MtnFlowIntent.SendMomoOnNet("0244001250", 200, "Food"))
        r.next(home, true); r.next(transfer, true); r.next("Enter number", true)
        r.next("Enter amount", true)
        assertTrue(r.pastAmount)
        assertEquals(FlowDecision.PendingCheckApprovals(CarrierError.CONNECTION_OR_INVALID_MMI), r.next("Connection problem or invalid MMI code.", false))
        val unclear = MtnFlowRunner(MtnFlowIntent.SendMomoOnNet("0244001250", 200, "Food"))
        unclear.next(home, true); unclear.next(transfer, true); unclear.next("Enter number", true); unclear.next("Enter amount", true)
        assertEquals(FlowDecision.PendingCheckApprovals(null), unclear.next("Something went wrong", false))
        // A clear "no" after the amount is still a clear no.
        val poor = MtnFlowRunner(MtnFlowIntent.SendMomoOnNet("0244001250", 200, "Food"))
        poor.next(home, true); poor.next(transfer, true); poor.next("Enter number", true); poor.next("Enter amount", true)
        assertEquals(FlowDecision.Failed(CarrierError.INSUFFICIENT_FUNDS), poor.next("Transaction failed. Insufficient funds.", false))
    }

    @Test
    fun aRepeatedScreenStops() {
        val r = MtnFlowRunner(MtnFlowIntent.SendMomoOnNet("0244001250", 200, ""))
        r.next(home, true)
        assertTrue(r.next(home, true) is FlowDecision.Lost)
    }
}
