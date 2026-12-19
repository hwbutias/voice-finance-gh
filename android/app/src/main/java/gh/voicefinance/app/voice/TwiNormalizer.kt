package gh.voicefinance.app.voice

import java.util.Locale

/** Yes or no, in English or Twi. */
enum class YesNo { YES, NO }

/**
 * Twi (and mixed Twi/English) words turned into the plain values the app works with, before
 * any slot is read: currency words, transfer verbs, yes/no and number words. The output is
 * canonical English ("send 20 cedis to Ama"); raw Twi never reaches MTN's screens.
 * Word lists are unreviewed drafts (decision 4), the same as the web app's.
 */
object TwiNormalizer {

    /** Number words, including the short forms people say ("nan", "num"). */
    val NUMBERS: Map<String, Int> = linkedMapOf(
        "hwee" to 0, "baako" to 1, "biako" to 1, "mmienu" to 2, "abien" to 2, "mmiɛnsa" to 3, "mmiensa" to 3, "abiɛsa" to 3,
        "ɛnan" to 4, "enan" to 4, "anan" to 4, "nan" to 4, "enum" to 5, "anum" to 5, "num" to 5, "nsia" to 6, "asia" to 6,
        "nson" to 7, "ason" to 7, "nwɔtwe" to 8, "awɔtwe" to 8, "nkron" to 9, "akron" to 9, "du" to 10,
        "aduonu" to 20, "aduasa" to 30, "aduanan" to 40, "aduonum" to 50, "aduosia" to 60, "aduoson" to 70,
        "aduowɔtwe" to 80, "aduokron" to 90, "ɔha" to 100, "oha" to 100, "ahanu" to 200, "ahaasa" to 300,
        "ahanan" to 400, "ahanum" to 500, "apem" to 1000,
    )

    private val CEDI_WORDS = setOf("cedi", "cedis", "sidi", "ɛsidi", "esidi", "ghana cedis", "ghs", "gh₵")
    private val PESEWA_WORDS = setOf("pesewa", "pesewas", "paswa", "pesewa", "pɛsɛwa")
    private val SEND_VERBS = setOf("soma", "fa", "sendi", "transfer", "send")
    private val TO_WORDS = setOf("kɔma", "koma")
    private val YES = setOf("yes", "yeah", "yep", "ok", "okay", "sure", "aane", "aan", "yoo", "yo", "ɛyɛ", "eye", "send it")
    private val NO = setOf("no", "nope", "cancel", "stop", "daabi", "dabi", "gyae", "mma", "mempɛ")

    private fun words(text: String): List<String> =
        text.lowercase(Locale.ROOT).replace(Regex("[,.!?;:]"), " ").split(Regex("\\s+")).filter { it.isNotEmpty() }

    /** "aane", "Yes", "yoo, send it" → YES; "daabi" → NO; anything else → null. */
    fun yesNo(text: String): YesNo? {
        val w = words(text)
        if (w.isEmpty() || w.size > 4) return null
        val joined = w.joinToString(" ")
        if (NO.any { joined == it || w.contains(it) }) return YesNo.NO
        if (YES.any { joined == it || w.contains(it) }) return YesNo.YES
        return null
    }

    /**
     * Number words in a row, with "ne" (and) between them: "aduonu ne enum" → 25, "ɔha aduonum" → 150.
     * Null when a word isn't a number word.
     */
    fun number(tokens: List<String>): Int? {
        if (tokens.isEmpty()) return null
        var total = 0
        var any = false
        for (t in tokens) {
            if (t == "ne") continue
            val n = NUMBERS[t] ?: t.toIntOrNull() ?: return null
            total += n
            any = true
        }
        return if (any) total else null
    }

    /**
     * The canonical English sentence: "Fa sidi aduonu kɔma Ama" → "send 20 cedis to ama".
     * Number words are only read next to a currency word, so everyday words are never amounts.
     */
    fun normalize(text: String): String {
        val w = words(text).toMutableList()
        val out = mutableListOf<String>()
        var i = 0
        while (i < w.size) {
            val t = w[i]
            when {
                t in CEDI_WORDS || t in PESEWA_WORDS -> {
                    val unit = if (t in PESEWA_WORDS) "pesewas" else "cedis"
                    // "aduonu sidi" / "20 cedis": a number just before the currency word wins.
                    var k = out.size
                    while (k > 0 && (out[k - 1] in NUMBERS || out[k - 1] == "ne" || out[k - 1].toIntOrNull() != null)) k--
                    val before = number(out.subList(k, out.size))
                    if (before != null) {
                        while (out.size > k) out.removeAt(out.lastIndex)
                        out += before.toString()
                        out += unit
                        i++
                        continue
                    }
                    // "sidi aduonu ne enum": otherwise the number follows the currency word.
                    var j = i + 1
                    while (j < w.size && (w[j] in NUMBERS || w[j] == "ne" || w[j].toIntOrNull() != null)) j++
                    val after = number(w.subList(i + 1, j))
                    if (after != null) {
                        out += after.toString(); out += unit; i = j; continue
                    }
                    out += unit
                }
                t in SEND_VERBS -> out += "send"
                t in TO_WORDS -> out += "to"
                else -> out += t
            }
            i++
        }
        return out.joinToString(" ")
    }
}

/**
 * The structured request the USSD engine gets. Always canonical: digits, pesewas, English
 * field names. The recipient name is only for finding a saved contact; it is never typed into MTN.
 */
data class TransferIntent(
    val recipientName: String?,
    val phone: String?,
    val amountPesewas: Long?,
    val reference: String?,
) {
    companion object {
        private val PHONE = Regex("""(?<!\d)(?:\+?233\s?|0)([25]\d(?:\s?\d){7})(?!\d)""")
        private val AMOUNT = Regex("""(\d+(?:\.\d{1,2})?)\s+(cedis|pesewas)""")
        private val TO_NAME = Regex("""\bto\s+([a-zɛɔ][a-zɛɔ'-]+)""")
        private val FOR_REFERENCE = Regex("""\b(?:for|ref|reference)\s+([a-z0-9 ]{1,20})$""")

        /** Reads the slots from a sentence already passed through TwiNormalizer.normalize. */
        fun from(normalized: String): TransferIntent {
            val phone = PHONE.find(normalized)?.let { "0" + it.groupValues[1].replace(" ", "") }
            var pesewas: Long? = null
            for (m in AMOUNT.findAll(normalized)) {
                val v = m.groupValues[1].toBigDecimal()
                val p = if (m.groupValues[2] == "cedis") v.movePointRight(2) else v
                pesewas = (pesewas ?: 0L) + p.toLong()
            }
            val name = TO_NAME.find(normalized)?.groupValues?.get(1)?.takeIf { it.toIntOrNull() == null && it !in setOf("my", "me", "the") }
            val reference = FOR_REFERENCE.find(normalized)?.groupValues?.get(1)?.trim()
            return TransferIntent(name?.replaceFirstChar { it.titlecase(Locale.ROOT) }, phone, pesewas, reference)
        }
    }
}
