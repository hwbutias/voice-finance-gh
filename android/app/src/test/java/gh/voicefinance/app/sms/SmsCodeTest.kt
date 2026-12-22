package gh.voicefinance.app.sms

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class SmsCodeTest {
    private val host = "voice-finance-test.onrender.com"
    private val sms = "Your Voice Finance code is 482913. It expires in 5 minutes. Never share it; we never call to ask for it.\n\n@voice-finance-test.onrender.com #482913"

    @Test
    fun readsOurCodeFromTheLastLine() = assertEquals("482913", SmsCode.extract(sms, host))

    @Test
    fun ignoresAnotherSitesLine() = assertNull(SmsCode.extract(sms.replace("@voice-finance-test.onrender.com", "@evil.example"), host))

    @Test
    fun neverPicksUpABankOrMomoCode() {
        assertNull(SmsCode.extract("Your MoMo OTP is 482913. Do not share.", host))
        assertNull(SmsCode.extract("482913 is your bank verification code", host))
    }

    @Test
    fun needsSixDigitsAndAHost() {
        assertNull(SmsCode.extract("@voice-finance-test.onrender.com #4829", host))
        assertNull(SmsCode.extract(sms, null))
        assertNull(SmsCode.extract(null, host))
    }
}
