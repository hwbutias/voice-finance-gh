package gh.voicefinance.app

import android.app.Activity
import android.app.AlertDialog
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Intent
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Bundle
import android.view.Gravity
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.widget.Button
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast

/**
 * Test log: shows the steps the USSD engine took and lets a tester share them, with no computer.
 * Opened from the app icon's long-press menu ("Test log"). Debug builds only.
 */
class TestLogActivity : Activity() {
    private lateinit var body: TextView
    private lateinit var scroll: ScrollView

    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        if (!BuildConfig.DEBUG) { finish(); return }
        TestLog.init(this)
        window.statusBarColor = BG
        window.navigationBarColor = BG
        val dp = resources.displayMetrics.density

        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(BG)
            setPadding((20 * dp).toInt(), (24 * dp).toInt(), (20 * dp).toInt(), (16 * dp).toInt())
        }
        root.addView(TextView(this).apply {
            text = "Test log"
            textSize = 24f
            setTypeface(typeface, Typeface.BOLD)
            setTextColor(Color.WHITE)
        })
        root.addView(TextView(this).apply {
            text = "The steps the app took on MTN's menus. It never holds your PIN, and long numbers " +
                "are shortened to their last 3 digits. To test: send 1 cedi from the app, press Cancel " +
                "when MTN asks for your PIN, then come back here and tap Share."
            textSize = 14f
            setTextColor(MUTED)
            setPadding(0, (6 * dp).toInt(), 0, (14 * dp).toInt())
        })

        val buttons = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
        buttons.addView(button("Share", primary = true) { share() }, weight())
        buttons.addView(button("Copy") { copy() }, weight(8 * dp))
        buttons.addView(button("Clear") { confirmClear() }, weight(8 * dp))
        root.addView(buttons)

        body = TextView(this).apply {
            typeface = Typeface.MONOSPACE
            textSize = 12f
            setTextColor(TEXT)
            setTextIsSelectable(true)
            setPadding((12 * dp).toInt(), (12 * dp).toInt(), (12 * dp).toInt(), (12 * dp).toInt())
        }
        scroll = ScrollView(this).apply {
            background = GradientDrawable().apply { setColor(PANEL); cornerRadius = 12 * dp }
            addView(body)
        }
        root.addView(scroll, LinearLayout.LayoutParams(MATCH_PARENT, 0, 1f).apply { topMargin = (14 * dp).toInt() })
        setContentView(root)
    }

    override fun onResume() {
        super.onResume()
        if (::body.isInitialized) show()
    }

    private fun show() {
        val lines = TestLog.lines()
        body.text = if (lines.isEmpty()) "Nothing yet. Send 1 cedi from the app, cancel at the PIN, then come back." else lines.joinToString("\n")
        scroll.post { scroll.fullScroll(ScrollView.FOCUS_DOWN) }
    }

    private fun share() {
        if (TestLog.lines().isEmpty()) { toast("Nothing to share yet"); return }
        val send = Intent(Intent.ACTION_SEND).apply {
            type = "text/plain"
            putExtra(Intent.EXTRA_SUBJECT, "Voice Finance test log")
            putExtra(Intent.EXTRA_TEXT, TestLog.report(this@TestLogActivity))
        }
        startActivity(Intent.createChooser(send, "Share test log"))
    }

    private fun copy() {
        if (TestLog.lines().isEmpty()) { toast("Nothing to copy yet"); return }
        val clip = getSystemService(ClipboardManager::class.java)
        clip.setPrimaryClip(ClipData.newPlainText("Voice Finance test log", TestLog.report(this)))
        toast("Copied")
    }

    private fun confirmClear() {
        AlertDialog.Builder(this)
            .setMessage("Clear the test log?")
            .setPositiveButton("Clear") { _, _ -> TestLog.clear(); show() }
            .setNegativeButton("Keep", null)
            .show()
    }

    private fun toast(text: String) = Toast.makeText(this, text, Toast.LENGTH_SHORT).show()

    private fun button(label: String, primary: Boolean = false, onTap: () -> Unit) = Button(this).apply {
        text = label
        isAllCaps = false
        textSize = 15f
        gravity = Gravity.CENTER
        setTextColor(if (primary) BG else Color.WHITE)
        background = GradientDrawable().apply {
            setColor(if (primary) ACCENT else PANEL)
            cornerRadius = 999f
        }
        setOnClickListener { onTap() }
    }

    private fun weight(start: Float = 0f) =
        LinearLayout.LayoutParams(0, WRAP_CONTENT, 1f).apply { marginStart = start.toInt() }

    private companion object {
        val BG = Color.parseColor("#080d25")
        val PANEL = Color.parseColor("#141a3a")
        val TEXT = Color.parseColor("#e6e9f5")
        val MUTED = Color.parseColor("#a3a9c7")
        val ACCENT = Color.parseColor("#f5c542")
    }
}
