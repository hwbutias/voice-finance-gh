package gh.voicefinance.app;

import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public class BargeInTest {
    private static final String OPTIONS = "Say your choice. 1, Transfer money. 2, MoMoPay and Pay Bill. 3, Airtime and bundles. 4, Allow cash out. 5, Financial services.";

    @Test public void wordsTheVoiceJustSaidAreItsEcho() {
        int at = OPTIONS.indexOf("bundles") + "bundles".length();
        assertTrue(BargeIn.recentEcho("airtime and bundles", OPTIONS, at));
    }

    @Test public void anOptionReadEarlierIsThePersonChoosing() {
        int at = OPTIONS.indexOf("Financial") + 9;
        assertFalse(BargeIn.recentEcho("transfer money", OPTIONS, at));
    }

    @Test public void anOptionNotReachedYetIsThePersonChoosing() {
        int at = OPTIONS.indexOf("Transfer") + 8;
        assertFalse(BargeIn.recentEcho("airtime", OPTIONS, at));
    }

    @Test public void otherWordsAreNeverAnEcho() {
        assertFalse(BargeIn.recentEcho("buy data", OPTIONS, 30));
        assertTrue(BargeIn.recentEcho("", OPTIONS, 30));
    }
}
