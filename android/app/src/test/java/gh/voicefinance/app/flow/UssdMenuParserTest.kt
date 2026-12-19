package gh.voicefinance.app.flow

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Screens here are written in the style of MTN's menus; real ones come from device logs. */
class UssdMenuParserTest {

    @Test
    fun readsNumberedOptionsInEveryCommonStyle() {
        val s = UssdMenuParser.parse("MTN MoMo\n1. Transfer Money\n2) MoMoPay & Pay Bill\n3:Airtime & Bundles\n4 - Allow Cash Out\n5 My Wallet")
        assertEquals(
            listOf(
                MenuOption("1", "Transfer Money"),
                MenuOption("2", "MoMoPay & Pay Bill"),
                MenuOption("3", "Airtime & Bundles"),
                MenuOption("4", "Allow Cash Out"),
                MenuOption("5", "My Wallet"),
            ),
            s.options,
        )
        assertEquals("MTN MoMo", s.prompt)
        assertNull(s.nextKey)
    }

    @Test
    fun findsByWordsNotPosition() {
        val first = UssdMenuParser.parse("1. MoMo User\n2. Non MoMo User\n3. Other Networks")
        val moved = UssdMenuParser.parse("1. Bank Account\n2. Other Networks\n3. Non MoMo User\n4. MoMo User")
        val momo = listOf(Regex("""^(?!non\b)(?!.*\bnon\s+momo).*\bmomo\s+user\b"""))
        assertEquals("1", first.find(momo)?.index)
        assertEquals("4", moved.find(momo)?.index)
        assertEquals("2", moved.find(listOf(UssdMenuParser.words("Other Networks")))?.index)
    }

    @Test
    fun findsTheNextPageKeyAsAnOptionOrAHint() {
        assertEquals("#", UssdMenuParser.parse("Select bank\n1. Absa\n2. Access Bank\n#. Next").nextKey)
        assertEquals("99", UssdMenuParser.parse("1. GCB\n2. CalBank\n99) More").nextKey)
        assertEquals("#", UssdMenuParser.parse("1. Fidelity\n2. Stanbic\n# for next").nextKey)
        assertEquals("00", UssdMenuParser.parse("1. Zenith\nReply 00 for more").nextKey)
        assertNull(UssdMenuParser.parse("1. Transfer Money\n0. Back").nextKey)
    }

    @Test
    fun theNextOptionIsNeverChosenAsAnAnswer() {
        val s = UssdMenuParser.parse("1. Absa\n2. More banks\n#. Next")
        assertEquals("2", s.nextKey)
        assertNull(s.find(listOf(UssdMenuParser.words("More"))))
    }

    @Test
    fun aQuestionIsNotAMenu() {
        val s = UssdMenuParser.parse("Enter MoMo number of recipient")
        assertFalse(s.isMenu)
        assertTrue(s.asks(Field.PHONE.asked))
        assertFalse(s.asks(Field.AMOUNT.asked))
    }
}
