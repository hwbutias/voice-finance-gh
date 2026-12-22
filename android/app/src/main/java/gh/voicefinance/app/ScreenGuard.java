package gh.voicefinance.app;

import android.accessibilityservice.AccessibilityServiceInfo;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.os.Build;
import android.provider.Settings;
import android.view.WindowManager;
import android.view.accessibility.AccessibilityManager;

import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;

/**
 * Keeps the PIN step private (decision: "voice replaces navigation, not authentication").
 *
 * The network's PIN box belongs to the phone, not to us, so we can't lock it. What we can do:
 * - our own screens can't be screenshotted, recorded or cast (FLAG_SECURE), and other apps'
 *   pop-ups are hidden over them (Android 12+);
 * - before opening a menu that ends at a PIN, check whether another app can read the screen (an
 *   accessibility service that isn't ours or the phone's own) or whether the screen is being
 *   recorded or shared (Android 15+). Either way the person is told plainly and chooses.
 * The names of those apps are only shown on the phone, never logged or sent anywhere.
 */
final class ScreenGuard {
    private ScreenGuard() {}

    private static volatile boolean recording = false;
    private static final java.util.function.Consumer<Integer> WATCH = state -> recording = state == WindowManager.SCREEN_RECORDING_STATE_VISIBLE;

    /** Called once per screen from onCreate. */
    static void protect(Activity a) {
        a.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        if (Build.VERSION.SDK_INT >= 31) a.getWindow().setHideOverlayWindows(true);
        if (Build.VERSION.SDK_INT >= 35) {
            try {
                int now = a.getWindowManager().addScreenRecordingCallback(a.getMainExecutor(), WATCH);
                recording = now == WindowManager.SCREEN_RECORDING_STATE_VISIBLE;
            } catch (Exception ignored) {
                // Without the permission on some builds: the reader check still runs.
            }
        }
    }

    static void release(Activity a) {
        if (Build.VERSION.SDK_INT >= 35) {
            try {
                a.getWindowManager().removeScreenRecordingCallback(WATCH);
            } catch (Exception ignored) {
            }
        }
    }

    /** Apps (not ours, not built into the phone) that are allowed to read what is on the screen. */
    static List<String> screenReaders(Context c) {
        Set<String> names = new LinkedHashSet<>();
        AccessibilityManager am = c.getSystemService(AccessibilityManager.class);
        if (am == null) return new ArrayList<>();
        PackageManager pm = c.getPackageManager();
        for (AccessibilityServiceInfo info : am.getEnabledAccessibilityServiceList(AccessibilityServiceInfo.FEEDBACK_ALL_MASK)) {
            if (info.getResolveInfo() == null || info.getResolveInfo().serviceInfo == null) continue;
            ApplicationInfo app = info.getResolveInfo().serviceInfo.applicationInfo;
            if (app == null || c.getPackageName().equals(app.packageName)) continue;
            if ((app.flags & (ApplicationInfo.FLAG_SYSTEM | ApplicationInfo.FLAG_UPDATED_SYSTEM_APP)) != 0) continue;
            names.add(String.valueOf(pm.getApplicationLabel(app)));
        }
        return new ArrayList<>(names);
    }

    /**
     * Whether this copy is signed with our key. A copy someone took apart, changed (say, to record
     * PINs) and put back together can't carry our signature. Unchecked in unsigned local builds.
     */
    static boolean genuine(Context c) {
        String official = BuildConfig.OFFICIAL_SIGNER;
        if (official == null || official.isEmpty()) return true;
        try {
            android.content.pm.Signature[] sigs;
            if (Build.VERSION.SDK_INT >= 28) {
                android.content.pm.SigningInfo info = c.getPackageManager().getPackageInfo(c.getPackageName(), PackageManager.GET_SIGNING_CERTIFICATES).signingInfo;
                sigs = info.hasMultipleSigners() ? info.getApkContentsSigners() : info.getSigningCertificateHistory();
            } else {
                sigs = c.getPackageManager().getPackageInfo(c.getPackageName(), PackageManager.GET_SIGNATURES).signatures;
            }
            java.security.MessageDigest md = java.security.MessageDigest.getInstance("SHA-256");
            for (android.content.pm.Signature sig : sigs) {
                byte[] d = md.digest(sig.toByteArray());
                StringBuilder hex = new StringBuilder();
                for (byte b : d) hex.append(String.format("%02x", b));
                if (hex.toString().equalsIgnoreCase(official)) return true;
            }
            return false;
        } catch (Exception e) {
            return false;
        }
    }

    static boolean recording() {
        return recording;
    }

    /**
     * Runs `go` straight away when the screen is private. Otherwise explains what could see the
     * PIN and lets the person stop, fix it in Settings, or carry on knowingly.
     */
    static void beforePin(Activity a, Runnable go, Runnable stopped) {
        List<String> readers = screenReaders(a);
        boolean rec = recording();
        if (readers.isEmpty() && !rec) {
            go.run();
            return;
        }
        StringBuilder msg = new StringBuilder();
        if (rec) msg.append("Your screen is being recorded or shared right now. Whoever gets the recording could see your PIN.\n\n");
        if (!readers.isEmpty()) {
            msg.append(readers.size() == 1 ? "This app can read everything on your screen, including your PIN:\n" : "These apps can read everything on your screen, including your PIN:\n");
            for (String n : readers) msg.append("• ").append(n).append('\n');
            msg.append("\nIf you don't know why it needs that, turn it off in Settings → Accessibility, or uninstall it.\n\n");
        }
        msg.append("Voice Finance never asks for your PIN. Type it only in your network's own box.\n\n")
            .append("Twi: App foforo bi tumi hu wo screen so. Mma obiara nhu wo PIN.");
        new AlertDialog.Builder(a)
            .setTitle("Before you type your PIN")
            .setMessage(msg.toString())
            .setCancelable(false)
            .setNegativeButton("Stop", (d, w) -> stopped.run())
            .setNeutralButton("Open Settings", (d, w) -> {
                stopped.run();
                try {
                    a.startActivity(new Intent(rec ? Settings.ACTION_SETTINGS : Settings.ACTION_ACCESSIBILITY_SETTINGS));
                } catch (Exception ignored) {
                }
            })
            .setPositiveButton("Continue anyway", (d, w) -> go.run())
            .show();
    }
}
