package gh.voicefinance.app;

import gh.voicefinance.app.flow.MtnFlowRunner;

import java.util.Collections;
import java.util.Map;

/**
 * The one USSD menu the app is going through right now, started by the person's request in the app.
 * The accessibility service acts on the phone's USSD screens only while a session is armed, and
 * for at most two minutes: never on its own and never on another app.
 */
public final class UssdSession {

    public interface Listener {
        /** status: "filling", "pin", "result", "lost", "ended". text: MTN's words for "pin" and "result". */
        void onUssdUpdate(String id, String status, String text);

        /** The same, with details for the page (clientTxnId, error code, the PIN screen's summary). */
        default void onUssdDetail(String id, String status, String text, Map<String, String> detail) {
            onUssdUpdate(id, status, text);
        }
    }

    /** Started, so the service can show its status card. */
    public interface Starter {
        void onSessionStarted(UssdSession session);
    }

    /** The words for the status card and the voice, in the app's language (from the page). */
    public static final class Words {
        public String title = "Voice Finance";
        public String working = "";
        public String chose = "{x}";
        public String number = "";
        public String amount = "";
        public String reference = "";
        public String pinBefore = "";
        public String pinAfter = "";
        public String result = "";
        public String lost = "";
        public String failed = "";
        public String pendingCheck = "";
        public String handoff = "";
        public String close = "Close";
        /** Guided step: before reading the options, and when the answer was unclear. */
        public String choose = "Which one? Say the number or the words.";
        public String again = "Sorry, I didn't catch that. Say the number of the option.";
        public String tapIt = "Please tap your choice on the screen.";
        public String answer = "Say the answer.";
        /** The short prompt for a menu (options on the card; "read them" reads them aloud). */
        public String chooseShort = "Say your choice. Or say: read them.";
    }

    public enum Stage { DRIVING, AWAIT_RESULT, AWAIT_CHOICE }

    private static final long LIMIT_MS = 120_000;
    private static UssdSession current;
    private static Listener listener;
    private static Starter starter;

    public final String id;
    public final UssdDriver driver;
    public final Words words;
    /** Read aloud with the phone's voice (the page turns this off for Twi and when muted). */
    public final boolean speak;
    /** Read MTN's final answer aloud (off when the person hides balances). */
    public final boolean speakResult;
    /** One answer to read (a code like *124# opened on screen): the first screen is the result. */
    public final boolean readOnly;
    /** The declared flow for this attempt (MtnFlowRegistry), or null for the older menu-words plan. */
    public final MtnFlowRunner runner;
    public Stage stage = Stage.DRIVING;
    public String pinScreen = null;
    /**
     * Guided: a screen the plan doesn't cover is read out and the person says the choice, instead
     * of stopping. Off for declared money flows (they stop for the person instead).
     */
    public boolean guided = true;
    /** The screen waiting for the person's spoken choice, and how many tries so far. */
    public String choiceScreen = null;
    public int choiceTries = 0;
    private volatile long until;

    private UssdSession(String id, UssdDriver driver, Words words, boolean speak, boolean speakResult, boolean readOnly, MtnFlowRunner runner, long now) {
        this.id = id;
        this.driver = driver;
        this.words = words;
        this.speak = speak;
        this.speakResult = speakResult;
        this.readOnly = readOnly;
        this.runner = runner;
        this.until = now + LIMIT_MS;
    }

    public static synchronized void setListener(Listener l) { listener = l; }

    public static synchronized void setStarter(Starter s) { starter = s; }

    public static UssdSession start(String id, UssdDriver.Plan plan, Words words, boolean speak, boolean speakResult, boolean readOnly) {
        return start(id, plan, words, speak, speakResult, readOnly, null);
    }

    public static UssdSession start(String id, UssdDriver.Plan plan, Words words, boolean speak, boolean speakResult, boolean readOnly, MtnFlowRunner runner) {
        UssdSession s;
        Starter st;
        synchronized (UssdSession.class) {
            current = new UssdSession(id, new UssdDriver(plan), words, speak, speakResult, readOnly, runner, System.currentTimeMillis());
            s = current;
            st = starter;
        }
        if (st != null) st.onSessionStarted(s);
        return s;
    }

    /** The armed session, or null (none, or over two minutes old). */
    public static synchronized UssdSession active() {
        if (current != null && System.currentTimeMillis() > current.until) {
            report(current.id, "ended", null);
            current = null;
        }
        return current;
    }

    public static synchronized void end() { current = null; }

    /** A guided step is waiting for the person: give them another minute. */
    public synchronized void extend() { until = Math.max(until, System.currentTimeMillis() + 60_000); }

    /** Whether MTN is waiting for the person's PIN right now: the microphone stays off until it's over. */
    public static synchronized boolean pausedAtPin() {
        return current != null && current.stage == Stage.AWAIT_RESULT && current.pinScreen != null
            && System.currentTimeMillis() <= current.until;
    }

    public static synchronized void report(String id, String status, String text) {
        if (listener != null) listener.onUssdUpdate(id, status, text);
    }

    public static synchronized void report(String id, String status, String text, Map<String, String> detail) {
        if (listener != null) listener.onUssdDetail(id, status, text, detail == null ? Collections.emptyMap() : detail);
    }
}
