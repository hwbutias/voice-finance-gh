package gh.voicefinance.app

import android.content.Context
import android.os.Build
import android.provider.Settings
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * The lines of a test log, kept in order, at most [max] of them. Pure Kotlin, so it is unit-tested.
 *
 * Every line goes through [safe] first: long digit runs (phone, account and merchant numbers) are
 * cut to their last 3 digits, so a shared log never carries someone's full number.
 */
class TestLogBuffer(private val max: Int = 1000) {
    private val lines = ArrayDeque<String>()

    @Synchronized
    fun add(line: String) {
        lines.addLast(safe(line))
        while (lines.size > max) lines.removeFirst()
    }

    @Synchronized
    fun load(saved: List<String>) {
        lines.clear()
        saved.takeLast(max).forEach { lines.addLast(it) }
    }

    @Synchronized
    fun all(): List<String> = lines.toList()

    @Synchronized
    fun clear() = lines.clear()

    companion object {
        private val LONG_DIGITS = Regex("\\d{6,}")

        /** "0244001250" becomes "•••250"; short numbers (amounts, menu options, *170#) stay. */
        fun safe(line: String): String =
            LONG_DIGITS.replace(line.replace('\n', '/')) { "•••" + it.value.takeLast(3) }
    }
}

/**
 * The in-app test log: the same lines as `adb logcat -s VF-USSD` (see [UssdLog]), kept on the phone
 * so a tester with no computer can share them from the Test log screen. Debug builds only, like
 * UssdLog. It holds menu words and the app's decisions: never a PIN, never what was typed into a
 * PIN box, never the PIN screen's text.
 */
object TestLog {
    private const val FILE = "test-log.txt"
    private val buffer = TestLogBuffer()
    private var file: File? = null
    private val time = SimpleDateFormat("HH:mm:ss", Locale.US)

    @JvmStatic
    @Synchronized
    fun init(context: Context) {
        if (file != null || !BuildConfig.DEBUG) return
        val f = File(context.applicationContext.filesDir, FILE)
        file = f
        if (f.exists()) buffer.load(f.readLines())
    }

    @JvmStatic
    @Synchronized
    fun add(line: String) {
        if (!BuildConfig.DEBUG) return
        buffer.add(time.format(Date()) + " " + line)
        save()
    }

    @JvmStatic
    fun lines(): List<String> = buffer.all()

    @JvmStatic
    @Synchronized
    fun clear() {
        buffer.clear()
        save()
    }

    /** What gets shared: a short header about the phone (no personal details), then the lines. */
    @JvmStatic
    fun report(context: Context): String {
        val on = (Settings.Secure.getString(context.contentResolver, Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES) ?: "")
            .contains(context.packageName)
        val header = listOf(
            "Voice Finance test log",
            "App ${BuildConfig.VERSION_NAME} (${BuildConfig.VERSION_CODE})",
            "Phone ${Build.MANUFACTURER} ${Build.MODEL}, Android ${Build.VERSION.RELEASE}",
            "Fill in MTN menus: " + if (on) "on" else "off",
            "Saved " + SimpleDateFormat("yyyy-MM-dd HH:mm", Locale.US).format(Date()),
            "",
        )
        return (header + lines()).joinToString("\n")
    }

    private fun save() {
        val f = file ?: return
        try {
            f.writeText(buffer.all().joinToString("\n"))
        } catch (_: Exception) {
            // A full disk must never stop a payment flow; the log is only a test aid.
        }
    }
}
