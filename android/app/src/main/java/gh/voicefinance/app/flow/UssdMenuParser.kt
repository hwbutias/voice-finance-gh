package gh.voicefinance.app.flow

import java.util.Locale

/** One numbered line of a USSD menu: what to reply ("1", "#", "99") and its words. */
data class MenuOption(val index: String, val label: String)

/**
 * A USSD screen split into its numbered options and the rest (the question and any notes).
 * nextKey is what to reply to see the next page ("#", "99", "00"), when the screen offers one.
 */
data class ParsedScreen(
    val raw: String,
    val options: List<MenuOption>,
    val prompt: String,
    val nextKey: String?,
) {
    val isMenu: Boolean get() = options.isNotEmpty()

    /** The first option whose words match one of the patterns, in pattern order. */
    fun find(patterns: List<Regex>): MenuOption? {
        for (p in patterns) {
            options.firstOrNull { it.index != nextKey && p.containsMatchIn(UssdMenuParser.normal(it.label)) }?.let { return it }
        }
        return null
    }

    /** Whether the question (not a menu option) matches. */
    fun asks(pattern: Regex): Boolean = pattern.containsMatchIn(prompt.lowercase(Locale.ROOT))
}

/**
 * Reads MTN's USSD screens. Never uses fixed menu numbers: every screen is parsed into
 * (index, label) lines and options are chosen by their words.
 */
object UssdMenuParser {

    /** "1. Transfer Money", "2) MoMo User", "3:Airtime", "4 - Bundles", "#. Next", "99) More", "00 Back". */
    private val OPTION = Regex("""^\s*(\d{1,2}|#|\*)\s*(?:[).:\-]\s*|\s+)(.+?)\s*$""")

    /** An option that pages forward. */
    private val NEXT_LABEL = Regex("""^(next|more|next page|more options|see more|>>|>|forward)\b""")

    /** A line (not an option) that says which key pages forward: "# for next", "Reply # for more", "Press 99 for more". */
    private val NEXT_HINT = Regex("""(?:reply|press|enter|send|dial)?\s*(#|\*|\d{2})\s*(?:for|to see|=|:|-)?\s*(?:the\s+)?(?:next|more)\b""", RegexOption.IGNORE_CASE)

    fun parse(screen: String?): ParsedScreen {
        val raw = screen?.trim().orEmpty()
        val options = mutableListOf<MenuOption>()
        val prompt = StringBuilder()
        var nextKey: String? = null
        for (line in raw.split(Regex("\\r?\\n"))) {
            val trimmed = line.trim()
            if (trimmed.isEmpty()) continue
            val m = OPTION.matchEntire(trimmed)
            val index = m?.groupValues?.get(1)
            val label = m?.groupValues?.get(2)
            // A bare amount like "5 cedis" or a sentence starting with a number is not an option:
            // options have a separator, or a single word-ish label after the number.
            val hint = NEXT_HINT.find(trimmed)
            if (label != null && hint != null && Regex("""^(for|to see|to|=|:|-)\b""").containsMatchIn(label.lowercase(Locale.ROOT))) {
                // "# for next", "99 to see more": says which key pages forward; not an option.
                if (nextKey == null) nextKey = hint.groupValues[1]
                prompt.append(trimmed).append('\n')
            } else if (index != null && label != null && looksLikeOption(trimmed, index)) {
                options += MenuOption(index, label)
                if (nextKey == null && NEXT_LABEL.containsMatchIn(normal(label))) nextKey = index
            } else {
                prompt.append(trimmed).append('\n')
                if (nextKey == null) NEXT_HINT.find(trimmed)?.let { nextKey = it.groupValues[1] }
            }
        }
        return ParsedScreen(raw, options, prompt.toString().trim(), nextKey)
    }

    private fun looksLikeOption(line: String, index: String): Boolean {
        val afterIndex = line.removePrefix(index).trimStart()
        if (afterIndex.isEmpty()) return false
        // "1. X", "1) X", "1: X", "1- X" are always options; "1 X" only when X starts with a letter.
        return afterIndex[0] in ".):-" || afterIndex[0].isLetter()
    }

    /** Lower case, letters and digits only, single spaces: "MoMo User (Free)" → "momo user free". */
    fun normal(s: String): String = s.lowercase(Locale.ROOT).replace(Regex("[^a-z0-9]+"), " ").trim()

    /** A whole-words pattern over normal() text: words("Other Networks") matches "other networks", "other network(s)". */
    fun words(vararg alternatives: String): Regex =
        Regex(alternatives.joinToString("|") { "\\b" + normal(it).replace(" ", "\\s+") + "\\b" })
}
