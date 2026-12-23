package gh.voicefinance.app;

import java.util.Arrays;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;

/**
 * Talking over the assistant: while the phone speaks it also listens, and what it hears may be its
 * own voice coming back through the speaker. Plain Java, so it is tested without a phone.
 */
final class BargeIn {
    private BargeIn() {}

    private static String[] words(String s) {
        String n = s == null ? "" : s.toLowerCase(Locale.ROOT).replaceAll("[^\\p{L}\\p{N}]+", " ").trim();
        return n.isEmpty() ? new String[0] : n.split(" ");
    }

    /**
     * Heard while (or just after) `spoken` was said: is it only the phone's own voice? Three or more
     * words mostly found in what was said: an echo. Fewer words ("yes", "two"): never treated as an
     * echo, so short answers always get through.
     */
    static boolean isEcho(String heard, String spoken) {
        String[] h = words(heard);
        if (h.length == 0) return true;
        if (h.length < 3 || spoken == null) return false;
        Set<String> s = new HashSet<>(Arrays.asList(words(spoken)));
        int inside = 0;
        for (String w : h) if (s.contains(w)) inside++;
        return inside >= Math.ceil(h.length * 0.7);
    }

    /** Partial words heard while speaking: stop talking? Only when something was said that isn't the phone's own words. */
    static boolean interrupts(String heard, String spoken) {
        String[] h = words(heard);
        if (h.length == 0) return false;
        if (spoken == null) return true;
        if (h.length >= 3) return !isEcho(heard, spoken);
        Set<String> s = new HashSet<>(Arrays.asList(words(spoken)));
        for (String w : h) if (w.length() > 1 && !s.contains(w)) return true;
        return false;
    }

    /**
     * Heard while the voice reads `spoken` and has got to character `at`: only its own echo? True when
     * every word heard was said in the last stretch (about two seconds) of the text. An option the
     * voice read earlier, or hasn't reached yet, is the person choosing it.
     */
    static boolean recentEcho(String heard, String spoken, int at) {
        String[] h = words(heard);
        if (h.length == 0) return true;
        if (spoken == null) return false;
        int end = Math.min(spoken.length(), Math.max(0, at) + 12);
        int start = Math.max(0, end - 45);
        Set<String> recent = new HashSet<>(Arrays.asList(words(spoken.substring(start, end))));
        for (String w : h) if (!recent.contains(w)) return false;
        return true;
    }
}
