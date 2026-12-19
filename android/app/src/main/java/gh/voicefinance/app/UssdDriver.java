package gh.voicefinance.app;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Decides the reply to each screen of a USSD menu (MTN MoMo *170#), from what the screen says.
 * Plain Java, so it is tested without a phone.
 *
 * Rules:
 * - A screen asking for the PIN stops it: the person types the PIN on MTN's screen. The app never
 *   types, reads or keeps a PIN.
 * - Menu options are chosen by their words ("Transfer Money", "MoMo User"), never by guessed
 *   numbers, so a reordered menu still works and an unknown one stops instead of guessing.
 * - Fields are filled by what the screen asks for: reference, amount, number.
 * - Anything it doesn't recognise, a screen shown twice, or too many steps: it stops and the person
 *   carries on themselves.
 */
public final class UssdDriver {

    /** What to do with a screen. */
    public enum Kind { REPLY, PIN, LOST }

    public static final class Action {
        public final Kind kind;
        public final String reply;
        /** What the reply was, for the status card: "menu" (with label), "number", "amount" or "reference". */
        public final String what;
        public final String label;

        private Action(Kind kind, String reply, String what, String label) {
            this.kind = kind;
            this.reply = reply;
            this.what = what;
            this.label = label;
        }

        static Action reply(String value, String what, String label) { return new Action(Kind.REPLY, value, what, label); }
        static final Action PIN = new Action(Kind.PIN, null, null, null);
        static final Action LOST = new Action(Kind.LOST, null, null, null);

        @Override public String toString() { return kind == Kind.REPLY ? "REPLY " + reply : kind.name(); }
    }

    /** What the app asked for. Fields are null when not needed. */
    public static final class Plan {
        public final List<String> menu = new ArrayList<>();
        public String number;
        public String amount;
        public String reference;
        public int maxReplies = 12;
    }

    static final class Option {
        final String number;
        final String label;

        Option(String number, String label) {
            this.number = number;
            this.label = label;
        }
    }

    private static final Pattern OPTION = Pattern.compile("^\\s*(\\d{1,2})\\s*[).:\\-]\\s*(.+?)\\s*$");
    /**
     * The fail-closed PIN stop: any of these in the question (not in a menu option) hands over to
     * the person. "MM #" and "MM PIN" are MTN's words; secret/passcode/password cover other menus.
     */
    private static final Pattern PIN_WORD = Pattern.compile("\\bpin\\b|\\bmm\\s*#|\\benter\\s+mm\\b|\\bsecret\\b|\\bpass\\s*code\\b|\\bpassword\\b", Pattern.CASE_INSENSITIVE);
    /** The confirmation summary ("fee is ... total amount"): MTN shows it with the PIN question. */
    private static final Pattern FEE = Pattern.compile("\\bfee\\s+is\\b", Pattern.CASE_INSENSITIVE);
    private static final Pattern TOTAL = Pattern.compile("\\btotal\\s+amount\\b", Pattern.CASE_INSENSITIVE);

    private final Plan plan;
    private int replies = 0;
    private String lastScreen = null;

    public UssdDriver(Plan plan) {
        this.plan = plan;
    }

    public int replies() { return replies; }

    public Action next(String screen) {
        return next(screen, false);
    }

    /** passwordBox: the screen's text box hides what is typed (a PIN box): always the PIN stop. */
    public Action next(String screen, boolean passwordBox) {
        if (passwordBox) return Action.PIN;
        String text = screen == null ? "" : screen.trim();
        List<Option> options = new ArrayList<>();
        StringBuilder prompt = new StringBuilder();
        for (String line : text.split("\\r?\\n")) {
            Matcher m = OPTION.matcher(line);
            if (m.matches()) options.add(new Option(m.group(1), m.group(2)));
            else prompt.append(line).append('\n');
        }
        String asked = prompt.toString().toLowerCase(Locale.ROOT);

        // The PIN, in the question itself (not a menu option like "Change PIN"): stop here.
        if (PIN_WORD.matcher(asked).find() || (FEE.matcher(asked).find() && TOTAL.matcher(asked).find())) return Action.PIN;
        if (text.isEmpty() || text.equals(lastScreen) || replies >= plan.maxReplies) return Action.LOST;
        lastScreen = text;

        for (String wanted : plan.menu) {
            for (Option o : options) {
                if (sameLabel(o.label, wanted)) return answer(o.number, "menu", o.label);
            }
        }
        if (plan.reference != null && asked.contains("reference")) return answer(plan.reference, "reference", null);
        if (plan.amount != null && asked.contains("amount")) return answer(plan.amount, "amount", null);
        if (plan.number != null && (asked.contains("number") || asked.contains("recipient") || asked.contains("mobile"))) {
            return answer(plan.number, "number", null);
        }
        return Action.LOST;
    }

    private Action answer(String value, String what, String label) {
        replies++;
        return Action.reply(value, what, label);
    }

    /** MTN's PIN screen without the PIN question itself: what is being approved, to read aloud. */
    public static String withoutPinQuestion(String screen) {
        StringBuilder out = new StringBuilder();
        for (String part : screen.split("(?<=[.!?])\\s+|\\r?\\n")) {
            String p = part.trim();
            if (p.isEmpty() || PIN_WORD.matcher(p).find()) continue;
            if (out.length() > 0) out.append(' ');
            out.append(p);
        }
        return out.toString();
    }

    static String normal(String s) {
        return s.toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9]+", " ").trim();
    }

    /** "MoMo User" matches "MoMo User" and "MoMo User (Free)", never "Non MoMo User". */
    static boolean sameLabel(String option, String wanted) {
        String o = normal(option);
        String w = normal(wanted);
        return !w.isEmpty() && (o.equals(w) || o.startsWith(w + " "));
    }
}
