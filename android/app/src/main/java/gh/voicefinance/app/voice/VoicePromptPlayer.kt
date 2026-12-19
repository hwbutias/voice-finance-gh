package gh.voicefinance.app.voice

import android.content.Context
import android.media.MediaPlayer
import android.speech.tts.TextToSpeech
import android.util.Base64
import gh.voicefinance.app.UssdSession
import java.io.File
import java.util.Locale
import java.util.concurrent.Executors

/** Says the app's lines. Fixed lines play offline; Twi with names or numbers in it uses the server's Twi voice. */
interface VoicePromptPlayer {
    fun play(key: PromptKey, language: VoiceLanguage, values: PromptValues = PromptValues(), done: () -> Unit = {})
    fun stop()
}

/**
 * 1. A bundled recording res/raw/<language>_<key>.mp3, when one is in the app (none yet: they
 *    need a Twi speaker to record them) and the line has no names or numbers in it.
 * 2. Twi: the server's Twi voice (Khaya, through our server; no key in the app).
 * 3. Otherwise, or when the server can't: the phone's own voice reading the text.
 */
class LayeredPromptPlayer(
    private val context: Context,
    private val tts: TextToSpeech,
    private val speech: KhayaSpeechClient?,
) : VoicePromptPlayer {

    private val io = Executors.newSingleThreadExecutor()
    private var player: MediaPlayer? = null

    override fun play(key: PromptKey, language: VoiceLanguage, values: PromptValues, done: () -> Unit) {
        stop()
        val text = PromptText.text(key, language, values)
        val fixed = values == PromptValues()
        if (fixed) {
            val raw = context.resources.getIdentifier("${language.name.lowercase(Locale.ROOT)}_${key.name.lowercase(Locale.ROOT)}", "raw", context.packageName)
            if (raw != 0) {
                player = MediaPlayer.create(context, raw)?.apply { setOnCompletionListener { done() }; start() }
                if (player != null) return
            }
        }
        if (language == VoiceLanguage.TWI && speech != null) {
            io.execute {
                val audio = speech.say(text, language)
                if (audio != null) playBytes(audio, done) else phoneVoice(text, language, done)
            }
            return
        }
        phoneVoice(text, language, done)
    }

    private fun playBytes(audio: KhayaSpeechClient.Audio, done: () -> Unit) {
        val file = File.createTempFile("vf-say", if (audio.type.contains("wav")) ".wav" else ".mp3", context.cacheDir)
        file.writeBytes(audio.bytes)
        player = MediaPlayer().apply {
            setDataSource(file.absolutePath)
            setOnCompletionListener { file.delete(); done() }
            prepare()
            start()
        }
    }

    private fun phoneVoice(text: String, language: VoiceLanguage, done: () -> Unit) {
        // The phone has no Twi voice: Twi text is shown on screen and read as best it can.
        tts.language = Locale.forLanguageTag(if (language == VoiceLanguage.TWI) "en-GH" else language.locale)
        tts.speak(text, TextToSpeech.QUEUE_FLUSH, null, "vf-prompt")
        done()
    }

    override fun stop() {
        player?.runCatching { stop(); release() }
        player = null
        tts.stop()
    }
}

/**
 * Twi speech through our own server (the Khaya key stays there):
 *   POST {base}/api/speech/say         {text, language}  → {audio (base64), type}
 *   POST {base}/api/speech/transcribe?language=twi   raw audio/wav  → {text}
 * See docs/ANDROID-VOICE-PROXY.md. Never records or sends audio while MTN asks for the PIN.
 */
class KhayaSpeechClient(
    private val baseUrl: String,
    private val sessionToken: () -> String?,
    private val micAllowed: () -> Boolean = { !UssdSession.pausedAtPin() },
) {
    class Audio(val bytes: ByteArray, val type: String)

    /** Spoken audio for a line, or null (not switched on, busy, offline). */
    fun say(text: String, language: VoiceLanguage): Audio? = runCatching {
        val body = org.json.JSONObject().put("text", text.take(400)).put("language", language.khaya).toString()
        val res = post("/api/speech/say", "application/json", body.toByteArray()) ?: return null
        val json = org.json.JSONObject(res)
        Audio(Base64.decode(json.getString("audio"), Base64.DEFAULT), json.optString("type", "audio/mpeg"))
    }.getOrNull()

    /** Twi speech to text; null when not allowed now (PIN), not switched on, or not understood. */
    fun transcribe(wav: ByteArray, language: VoiceLanguage): String? {
        if (!micAllowed()) return null
        return runCatching {
            val res = post("/api/speech/transcribe?language=${language.khaya}", "audio/wav", wav) ?: return null
            org.json.JSONObject(res).optString("text").ifBlank { null }
        }.getOrNull()
    }

    private fun post(path: String, type: String, body: ByteArray): String? {
        val conn = java.net.URL(baseUrl.trimEnd('/') + path).openConnection() as java.net.HttpURLConnection
        try {
            conn.requestMethod = "POST"
            conn.connectTimeout = 8_000
            conn.readTimeout = 15_000
            conn.doOutput = true
            conn.setRequestProperty("Content-Type", type)
            sessionToken()?.let { conn.setRequestProperty("Authorization", "Bearer $it") }
            conn.outputStream.use { it.write(body) }
            if (conn.responseCode != 200) return null
            return conn.inputStream.bufferedReader().use { it.readText() }
        } finally {
            conn.disconnect()
        }
    }
}
