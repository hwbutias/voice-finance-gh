package gh.voicefinance.app;

/**
 * Voice Finance as the phone's assistant: chosen once in Settings ("Digital assistant app"),
 * holding the power button (or swiping up from a bottom corner) pops it up over whatever is on
 * screen, already listening, like the phone's own assistant. Also opened by the "Talk" tile in
 * the quick settings and the home-screen shortcut.
 *
 * It is the app's own screen, see-through, showing the site's /assist.html card. It never shows
 * over the lock screen (the phone asks to unlock first), never runs a USSD menu, and hands every
 * money request to the full app, where it is checked and confirmed as usual.
 */
public class AssistActivity extends MainActivity {
    @Override
    protected boolean isAssist() {
        return true;
    }
}
