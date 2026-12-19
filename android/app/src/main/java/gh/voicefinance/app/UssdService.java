package gh.voicefinance.app;

import android.accessibilityservice.AccessibilityService;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.speech.tts.TextToSpeech;
import android.view.accessibility.AccessibilityEvent;
import android.view.accessibility.AccessibilityNodeInfo;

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
public class UssdService extends AccessibilityService {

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

    /** Whether the person turned the service on in Accessibility settings. */
    public static boolean isOn() { return running; }

    @Override
    protected void onServiceConnected() {
        running = true;
        tts = new TextToSpeech(this, status -> ttsReady = status == TextToSpeech.SUCCESS);
    }

    @Override
    public boolean onUnbind(android.content.Intent intent) {
        running = false;
        if (tts != null) tts.shutdown();
        return super.onUnbind(intent);
    }

    @Override
    public void onInterrupt() {}

    @Override
    public void onAccessibilityEvent(AccessibilityEvent event) {
        if (UssdSession.active() == null || event.getPackageName() == null) return;
        if (!isPhone(event.getPackageName())) return;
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

        if (s.stage == UssdSession.Stage.AWAIT_RESULT) {
            if (text.equals(s.pinScreen)) return;
            UssdSession.report(s.id, "result", text);
            if (s.readResult) say(text);
            UssdSession.end();
            return;
        }
        UssdDriver.Action action = s.driver.next(text);
        switch (action.kind) {
            case PIN:
                s.stage = UssdSession.Stage.AWAIT_RESULT;
                s.pinScreen = text;
                UssdSession.report(s.id, "pin", text);
                say(s.sayAtPin);
                break;
            case REPLY:
                if (box != null && type(root, box, action.reply)) {
                    UssdSession.report(s.id, "filling", null);
                    break;
                }
                // fall through: no box to type in
            default:
                UssdSession.report(s.id, "lost", text);
                say(s.sayWhenLost);
                UssdSession.end();
        }
    }

    private void say(String text) {
        if (text == null || text.isEmpty() || tts == null || !ttsReady) return;
        tts.speak(text, TextToSpeech.QUEUE_FLUSH, null, "ussd");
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
