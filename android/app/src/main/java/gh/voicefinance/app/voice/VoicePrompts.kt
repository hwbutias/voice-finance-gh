package gh.voicefinance.app.voice

import gh.voicefinance.app.flow.ConfirmationSummary

/**
 * Every fixed line the app says around MTN's menu. A bundled recording can be added for any key
 * as res/raw/<language>_<key in lower case>.mp3 (e.g. twi_pin_handoff.mp3); until then the line
 * is spoken from its text. Twi lines are unreviewed drafts (decision 4).
 */
enum class PromptKey {
    CONFIRM_SEND,
    SAY_YES_OR_NO,
    CANCELLED,
    SAY_AGAIN,
    PROGRESS_WORKING,
    PIN_HANDOFF,
    RESULT,
    LOST,
    CARRIER_ERROR,
    PENDING_CHECK_APPROVALS,
    BLOCKED_SENSITIVE,
}

/** Values a line fills in. Amounts in pesewas; names exactly as MTN printed them. */
data class PromptValues(
    val phone: String? = null,
    val amountPesewas: Long? = null,
    val reference: String? = null,
    val summary: ConfirmationSummary? = null,
    val mtnText: String? = null,
)

/** Numbers read one digit at a time, in each language: "024 400 1250" → "zero two four, four zero zero, ...". */
object SpokenDigits {
    private val EN = listOf("zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine")
    private val TWI = listOf("hwee", "baako", "mmienu", "mmiɛnsa", "ɛnan", "enum", "nsia", "nson", "nwɔtwe", "nkron")

    fun digits(value: String, language: VoiceLanguage): String {
        val names = if (language == VoiceLanguage.TWI) TWI else EN
        val d = value.filter { it.isDigit() }
        // Phone numbers in the 3-3-4 groups people say them in; other numbers in threes.
        val groups = if (d.length == 10 && d.startsWith("0")) listOf(d.substring(0, 3), d.substring(3, 6), d.substring(6))
            else d.chunked(3)
        return groups.joinToString(", ") { g -> g.map { names[it - '0'] }.joinToString(" ") }
    }

    /** 2550 pesewas → "two five cedis, five zero pesewas" (digit by digit, as asked for confirmations). */
    fun amount(pesewas: Long, language: VoiceLanguage): String {
        val cedis = digits((pesewas / 100).toString(), language)
        val rest = pesewas % 100
        val twi = language == VoiceLanguage.TWI
        val cediWord = if (twi) "sidi" else "cedis"
        if (rest == 0L) return if (twi) "$cediWord $cedis" else "$cedis $cediWord"
        val pes = digits("%02d".format(rest), language)
        return if (twi) "$cediWord $cedis, pesewa $pes" else "$cedis $cediWord, $pes pesewas"
    }

    /** "GHS 2.00" as printed by MTN → digits read one by one. */
    fun printedMoney(printed: String, language: VoiceLanguage): String {
        val m = Regex("""(\d[\d,]*)(?:\.(\d{1,2}))?""").find(printed) ?: return printed
        val cedis = m.groupValues[1].replace(",", "").toLong()
        val pes = m.groupValues[2].padEnd(2, '0').ifEmpty { "00" }.toLong()
        return amount(cedis * 100 + pes, language)
    }
}

/** The text of each line, in each language. */
object PromptText {

    fun text(key: PromptKey, language: VoiceLanguage, v: PromptValues = PromptValues()): String {
        val twi = language == VoiceLanguage.TWI
        val phone = v.phone?.let { SpokenDigits.digits(it, language) }.orEmpty()
        val amount = v.amountPesewas?.let { SpokenDigits.amount(it, language) }.orEmpty()
        return when (key) {
            PromptKey.CONFIRM_SEND -> if (twi)
                "Mesrɛ wo, si so dua: memfa $amount nkɔma $phone${v.reference?.let { ", nkyerɛkyerɛmu $it" }.orEmpty()}, wɔ wo MTN MoMo so? Ka aane anaa daabi. Mɛgyina wɔ PIN no so ama wo."
                else "Please confirm: send $amount to $phone${v.reference?.let { ", reference $it" }.orEmpty()}, with your MTN MoMo. Say yes or no. I'll stop at the PIN for you."
            PromptKey.SAY_YES_OR_NO -> if (twi) "Ka aane na yɛasoma, anaa daabi na yɛagyae." else "Say yes to send, or no to cancel."
            PromptKey.CANCELLED -> if (twi) "Yɛagyae. Biribiara nkɔɔ." else "Cancelled. Nothing was sent."
            PromptKey.SAY_AGAIN -> if (twi) "Mante aseɛ yie. San ka bio." else "I didn't catch that. Please say it again."
            PromptKey.PROGRESS_WORKING -> if (twi) "Meretumi MTN menu no…" else "Going through MTN's menu…"
            PromptKey.PIN_HANDOFF -> pinHandoff(language, v.summary, v.mtnText)
            PromptKey.RESULT -> (if (twi) "MTN se: " else "MTN says: ") + v.mtnText.orEmpty()
            PromptKey.LOST -> if (twi) "Mantumi anni MTN menu no akyi. Yɛ sɛ wo ara kɔ so wɔ MTN screen no so." else "I couldn't follow MTN's menu. Please carry on yourself on MTN's screen."
            PromptKey.CARRIER_ERROR -> (if (twi) "MTN ampene. Biribiara nkɔɔ. " else "MTN said no. Nothing was sent. ") + v.mtnText.orEmpty()
            PromptKey.PENDING_CHECK_APPROVALS -> if (twi)
                "MTN session no gyaee wɔ sika dodoɔ no akyi. Ebia sika no kɔeɛ anaa ɛnkɔeɛ. Ansa na wobɛsan asoma bio, hwɛ *170# → My Wallet → My Approvals. Merensan nsoma bio me ara."
                else "MTN's session broke after the amount. The money may or may not have gone. Before trying again, check *170# → My Wallet → My Approvals. I won't send it again by myself."
            PromptKey.BLOCKED_SENSITIVE -> if (twi) "Menyɛ eyi da. Yɛ no wo ara wɔ *170# mu." else "I never do that. Please do it yourself in *170#."
        }
    }

    /**
     * At the PIN: MTN's live recipient name and amounts, digits read one by one. Values MTN didn't
     * print are left out, never filled in from a fee table.
     */
    private fun pinHandoff(language: VoiceLanguage, s: ConfirmationSummary?, mtnText: String?): String {
        val twi = language == VoiceLanguage.TWI
        val parts = mutableListOf<String>()
        s?.name?.let { parts += it }
        s?.amount?.let { parts += SpokenDigits.printedMoney(it, language) }
        s?.fee?.let { parts += (if (twi) "ka " else "fee ") + SpokenDigits.printedMoney(it, language) }
        s?.tax?.let { parts += (if (twi) "towtua " else "tax ") + SpokenDigits.printedMoney(it, language) }
        s?.total?.let { parts += (if (twi) "ne nyinaa " else "total ") + SpokenDigits.printedMoney(it, language) }
        val shown = if (parts.isNotEmpty()) parts.joinToString(", ") else mtnText.orEmpty()
        return if (twi) "MTN kyerɛ: $shown. Sɛ ɛteɛ a, kyerɛw wo PIN. Sɛ ɛnteɛ a, mia Cancel. Minhu wo PIN da, na menkyerɛw nso."
            else "MTN shows: $shown. If that's right, enter your PIN. If not, press Cancel. I never see or type your PIN."
    }
}
