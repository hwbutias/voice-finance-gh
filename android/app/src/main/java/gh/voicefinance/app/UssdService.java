package gh.voicefinance.app;

import android.accessibilityservice.AccessibilityService;
import android.graphics.Color;
import android.graphics.PixelFormat;
import android.graphics.drawable.GradientDrawable;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.speech.tts.TextToSpeech;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.WindowManager;
import android.view.accessibility.AccessibilityEvent;
import android.view.accessibility.AccessibilityNodeInfo;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.regex.Pattern;

/**
 * Goes through MTN's USSD screens for the person, while the app has a session armed (UssdSession):
 * reads each screen, types the answer UssdDriver gives, and presses Send. At the PIN it stops and
 * says so; the person types the PIN. It never reads what is typed into the box, so it never sees
 * the PIN, and it only looks at the phone's own USSD window.
 */
public class UssdService extends AccessibilityService implements UssdSession.Starter {

    /** Packages that show USSD screens on common Android phones. */
    private static final String[] PHONE_PACKAGES = {
        "com.android.phone",
        "com.samsung.android.app.telephonyui",
        "com.android.stk",
        "com.android.server.telecom",
    };
    private static final Pattern WAITING = Pattern.compile("running|please wait|loading|sending|processing", Pattern.CASE_INSENSITIVE);
    private static final Pattern SEND_BUTTON = Pattern.compile("^(send|reply|answer|ok|submit|respond)$", Pattern.CASE_INSENSITIVE);
    private static final Pattern NOT_SEND = Pattern.compile("cancel|dismiss|close|end", Pattern.CASE_INSENSITIVE);

    private static volatile boolean running = false;

    private final Handler main = new Handler(Looper.getMainLooper());
    private final Runnable check = this::checkScreen;
    private String lastSeen;
    private String lastSessionId;
    private TextToSpeech tts;
    private boolean ttsReady = false;
    private WindowManager windows;
    private LinearLayout card;
    private TextView cardTitle, cardLines;
    private final StringBuilder steps = new StringBuilder();
    private final Runnable hideCard = this::hideCard;

    /** Whether the person turned the service on in Accessibility settings. */
    public static boolean isOn() { return running; }

    @Override
    protected void onServiceConnected() {
        running = true;
        tts = new TextToSpeech(this, status -> ttsReady = status == TextToSpeech.SUCCESS);
        windows = getSystemService(WindowManager.class);
        UssdSession.setStarter(this);
    }

    @Override
    public void onSessionStarted(UssdSession s) {
        main.post(() -> {
            steps.setLength(0);
            showCard(s.words.title, s.words.working);
            say(s, s.words.working);
        });
    }

    // ---- the status card on top of MTN's screens (an accessibility overlay: no extra permission) ----

    private int dp(int v) { return (int) TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, getResources().getDisplayMetrics()); }

    private void showCard(String title, String lines) {
        main.removeCallbacks(hideCard);
        if (card == null) {
            card = new LinearLayout(this);
            card.setOrientation(LinearLayout.VERTICAL);
            card.setPadding(dp(16), dp(12), dp(16), dp(12));
            GradientDrawable bg = new GradientDrawable();
            bg.setColor(Color.parseColor("#F00E1640"));
            bg.setCornerRadius(dp(18));
            bg.setStroke(dp(1), Color.parseColor("#557FD8FF"));
            card.setBackground(bg);
            cardTitle = new TextView(this);
            cardTitle.setTextColor(Color.parseColor("#7FD8FF"));
            cardTitle.setTextSize(13);
            cardLines = new TextView(this);
            cardLines.setTextColor(Color.WHITE);
            cardLines.setTextSize(15);
            cardLines.setMaxLines(7);
            Button close = new Button(this);
            close.setAllCaps(false);
            close.setTextSize(13);
            close.setOnClickListener(v -> {
                UssdSession.end();
                hideCard();
            });
            card.addView(cardTitle);
            card.addView(cardLines);
            card.addView(close, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, dp(40)));
            WindowManager.LayoutParams lp = new WindowManager.LayoutParams(
                WindowManager.LayoutParams.MATCH_PARENT, WindowManager.LayoutParams.WRAP_CONTENT,
                WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY,
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE | WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL,
                PixelFormat.TRANSLUCENT);
            lp.gravity = Gravity.TOP;
            lp.x = 0;
            lp.y = dp(28);
            lp.horizontalMargin = 0.03f;
            try {
                windows.addView(card, lp);
            } catch (Exception e) {
                card = null;
                return;
            }
        }
        UssdSession s = UssdSession.active();
        ((Button) card.getChildAt(2)).setText(s != null ? s.words.close : "OK");
        cardTitle.setText(title);
        cardLines.setText(lines);
    }

    private void addStep(UssdSession s, String line) {
        if (line == null || line.isEmpty()) return;
        if (steps.length() > 0) steps.append('\n');
        steps.append("✓ ").append(line);
        showCard(s.words.title, s.words.working + "\n" + steps);
    }

    private void hideCard() {
        if (card != null) {
            try {
                windows.removeView(card);
            } catch (Exception ignored) {
            }
            card = null;
        }
    }

    @Override
    public boolean onUnbind(android.content.Intent intent) {
        running = false;
        UssdSession.setStarter(null);
        hideCard();
        if (tts != null) tts.shutdown();
        return super.onUnbind(intent);
    }

    @Override
    public void onInterrupt() {}

    @Override
    public void onAccessibilityEvent(AccessibilityEvent event) {
        if (UssdSession.active() == null || event.getPackageName() == null) return;
        boolean phone = isPhone(event.getPackageName());
        // Which package shows USSD on this phone (Tecno, Infinix, Xiaomi... differ): debug log only.
        UssdLog.i("UssdService", "event type=" + event.getEventType() + " pkg=" + event.getPackageName() + " class=" + event.getClassName() + " phonePackage=" + phone);
        if (!phone) return;
        main.removeCallbacks(check);
        main.postDelayed(check, 350);
    }

    private static boolean isPhone(CharSequence pkg) {
        if (pkg == null) return false;
        for (String p : PHONE_PACKAGES) if (p.contentEquals(pkg)) return true;
        return false;
    }

    private void checkScreen() {
        UssdSession s = UssdSession.active();
        if (s == null) return;
        if (!s.id.equals(lastSessionId)) {
            lastSessionId = s.id;
            lastSeen = null;
        }
        AccessibilityNodeInfo root = getRootInActiveWindow();
        if (root == null || !isPhone(root.getPackageName())) return;
        String text = screenText(root);
        if (text.isEmpty() || text.equals(lastSeen)) return;
        AccessibilityNodeInfo box = find(root, true);
        if (box == null && WAITING.matcher(text).find()) return; // "USSD code running…"
        lastSeen = text;

        if (s.readOnly || s.stage == UssdSession.Stage.AWAIT_RESULT) {
            if (text.equals(s.pinScreen)) return;
            UssdSession.report(s.id, "result", text);
            showCard(s.words.title, s.words.result + "\n" + text);
            say(s, s.speakResult ? s.words.result + " " + text : s.words.result.replaceAll("[:：]\\s*$", "") + ".");
            UssdSession.end();
            main.postDelayed(hideCard, 15_000);
            return;
        }
        boolean password = hasPassword(root);
        UssdDriver.Action action = s.driver.next(text, password);
        // Never the typed value or anything from a PIN screen: only what was decided.
        UssdLog.i("UssdService", "screen pkg=" + root.getPackageName() + " box=" + (box != null) + " password=" + password + " action=" + action.kind + (action.what != null ? " step=" + action.what : ""));
        switch (action.kind) {
            case PIN: {
                s.stage = UssdSession.Stage.AWAIT_RESULT;
                s.pinScreen = text;
                UssdSession.report(s.id, "pin", text);
                String shown = UssdDriver.withoutPinQuestion(text);
                showCard(s.words.title, s.words.pinBefore + " " + shown + "\n\n" + s.words.pinAfter);
                say(s, s.words.pinBefore + " " + shown + ". " + s.words.pinAfter);
                break;
            }
            case REPLY:
                if (box != null && type(root, box, action.reply)) {
                    UssdSession.report(s.id, "filling", null);
                    switch (action.what) {
                        case "menu": addStep(s, s.words.chose.replace("{x}", action.label)); break;
                        case "number": addStep(s, s.words.number + " " + action.reply); break;
                        case "amount": addStep(s, s.words.amount + " " + action.reply); break;
                        case "reference": addStep(s, s.words.reference + " " + action.reply); break;
                        default: break;
                    }
                    break;
                }
                // fall through: no box to type in
            default:
                UssdSession.report(s.id, "lost", text);
                showCard(s.words.title, s.words.lost + "\n" + text);
                say(s, s.words.lost);
                UssdSession.end();
                main.postDelayed(hideCard, 15_000);
        }
    }

    private void say(UssdSession s, String text) {
        if (!s.speak || text == null || text.trim().isEmpty() || tts == null || !ttsReady) return;
        tts.speak(text, TextToSpeech.QUEUE_FLUSH, null, "ussd");
    }

    /** Any text box that hides what is typed (a PIN box). Only the flag is read, never the box's text. */
    private static boolean hasPassword(AccessibilityNodeInfo node) {
        if (node == null) return false;
        if (node.isPassword()) return true;
        for (int i = 0; i < node.getChildCount(); i++) if (hasPassword(node.getChild(i))) return true;
        return false;
    }

    /** The words on the screen, line by line: never what is typed in a box, never button labels. */
    static String screenText(AccessibilityNodeInfo root) {
        List<String> lines = new ArrayList<>();
        collect(root, lines);
        return String.join("\n", lines).trim();
    }

    private static void collect(AccessibilityNodeInfo node, List<String> lines) {
        if (node == null) return;
        String cls = node.getClassName() == null ? "" : node.getClassName().toString();
        boolean skip = node.isEditable() || node.isPassword() || cls.contains("Button") || cls.contains("EditText");
        if (!skip && node.getText() != null && cls.contains("TextView")) {
            for (String line : node.getText().toString().split("\\r?\\n")) {
                if (!line.trim().isEmpty()) lines.add(line.trim());
            }
        }
        if (skip) return;
        for (int i = 0; i < node.getChildCount(); i++) collect(node.getChild(i), lines);
    }

    /** The first text box (editable) or null. */
    private static AccessibilityNodeInfo find(AccessibilityNodeInfo node, boolean editable) {
        if (node == null) return null;
        if (editable && node.isEditable()) return node;
        for (int i = 0; i < node.getChildCount(); i++) {
            AccessibilityNodeInfo hit = find(node.getChild(i), editable);
            if (hit != null) return hit;
        }
        return null;
    }

    private static void buttons(AccessibilityNodeInfo node, List<AccessibilityNodeInfo> out) {
        if (node == null) return;
        String cls = node.getClassName() == null ? "" : node.getClassName().toString();
        if (cls.contains("Button") && node.getText() != null) out.add(node);
        for (int i = 0; i < node.getChildCount(); i++) buttons(node.getChild(i), out);
    }

    private static boolean type(AccessibilityNodeInfo root, AccessibilityNodeInfo box, String value) {
        Bundle args = new Bundle();
        args.putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, value);
        if (!box.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args)) return false;
        List<AccessibilityNodeInfo> all = new ArrayList<>();
        buttons(root, all);
        AccessibilityNodeInfo send = null;
        for (AccessibilityNodeInfo b : all) {
            String label = b.getText().toString().trim();
            if (SEND_BUTTON.matcher(label).matches()) {
                send = b;
                if (!label.toLowerCase(Locale.ROOT).equals("ok")) break;
            }
        }
        if (send == null) {
            for (AccessibilityNodeInfo b : all) {
                if (!NOT_SEND.matcher(b.getText().toString()).find()) { send = b; break; }
            }
        }
        while (send != null && !send.isClickable()) send = send.getParent();
        return send != null && send.performAction(AccessibilityNodeInfo.ACTION_CLICK);
    }
}
