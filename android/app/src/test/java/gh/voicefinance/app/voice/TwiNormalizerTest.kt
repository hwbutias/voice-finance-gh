package gh.voicefinance.app.voice

import gh.voicefinance.app.flow.ConfirmationSummary
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class TwiNormalizerTest {

    @Test
    fun yesAndNoInEitherLanguage() {
        for (w in listOf("Aane", "yes", "Yoo", "aane, send it", "OK")) assertEquals(w, YesNo.YES, TwiNormalizer.yesNo(w))
        for (w in listOf("Daabi", "no", "cancel", "daabi gyae")) assertEquals(w, YesNo.NO, TwiNormalizer.yesNo(w))
        assertNull(TwiNormalizer.yesNo("send 20 cedis to Ama for food please"))
        assertNull(TwiNormalizer.yesNo("hmm"))
    }

    @Test
    fun turnsTwiAndMixedSentencesIntoCanonicalEnglish() {
        assertEquals("send 20 cedis to ama", TwiNormalizer.normalize("Send 20 cedis kɔma Ama"))
        assertEquals("send 20 cedis to ama", TwiNormalizer.normalize("Fa sidi aduonu kɔma Ama"))
        assertEquals("send 25 cedis to kofi", TwiNormalizer.normalize("Soma ɛsidi aduonu ne enum kɔma Kofi"))
        assertEquals("send 100 cedis to yaw", TwiNormalizer.normalize("soma ɔha sidi koma Yaw"))
        assertEquals("send 50 pesewas to esi", TwiNormalizer.normalize("fa paswa aduonum kɔma Esi"))
        assertEquals("send 4 cedis to ama", TwiNormalizer.normalize("fa nan sidi kɔma ama"))
    }

    @Test
    fun numberWordsAreOnlyAmountsNextToACurrencyWord() {
        // "baako" here is just a word in a sentence, not an amount.
        assertEquals("me ba baako", TwiNormalizer.normalize("me ba baako"))
        assertEquals(15, TwiNormalizer.number(listOf("du", "ne", "enum")))
        assertNull(TwiNormalizer.number(listOf("du", "Ama")))
    }

    @Test
    fun readsTheStructuredSlots() {
        assertEquals(TransferIntent("Ama", null, 2000, null), TransferIntent.from(TwiNormalizer.normalize("Fa sidi aduonu kɔma Ama")))
        assertEquals(
            TransferIntent(null, "0244001250", 2050, "food"),
            TransferIntent.from(TwiNormalizer.normalize("send 20 cedis 50 pesewas to 024 400 1250 for food")),
        )
        assertEquals("0244001250", TransferIntent.from("send 5 cedis to +233244001250").phone)
    }

    @Test
    fun confirmationsReadDigitsOneByOne() {
        assertEquals("hwee mmienu ɛnan, ɛnan hwee hwee, baako mmienu enum hwee", SpokenDigits.digits("0244001250", VoiceLanguage.TWI))
        assertEquals("zero two four, four zero zero, one two five zero", SpokenDigits.digits("024 400 1250", VoiceLanguage.EN))
        assertEquals("sidi mmienu hwee", SpokenDigits.amount(2000, VoiceLanguage.TWI))
        assertEquals("two zero cedis, five zero pesewas", SpokenDigits.amount(2050, VoiceLanguage.EN))
        assertEquals("sidi mmienu", SpokenDigits.printedMoney("GHS 2.00", VoiceLanguage.TWI))
    }

    @Test
    fun thePinLineReadsMtnsLiveNameAndOnlyWhatMtnPrinted() {
        val summary = ConfirmationSummary("ZELIA AWINI", "GHS 2.00", "GHS 0.00", null, "GHS 2.00")
        val twi = PromptText.text(PromptKey.PIN_HANDOFF, VoiceLanguage.TWI, PromptValues(summary = summary))
        assertTrue(twi.startsWith("MTN kyerɛ: ZELIA AWINI, sidi mmienu, ka sidi hwee, ne nyinaa sidi mmienu."))
        assertFalse(twi.contains("towtua")) // no tax printed: none said
        val en = PromptText.text(PromptKey.PIN_HANDOFF, VoiceLanguage.EN, PromptValues(summary = summary))
        assertTrue(en.contains("I never see or type your PIN"))
    }

    @Test
    fun everyPromptHasTextInBothLanguages() {
        for (key in PromptKey.entries) for (lang in VoiceLanguage.entries) {
            assertTrue("$key $lang", PromptText.text(key, lang, PromptValues(phone = "0244001250", amountPesewas = 200, mtnText = "x")).isNotBlank())
        }
    }
}
