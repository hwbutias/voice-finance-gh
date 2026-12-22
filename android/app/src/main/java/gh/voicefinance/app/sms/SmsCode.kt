package gh.voicefinance.app.sms

/**
 * Reads our own sign-in code out of an SMS the person chose to share. Only an SMS whose last line is
 * "@<our site> #123456" counts (the server writes it, see signInText in src/server/live.ts), so a
 * bank's or MoMo's one-time code is never picked up, even if the person shares the wrong message.
 */
object SmsCode {
    fun extract(message: String?, host: String?): String? {
        if (message == null || host.isNullOrBlank()) return null
        val last = message.trim().lines().lastOrNull()?.trim() ?: return null
        val m = Regex("^@([^\\s#]+)\\s+#(\\d{6})$").find(last) ?: return null
        return if (m.groupValues[1].equals(host, ignoreCase = true)) m.groupValues[2] else null
    }
}
