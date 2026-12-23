package gh.voicefinance.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;

/**
 * Keeps the microphone working while a network's menu covers the app. Android silences the mic of an
 * app in the background, so without this the spoken choice ("airtime", "two") is never heard over
 * the menu. Shown as a notice ("Listening for your menu choice"); it stops by itself when the menu
 * session ends, and after 5 minutes at most. Nothing is recorded or kept: the phone's own speech
 * recogniser listens for one answer at a time, as before.
 */
public class MicService extends Service {
    private static final String CHANNEL = "menu_voice";
    private static final long MAX_MS = 5 * 60_000L;
    private final Handler main = new Handler(Looper.getMainLooper());
    private long started;

    /** Called from the app while it's on screen (Android only allows a mic service to start then). */
    static void start(Context c) {
        try {
            c.startForegroundService(new Intent(c, MicService.class));
        } catch (RuntimeException e) {
            UssdLog.i("Mic", "menu voice notice not started: " + e.getClass().getSimpleName());
        }
    }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        NotificationManager nm = getSystemService(NotificationManager.class);
        if (nm != null && nm.getNotificationChannel(CHANNEL) == null) {
            nm.createNotificationChannel(new NotificationChannel(CHANNEL, getString(R.string.menu_voice_channel), NotificationManager.IMPORTANCE_LOW));
        }
        Notification n = new Notification.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_talk)
            .setContentTitle(getString(R.string.menu_voice_notice))
            .setOngoing(true)
            .build();
        try {
            if (Build.VERSION.SDK_INT >= 29) startForeground(7, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE);
            else startForeground(7, n);
        } catch (RuntimeException e) {
            UssdLog.i("Mic", "menu voice notice refused: " + e.getClass().getSimpleName());
            stopSelf();
            return START_NOT_STICKY;
        }
        UssdLog.i("Mic", "menu voice notice on");
        started = System.currentTimeMillis();
        main.removeCallbacksAndMessages(null);
        main.postDelayed(this::check, 2000);
        return START_NOT_STICKY;
    }

    private void check() {
        if (UssdSession.active() == null || System.currentTimeMillis() - started > MAX_MS) {
            stopForeground(STOP_FOREGROUND_REMOVE);
            stopSelf();
            return;
        }
        main.postDelayed(this::check, 2000);
    }

    @Override public void onDestroy() {
        main.removeCallbacksAndMessages(null);
        super.onDestroy();
    }

    @Override public IBinder onBind(Intent intent) { return null; }
}
