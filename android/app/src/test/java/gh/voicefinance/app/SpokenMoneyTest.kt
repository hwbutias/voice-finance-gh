package gh.voicefinance.app

import org.junit.Assert.assertEquals
import org.junit.Test

class SpokenMoneyTest {

    @Test
    fun saysTheNumberFirstNeverGhanaCedis200() {
        assertEquals("Transfer 200 Ghana cedis to AMA MENSAH", SpokenMoney.say("Transfer GHS200.00 to AMA MENSAH"))
        assertEquals("Your balance is 5 Ghana cedis 50 pesewas", SpokenMoney.say("Your balance is GHS 5.50"))
        assertEquals("Amount: 200 Ghana cedis. Fee 1 Ghana cedi 50 pesewas", SpokenMoney.say("Amount: 200.00 GHS. Fee 1.50 GHS"))
        assertEquals("20 Ghana cedis, 1,500 Ghana cedis, 12 Ghana cedis", SpokenMoney.say("GHC 20, GH¢1500, ₵12"))
        assertEquals("50 pesewas is 50 pesewas", SpokenMoney.say("GH₵0.50 is 50 pesewas"))
    }

    @Test
    fun leavesPhoneNumbersAndPlainTextAlone() {
        assertEquals("Send to 0244001250. Enter MM PIN", SpokenMoney.say("Send to 0244001250. Enter MM PIN"))
        assertEquals("1. Transfer Money 2. Airtime", SpokenMoney.say("1. Transfer Money 2. Airtime"))
    }
}
