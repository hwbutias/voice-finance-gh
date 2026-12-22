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

import gh.voicefinance.app.flow.ConfirmationSummary;
import gh.voicefinance.app.flow.FlowDecision;
import gh.voicefinance.app.flow.FlowLocks;
import gh.voicefinance.app.flow.MenuOption;
import gh.voicefinance.app.flow.UssdMenuParser;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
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
    /** The connected service, for a spoken choice from the app (guided steps). Main thread only. */
    private static UssdService instance;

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
        instance = this;
        TestLog.init(this);
        UssdLog.i("UssdService", "connected (Fill in MTN menus is on)");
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
        instance = null;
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
            if (s.runner != null) {
                Map<String, String> detail = new HashMap<>();
                detail.put("clientTxnId", s.runner.getIntent().getClientTxnId());
                gh.voicefinance.app.flow.CarrierError err = gh.voicefinance.app.flow.MtnErrorClassifier.INSTANCE.classify(text);
                if (err != null) detail.put("error", err.getCode());
                UssdLog.i("Flow", "result txn=" + detail.get("clientTxnId") + " error=" + err);
                UssdSession.report(s.id, "result", text, detail);
            } else {
                UssdSession.report(s.id, "result", text);
            }
            showCard(s.words.title, s.words.result + "\n" + text);
            say(s, s.speakResult ? s.words.result + " " + text : s.words.result.replaceAll("[:：]\\s*$", "") + ".");
            UssdSession.end();
            main.postDelayed(hideCard, 15_000);
            return;
        }
        if (s.stage == UssdSession.Stage.AWAIT_CHOICE) {
            // The person tapped the choice themselves: carry on from the new screen.
            s.stage = UssdSession.Stage.DRIVING;
            s.choiceScreen = null;
            UssdSession.report(s.id, "filling", null);
        }
        boolean password = hasPassword(root);
        UssdDriver.Action action = s.driver.next(text, password); // the PIN firewall: always first
        // Never the typed value or anything from a PIN screen: only what was decided.
        UssdLog.i("UssdService", "screen pkg=" + root.getPackageName() + " box=" + (box != null) + " password=" + password + " action=" + action.kind + (action.what != null ? " step=" + action.what : ""));
        if (action.kind != UssdDriver.Kind.PIN && s.runner != null) {
            flowStep(s, root, box, text);
            return;
        }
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
                if (s.guided && box != null && !password) {
                    askChoice(s, text);
                    break;
                }
                UssdSession.report(s.id, "lost", text);
                showCard(s.words.title, s.words.lost + "\n" + text);
                say(s, s.words.lost);
                UssdSession.end();
                main.postDelayed(hideCard, 15_000);
        }
    }

    // ---- guided steps ------------------------------------------------------------------------------

    /**
     * A screen the plan doesn't cover (a menu or a question): show it and let the person say the
     * choice; the app reads it out and listens (MainActivity, on "choose"). Never a PIN screen: the
     * PIN stop came first.
     */
    private void askChoice(UssdSession s, String text) {
        s.stage = UssdSession.Stage.AWAIT_CHOICE;
        s.choiceScreen = text;
        s.choiceTries = 0;
        s.extend();
        boolean menu = !UssdDriver.options(text).isEmpty();
        UssdLog.i("UssdService", "guided: asking (" + (menu ? UssdDriver.options(text).size() + " options" : "a question") + ")");
        UssdSession.report(s.id, "choose", text);
        showCard(s.words.title, (menu ? s.words.choose : s.words.answer) + "\n" + text);
    }

    /**
     * What the person said for the waiting guided step. "typed" (done), "again" (unclear, ask
     * again), "tap" (they should tap it themselves) or "none" (nothing waiting).
     */
    public static String choose(String spoken) {
        UssdService svc = instance;
        UssdSession s = UssdSession.active();
        if (svc == null || s == null || s.stage != UssdSession.Stage.AWAIT_CHOICE || s.choiceScreen == null) return "none";
        return svc.applyChoice(s, spoken);
    }

    /** No way to listen: ask the person to tap their choice on the screen. */
    public static void tapIt() {
        UssdService svc = instance;
        UssdSession s = UssdSession.active();
        if (svc != null && s != null && s.stage == UssdSession.Stage.AWAIT_CHOICE) svc.showCard(s.words.title, s.words.tapIt + "\n" + s.choiceScreen);
    }

    private String applyChoice(UssdSession s, String spoken) {
        String reply = UssdDriver.choiceFor(spoken, s.choiceScreen);
        if (reply == null) {
            s.choiceTries++;
            if (s.choiceTries >= 3) {
                showCard(s.words.title, s.words.tapIt + "\n" + s.choiceScreen);
                return "tap";
            }
            return "again";
        }
        AccessibilityNodeInfo root = getRootInActiveWindow();
        if (root == null || !isPhone(root.getPackageName())) return "tap";
        if (!screenText(root).equals(s.choiceScreen)) return "none"; // moved on meanwhile
        if (hasPassword(root)) return "tap"; // never type into a PIN box
        AccessibilityNodeInfo box = find(root, true);
        if (box == null || !type(root, box, reply)) return "tap";
        String label = reply;
        for (String[] o : UssdDriver.options(s.choiceScreen)) if (o[0].equals(reply)) label = o[1];
        boolean menu = !UssdDriver.options(s.choiceScreen).isEmpty();
        UssdLog.i("UssdService", "guided: typed the " + (menu ? "option" : "answer"));
        s.stage = UssdSession.Stage.DRIVING;
        s.choiceScreen = null;
        addStep(s, menu ? s.words.chose.replace("{x}", label) : reply);
        UssdSession.report(s.id, "filling", null);
        return "typed";
    }

    // ---- declared flows (MtnFlowRegistry) --------------------------------------------------------

    private static void log(String line) {
        UssdLog.i("Flow", line);
    }

    private void flowStep(UssdSession s, AccessibilityNodeInfo root, AccessibilityNodeInfo box, String text) {
        if (BuildConfig.DEBUG) {
            StringBuilder parsed = new StringBuilder();
            for (MenuOption o : UssdMenuParser.INSTANCE.parse(text).getOptions()) parsed.append(" [").append(o.getIndex()).append("|").append(o.getLabel()).append("]");
            // Menu labels and the question only: this is never a PIN screen (the firewall stopped those).
            log("txn=" + s.runner.getIntent().getClientTxnId() + " step=" + s.runner.getCurrentStep().getName() + " box=" + (box != null)
                + " question=" + UssdMenuParser.INSTANCE.parse(text).getPrompt().replace('\n', '/') + " options:" + parsed);
        }
        FlowDecision d;
        try {
            d = s.runner.next(text, box != null);
        } catch (RuntimeException e) {
            log("runner error " + e);
            d = new FlowDecision.Lost("runner_error");
        }
        log("decision=" + (d instanceof FlowDecision.PinHandoff ? "PinHandoff" : d.toString()));
        Map<String, String> detail = new HashMap<>();
        detail.put("clientTxnId", s.runner.getIntent().getClientTxnId());

        if (d instanceof FlowDecision.Reply) {
            FlowDecision.Reply r = (FlowDecision.Reply) d;
            if (box == null || !type(root, box, r.getValue())) {
                endFlow(s, "lost", text, detail, s.words.lost);
                return;
            }
            UssdSession.report(s.id, "filling", null, detail);
            switch (r.getWhat()) {
                case "menu": addStep(s, s.words.chose.replace("{x}", r.getLabel())); break;
                case "bank": addStep(s, s.words.chose.replace("{x}", r.getValue())); break;
                case "phone": case "confirm_phone": case "account_number": case "confirm_account_number": case "merchant_id":
                    addStep(s, s.words.number + " " + r.getValue()); break;
                case "amount": addStep(s, s.words.amount + " " + r.getValue()); break;
                case "reference": addStep(s, s.words.reference + " " + r.getValue()); break;
                default: break; // "page": next page of a menu
            }
        } else if (d instanceof FlowDecision.PinHandoff) {
            ConfirmationSummary sum = ((FlowDecision.PinHandoff) d).getSummary();
            putIf(detail, "name", sum.getName());
            putIf(detail, "amount", sum.getAmount());
            putIf(detail, "fee", sum.getFee());
            putIf(detail, "tax", sum.getTax());
            putIf(detail, "total", sum.getTotal());
            // Same as the firewall's PIN stop: the person types the PIN; the card reads MTN's own words.
            s.stage = UssdSession.Stage.AWAIT_RESULT;
            s.pinScreen = text;
            UssdSession.report(s.id, "pin", text, detail);
            String shown = UssdDriver.withoutPinQuestion(text);
            showCard(s.words.title, s.words.pinBefore + " " + shown + "\n\n" + s.words.pinAfter);
            say(s, s.words.pinBefore + " " + shown + ". " + s.words.pinAfter);
        } else if (d instanceof FlowDecision.Handoff) {
            detail.put("reason", ((FlowDecision.Handoff) d).getReason());
            endFlow(s, "handoff", text, detail, s.words.handoff.isEmpty() ? s.words.lost : s.words.handoff);
        } else if (d instanceof FlowDecision.Failed) {
            detail.put("error", ((FlowDecision.Failed) d).getError().getCode());
            endFlow(s, "carrier_error", text, detail, s.words.failed.isEmpty() ? s.words.lost : s.words.failed);
        } else if (d instanceof FlowDecision.PendingCheckApprovals) {
            FlowDecision.PendingCheckApprovals p = (FlowDecision.PendingCheckApprovals) d;
            if (p.getError() != null) detail.put("error", p.getError().getCode());
            FlowLocks.get(this).lock(s.runner.getIntent()); // never redialled by itself
            endFlow(s, "pending_check_approvals", text, detail, s.words.pendingCheck.isEmpty() ? s.words.lost : s.words.pendingCheck);
        } else {
            detail.put("reason", ((FlowDecision.Lost) d).getReason());
            endFlow(s, "lost", text, detail, s.words.lost);
        }
    }

    private static void putIf(Map<String, String> m, String k, String v) {
        if (v != null) m.put(k, v);
    }

    private void endFlow(UssdSession s, String status, String text, Map<String, String> detail, String words) {
        UssdSession.report(s.id, status, text, detail);
        showCard(s.words.title, words + "\n" + text);
        say(s, words);
        UssdSession.end();
        main.postDelayed(hideCard, 15_000);
    }

    private void say(UssdSession s, String text) {
        if (!s.speak || text == null || text.trim().isEmpty() || tts == null || !ttsReady) return;
        // "GHS200.00" on MTN's screen is said "200 Ghana cedis", not "Ghana cedis 200".
        tts.speak(SpokenMoney.say(text), TextToSpeech.QUEUE_FLUSH, null, "ussd");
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
