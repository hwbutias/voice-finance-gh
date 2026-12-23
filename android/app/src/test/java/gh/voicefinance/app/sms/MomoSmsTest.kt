package gh.voicefinance.app.sms

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class MomoSmsTest {
    private val payment = "Payment made for GHS 20.00 to AMA MENSAH. Current Balance: GHS 130.50. Transaction Id: 123456789."

    @Test
    fun onlyMoMoSendersWhateverTheSpellingOfSpacesAndCase() {
        assertTrue(MomoSms.isMomoSender("MobileMoney"))
        assertTrue(MomoSms.isMomoSender("Mobile Money"))
        assertTrue(MomoSms.isMomoSender("T-CASH"))
        assertTrue(MomoSms.isMomoSender("AT Money"))
        assertFalse(MomoSms.isMomoSender("MTN"))
        assertFalse(MomoSms.isMomoSender("0244123456"))
        assertFalse(MomoSms.isMomoSender("+233244123456"))
        assertFalse(MomoSms.isMomoSender("Ecobank"))
        assertFalse(MomoSms.isMomoSender(null))
    }

    @Test
    fun aMoMoPaymentMessageIsAllowed() = assertTrue(MomoSms.allowed("MobileMoney", payment))

    @Test
    fun otherSendersAreNeverPassedOnEvenIfTheyLookLikeMoMo() {
        assertFalse(MomoSms.allowed("0244123456", payment))
        assertFalse(MomoSms.allowed("Mum", "Send me 50 cedis please"))
    }

    @Test
    fun aPinOrCodeMessageIsDroppedEvenFromAMoMoSender() {
        assertFalse(MomoSms.allowed("MobileMoney", "Your OTP is 482913. Do not share it."))
        assertFalse(MomoSms.allowed("MobileMoney", "Your verification code is 1234"))
        assertFalse(MomoSms.allowed("T-CASH", "Never share your PIN with anyone."))
        assertFalse(MomoSms.allowed("AT Money", "Your one-time password is 9911"))
    }

    @Test
    fun emptyOrHugeMessagesAreDropped() {
        assertFalse(MomoSms.allowed("MobileMoney", ""))
        assertFalse(MomoSms.allowed("MobileMoney", "x".repeat(2001)))
    }
}
