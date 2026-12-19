package gh.voicefinance.app.voice

import android.content.Context

/** The language the app speaks. Either language understands mixed Twi and English. */
enum class VoiceLanguage(val khaya: String, val locale: String) {
    EN("eng", "en-GH"),
    TWI("twi", "ak-GH"),
}

/** The chosen language, kept in the phone's preferences. */
class LanguagePrefs(context: Context) {
    private val prefs = context.applicationContext.getSharedPreferences("vf_voice", Context.MODE_PRIVATE)

    var language: VoiceLanguage
        get() = VoiceLanguage.entries.firstOrNull { it.name == prefs.getString(KEY, null) } ?: VoiceLanguage.EN
        set(value) { prefs.edit().putString(KEY, value.name).apply() }

    private companion object {
        const val KEY = "language"
    }
}
