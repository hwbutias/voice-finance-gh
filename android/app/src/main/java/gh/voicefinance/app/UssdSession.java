package gh.voicefinance.app;

/**
 * The one USSD menu the app is going through right now, started by the person's request in the app.
 * The accessibility service acts on the phone's USSD screens only while a session is armed, and
 * for at most two minutes: never on its own and never on another app.
 */
public final class UssdSession {

    public interface Listener {
        /** status: "filling", "pin", "result", "lost", "ended". text: MTN's words for "result". */
        void onUssdUpdate(String id, String status, String text);
    }

    public enum Stage { DRIVING, AWAIT_RESULT }

    private static final long LIMIT_MS = 120_000;
    private static UssdSession current;
    private static Listener listener;

    public final String id;
    public final UssdDriver driver;
    /** Spoken by the phone at the PIN, in the app's language (null: say nothing). */
    public final String sayAtPin;
    public final String sayWhenLost;
    public final boolean readResult;
    public Stage stage = Stage.DRIVING;
    public String pinScreen = null;
    private final long until;

    private UssdSession(String id, UssdDriver driver, String sayAtPin, String sayWhenLost, boolean readResult, long now) {
        this.id = id;
        this.driver = driver;
        this.sayAtPin = sayAtPin;
        this.sayWhenLost = sayWhenLost;
        this.readResult = readResult;
        this.until = now + LIMIT_MS;
    }

    public static synchronized void setListener(Listener l) { listener = l; }

    public static synchronized UssdSession start(String id, UssdDriver.Plan plan, String sayAtPin, String sayWhenLost, boolean readResult) {
        current = new UssdSession(id, new UssdDriver(plan), sayAtPin, sayWhenLost, readResult, System.currentTimeMillis());
        return current;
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

    public static synchronized void report(String id, String status, String text) {
        if (listener != null) listener.onUssdUpdate(id, status, text);
    }
}
