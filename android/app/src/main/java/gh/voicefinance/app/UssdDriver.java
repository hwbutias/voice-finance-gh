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
        /**
         * The person's own words for the choices ahead, in order ("data bundles", "1GB"): on a menu
         * the plan doesn't cover, the first one that clearly matches exactly one option is chosen
         * at once, with nothing read out. No clear match: the person is asked as usual.
         */
        public final List<String> say = new ArrayList<>();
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
    /** "1 Airtime" (no mark after the number), on its own line. */
    private static final Pattern BARE_OPTION = Pattern.compile("^\\s*(\\d{1,2})\\s+([A-Za-z].*?)\\s*$");
    /** Options run together on one line: "1)Airtime 2)Bundles". */
    private static final Pattern INLINE_OPTION = Pattern.compile("(?:^|\\s)(\\d{1,2})\\s*[).:]\\s*([A-Za-z][^\\d]*?)(?=\\s+\\d{1,2}\\s*[).:]|$)");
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
            // Exactly one option with these words; two ("1GB @ GHS 5", "1GB Weekly") is unclear: ask.
            // An exact label wins ("MoMo User" over "MoMo User (Free)"), as before.
            Option match = null, exact = null;
            int count = 0, exacts = 0;
            for (Option o : options) {
                if (!sameLabel(o.label, wanted)) continue;
                match = o;
                count++;
                if (normal(o.label).equals(normal(wanted))) { exact = o; exacts++; }
            }
            if (exacts == 1) return answer(exact.number, "menu", exact.label);
            if (count == 1) return answer(match.number, "menu", match.label);
        }
        // The person's own words ("1GB"), said up front: only a clear match on this screen's options.
        if (!options.isEmpty()) {
            for (int i = 0; i < plan.say.size(); i++) {
                String pick = sayChoice(plan.say.get(i), text);
                if (pick == null) continue;
                plan.say.remove(i);
                for (Option o : options) if (o.number.equals(pick)) return answer(o.number, "menu", o.label);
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

    // ---- guided steps: the person says the choice -------------------------------------------------

    private static final String[][] NUMBER_WORDS = {
        {"1", "one", "first", "baako", "biako"}, {"2", "two", "second", "mmienu", "abien"}, {"3", "three", "third", "mmiensa", "abiesa"},
        {"4", "four", "fourth", "anan", "nnan"}, {"5", "five", "fifth", "anum", "nnum"}, {"6", "six", "sixth", "nsia"},
        {"7", "seven", "seventh", "nson"}, {"8", "eight", "eighth", "nwotwe"}, {"9", "nine", "ninth", "nkron"},
        {"10", "ten", "tenth", "du"}, {"0", "zero", "back"}, {"00", "next", "more"},
    };
    private static final java.util.Set<String> FILLER = new java.util.HashSet<>(java.util.Arrays.asList(
        "the", "a", "an", "to", "my", "i", "want", "option", "number", "choose", "select", "pick", "please", "and", "for", "of", "me", "go", "press", "on",
        "enter", "type", "tap", "click", "now", "just", "abeg", "ok", "okay", "can", "you", "let", "lets", "it", "that", "kɔ", "fa"));

    /** The menu options on a screen, in order (number and words). Empty for a question with no menu. */
    public static List<String[]> options(String screen) {
        List<String[]> out = new ArrayList<>();
        for (String line : (screen == null ? "" : screen).split("\\r?\\n")) {
            Matcher m = OPTION.matcher(line);
            if (m.matches()) out.add(new String[] {m.group(1), m.group(2)});
            else {
                Matcher bare = BARE_OPTION.matcher(line);
                if (bare.matches()) out.add(new String[] {bare.group(1), bare.group(2)});
            }
        }
        // Some phones join the menu into one line ("1)Airtime 2)Bundles 3)Back"): split it there.
        if (out.size() < 2) {
            List<String[]> inline = new ArrayList<>();
            Matcher m = INLINE_OPTION.matcher(screen == null ? "" : screen.replace('\n', ' '));
            while (m.find()) inline.add(new String[] {m.group(1), m.group(2).trim()});
            if (inline.size() >= 2) return inline;
        }
        return out;
    }


    /**
     * What to type for what the person said, on this screen, or null when it's unclear (ask again).
     * A menu: an option's number ("two", "number 3", "baako") or its words ("airtime", "loan").
     * A question with no menu: the digits they said (a number or an amount), at most 15.
     * Never used on a PIN screen: the PIN stop comes first and the microphone is off there.
     */
    public static String choiceFor(String spoken, String screen) {
        if (spoken == null) return null;
        String said = normal(spoken);
        List<String[]> opts = options(screen);
        if (opts.isEmpty()) {
            String digits = spoken.replaceAll("[^0-9.]", "");
            if (digits.endsWith(".")) digits = digits.substring(0, digits.length() - 1);
            return digits.matches("\\d{1,15}(\\.\\d{1,2})?") ? digits : null;
        }
        java.util.Set<String> numbers = new java.util.HashSet<>();
        for (String[] o : opts) numbers.add(o[0]);
        List<String> words = new ArrayList<>();
        for (String w : said.split(" ")) if (!w.isEmpty() && !FILLER.contains(w)) words.add(w);
        // A number on its own ("2", "two", "number two").
        if (words.size() == 1) {
            for (String[] row : NUMBER_WORDS) {
                for (String form : row) if (form.equals(words.get(0)) && numbers.contains(row[0])) return row[0];
            }
        }
        // Otherwise the option whose words match best; a tie is unclear.
        String best = null;
        int bestScore = 0;
        boolean tie = false;
        for (String[] o : opts) {
            java.util.Set<String> label = new java.util.HashSet<>(java.util.Arrays.asList(normal(o[1]).split(" ")));
            int score = 0;
            for (String w : words) if (w.length() > 1 && !FILLER.contains(w) && label.contains(w)) score++;
            if (score > bestScore) { best = o[0]; bestScore = score; tie = false; }
            else if (score == bestScore && score > 0) tie = true;
        }
        return bestScore > 0 && !tie ? best : null;
    }

    /**
     * A choice said before the menu was seen: matched by the option's words only (never "next",
     * "back" or a bare position, which meant nothing before the screen existed), and only when
     * exactly one option matches best.
     */
    static String sayChoice(String said, String screen) {
        String n = normal(said == null ? "" : said);
        if (n.isEmpty() || n.matches("\\d{1,2}")) return null;
        for (String[] row : NUMBER_WORDS) for (String form : row) if (form.equals(n)) return null;
        String pick = choiceFor(said, screen);
        return pick == null || pick.equals("0") || pick.equals("00") ? null : pick;
    }

    /** The options as one line to read aloud: "1, Airtime. 2, Data bundles." */
    public static String spokenOptions(String screen) {
        StringBuilder b = new StringBuilder();
        for (String[] o : options(screen)) b.append(o[0]).append(", ").append(o[1]).append(". ");
        return b.toString().trim();
    }
}
