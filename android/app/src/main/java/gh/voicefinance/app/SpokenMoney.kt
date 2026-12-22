package gh.voicefinance.app

import java.text.NumberFormat
import java.util.Locale

/**
 * MTN's screens write amounts as "GHS200.00", "GHS 5.50" or "200.00 GHS", which a phone's
 * voice reads as "Ghana cedis 200". Before anything is spoken, every amount becomes the way
 * people say it: the number first, then the currency ("200 Ghana cedis", "5 Ghana cedis
 * 50 pesewas"). The same wording as the web app's sayMoney().
 */
object SpokenMoney {
    private const val WHOLE = """(\d{1,3}(?:,\d{3})+|\d+)"""
    private val CURRENCY_FIRST = Regex("""(?:GH₵|GH¢|GHS|GHC|Ghc|Ghs|₵|¢)\s?$WHOLE(?:\.(\d{1,2}))?(?!\d)""")
    private val NUMBER_FIRST = Regex("""(?<![\d.,])$WHOLE(?:\.(\d{1,2}))?\s?(?:GHS|GHC|GH₵|cedis|cedi)\b""", RegexOption.IGNORE_CASE)

    @JvmStatic
    fun say(text: String): String {
        val words = { m: MatchResult -> amount(m.groupValues[1], m.groupValues[2]) }
        return NUMBER_FIRST.replace(CURRENCY_FIRST.replace(text, words), words)
    }

    private fun amount(whole: String, fraction: String): String {
        val digits = whole.replace(",", "")
        val cedis = digits.toLongOrNull() ?: return whole
        val pesewas = if (fraction.isEmpty()) 0 else fraction.padEnd(2, '0').take(2).toInt()
        val c = when (cedis) {
            0L -> ""
            1L -> "1 Ghana cedi"
            else -> "${NumberFormat.getIntegerInstance(Locale.US).format(cedis)} Ghana cedis"
        }
        val p = when (pesewas) {
            0 -> ""
            1 -> "1 pesewa"
            else -> "$pesewas pesewas"
        }
        return listOf(c, p).filter { it.isNotEmpty() }.joinToString(" ").ifEmpty { "0 Ghana cedis" }
    }
}
