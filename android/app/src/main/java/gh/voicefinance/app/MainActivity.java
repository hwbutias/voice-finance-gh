package gh.voicefinance.app;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.speech.tts.Voice;
import android.telephony.TelephonyManager;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import gh.voicefinance.app.flow.FlowLocks;
import gh.voicefinance.app.flow.MtnFlowIntent;
import gh.voicefinance.app.flow.MtnFlowPlan;
import gh.voicefinance.app.flow.MtnFlowRunner;
import gh.voicefinance.app.flow.UnsupportedSensitiveFlowException;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;

/**
 * The Voice Finance app on Android: the same web app, plus what a website can't do. The page talks
 * to it through window.VFNative (only pages from the app's own site get it):
 * - dial USSD codes by itself and give back MTN's answer (*124#);
 * - go through MTN's *170# menu up to the PIN (with the accessibility service turned on);
 * - the phone's own speech recognition and voices (Android's WebView has neither).
 */
public class MainActivity extends Activity implements UssdSession.Listener {

    private static final int ASK_CALL = 1;
    private static final int ASK_MIC = 2;
    private static final int ASK_CONTACTS = 3;
    private static final int ASK_SMS = 4;

    private final Handler main = new Handler(Looper.getMainLooper());
    private WebView web;
    private Uri home;
    private Runnable afterCall, callRefused, afterMic, micRefused, afterContacts, contactsRefused, afterSms, smsRefused;

    private gh.voicefinance.app.sms.SmsConsent smsConsent;
    private BillScan billScan;
    private SpeechRecognizer recognizer;
    private String listenId;
    private TextToSpeech tts;
    private volatile boolean ttsReady = false;

    /**
     * The pop-up assistant (AssistActivity) is this same screen, see-through, showing the site's
     * /assist.html card at the bottom. It listens and speaks with the same phone code, never runs
     * a USSD menu itself, and hands anything about money to the full app.
     */
    protected boolean isAssist() {
        return false;
    }

    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        TestLog.init(this);
        // No screenshots, recordings or casting of our screens; other apps' pop-ups hidden over them.
        ScreenGuard.protect(this);
        if (!ScreenGuard.genuine(this)) {
            // A changed copy (someone else's signature): it could have been made to steal PINs.
            android.widget.TextView warn = new android.widget.TextView(this);
            warn.setPadding(48, 160, 48, 48);
            warn.setTextSize(19);
            warn.setTextColor(Color.WHITE);
            warn.setBackgroundColor(Color.parseColor("#7f1d1d"));
            warn.setText("This is not the real Voice Finance app.\n\nSomeone changed this copy. It could steal your PIN or your money. Uninstall it now, and download Voice Finance only from the official website.\n\nVoice Finance never asks for your PIN.\n\nƐnyɛ Voice Finance ankasa. Yi fi wo fon so.");
            setContentView(warn);
            return;
        }
        home = Uri.parse(BuildConfig.APP_URL);
        final boolean assist = isAssist();
        final int backdrop = assist ? Color.TRANSPARENT : Color.parseColor("#080d25");
        getWindow().setStatusBarColor(assist ? Color.TRANSPARENT : Color.parseColor("#080d25"));
        getWindow().setNavigationBarColor(assist ? Color.TRANSPARENT : Color.parseColor("#02040b"));

        web = new WebView(this);
        web.setBackgroundColor(backdrop);
        // Android 15 draws every app edge to edge: the page would sit under the status bar and the
        // phone's back/home buttons (the onboarding Continue button was hidden there). The page sits
        // in a frame padded by the bars, the camera cut-out and the keyboard.
        android.widget.FrameLayout root = new android.widget.FrameLayout(this);
        root.setBackgroundColor(backdrop);
        root.addView(web, new android.widget.FrameLayout.LayoutParams(android.view.ViewGroup.LayoutParams.MATCH_PARENT, android.view.ViewGroup.LayoutParams.MATCH_PARENT));
        if (android.os.Build.VERSION.SDK_INT >= 35) {
            root.setOnApplyWindowInsetsListener((v, insets) -> {
                android.graphics.Insets bars = insets.getInsets(android.view.WindowInsets.Type.systemBars() | android.view.WindowInsets.Type.displayCutout() | android.view.WindowInsets.Type.ime());
                v.setPadding(bars.left, bars.top, bars.right, bars.bottom);
                return insets;
            });
        }
        setContentView(root);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setUserAgentString(s.getUserAgentString() + " VoiceFinanceApp/" + BuildConfig.VERSION_NAME);
        CookieManager.getInstance().setAcceptCookie(true);

        smsConsent = new gh.voicefinance.app.sms.SmsConsent(this, home.getHost(), (id, code) -> {
            String js = "window.__vfSmsDone&&window.__vfSmsDone(" + JSONObject.quote(id) + "," + (code == null ? "null" : JSONObject.quote(code)) + ")";
            main.post(() -> web.evaluateJavascript(js, null));
            return kotlin.Unit.INSTANCE;
        });
        billScan = new BillScan(this, (id, text, error) -> emit(event("scan").putSafe("id", id).putSafe("text", text).putSafe("error", error)));
        web.addJavascriptInterface(new Bridge(), "VFNative");
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri u = request.getUrl();
                if (ours(u)) return false;
                // Everything else (tel:, other sites) opens outside the app, never inside it with the bridge.
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, u));
                } catch (Exception ignored) {
                }
                return true;
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                if (ours(Uri.parse(url))) view.evaluateJavascript(SMS_CODE_JS, null);
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onPermissionRequest(PermissionRequest request) {
                // The site's own microphone use (Twi listening through the server). Never while MTN asks for the PIN.
                if (!ours(request.getOrigin()) || UssdSession.pausedAtPin()) {
                    request.deny();
                    return;
                }
                withMic(() -> request.grant(new String[] {PermissionRequest.RESOURCE_AUDIO_CAPTURE}), request::deny);
            }
        });

        tts = new TextToSpeech(this, status -> {
            ttsReady = status == TextToSpeech.SUCCESS;
            if (ttsReady) emit(event("voices"));
        });
        tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
            @Override public void onStart(String id) { spokenAt = 0; }
            /** Where the voice is in the text: words heard that it has only just said are its own echo. */
            @Override public void onRangeStart(String id, int start, int end, int frame) { spokenAt = end; }
            @Override public void onDone(String id) {
                main.post(() -> speaking = null);
                if (GUIDE.equals(id)) { main.post(() -> { if (!guideListening) listenForChoice(); }); return; }
                emit(event("tts").putSafe("id", id).putSafe("event", "end"));
            }
            @Override public void onError(String id) {
                main.post(() -> speaking = null);
                emit(event("tts").putSafe("id", id).putSafe("event", "end"));
            }
            /** Stopped early (talked over, or the page stopped it): the page's reply is over. */
            @Override public void onStop(String id, boolean interrupted) {
                main.post(() -> speaking = null);
                if (GUIDE.equals(id)) { main.post(() -> { if (!guideListening) listenForChoice(); }); return; }
                emit(event("tts").putSafe("id", id).putSafe("event", "end").putSafe("error", "interrupted"));
            }
        });
        if (!assist) UssdSession.setListener(this);

        if (assist) web.loadUrl(Uri.withAppendedPath(home, "assist.html").toString());
        else if (state == null) web.loadUrl(startUrl(getIntent()));
        else web.restoreState(state);
    }

    /** The page to open: the app's home, or a request handed over by the pop-up (?ask=…, our site only). */
    private String startUrl(Intent intent) {
        Uri data = intent == null ? null : intent.getData();
        return data != null && ours(data) ? data.toString() : home.toString();
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        Uri data = intent.getData();
        if (web != null && !isAssist() && data != null && ours(data)) web.loadUrl(data.toString());
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        if (web != null) web.saveState(out);
    }

    @Override
    protected void onDestroy() {
        ScreenGuard.release(this);
        if (web == null) {
            super.onDestroy();
            return;
        }
        if (!isAssist()) {
            UssdSession.setListener(null);
            gh.voicefinance.app.sms.MomoSmsReceiver.Companion.setDeliver(null);
        }
        smsConsent.release();
        if (recognizer != null) recognizer.destroy();
        if (guideRecognizer != null) guideRecognizer.destroy();
        if (tts != null) tts.shutdown();
        web.destroy();
        super.onDestroy();
    }

    @SuppressWarnings("deprecation")
    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (billScan != null && billScan.onResult(requestCode, resultCode, data)) return;
        if (smsConsent == null || !smsConsent.onResult(requestCode, resultCode, data)) super.onActivityResult(requestCode, resultCode, data);
    }

    /**
     * The sign-in page asks the browser for the SMS code the standard way (WebOTP:
     * navigator.credentials.get({otp})). The WebView can't do that, so on our site this hands the
     * request to Google's SMS consent screen (SmsConsent) and gives the code back to the page.
     */
    private static final String SMS_CODE_JS = "(function(){"
        + "if(window.OTPCredential||!window.VFNative||!VFNative.smsCode)return;"
        + "window.OTPCredential=function(){};var n=0,w={};"
        + "window.__vfSmsDone=function(id,code){var p=w[id];if(!p)return;delete w[id];"
        + "if(code)p.ok({type:'otp',id:'',code:code});else p.no(new DOMException('No code','AbortError'));};"
        + "var c=navigator.credentials,old=c&&c.get?c.get.bind(c):null;"
        + "var get=function(o){if(!o||!o.otp)return old?old(o):Promise.reject(new DOMException('Not supported','NotSupportedError'));"
        + "return new Promise(function(ok,no){var id='sms'+(++n);w[id]={ok:ok,no:no};"
        + "if(o.signal){if(o.signal.aborted){delete w[id];return no(new DOMException('Aborted','AbortError'));}"
        + "o.signal.addEventListener('abort',function(){if(w[id]){delete w[id];VFNative.smsStop();no(new DOMException('Aborted','AbortError'));}});}"
        + "VFNative.smsCode(id);});};"
        + "if(c){try{c.get=get;}catch(e){}}if(!c||c.get!==get){Object.defineProperty(navigator,'credentials',{value:{get:get},configurable:true});}"
        + "})();";

    @SuppressWarnings("deprecation")
    @Override
    public void onBackPressed() {
        if (web != null && web.canGoBack()) web.goBack();
        else super.onBackPressed();
    }

    private boolean ours(Uri u) {
        return u != null && "https".equals(u.getScheme()) && home.getHost() != null && home.getHost().equals(u.getHost());
    }

    private boolean onOurPage() {
        String url = web.getUrl();
        return url != null && ours(Uri.parse(url));
    }

    // ---- events to the page ------------------------------------------------------------------

    /** A JSON object whose put never throws (keys are fixed strings). */
    static final class Event extends JSONObject {
        Event putSafe(String key, Object value) {
            try {
                put(key, value == null ? JSONObject.NULL : value);
            } catch (JSONException ignored) {
            }
            return this;
        }
    }

    private static Event event(String type) { return new Event().putSafe("type", type); }

    private void emit(JSONObject e) {
        String js = "window.__vfNative&&window.__vfNative.emit(" + JSONObject.quote(e.toString()) + ")";
        main.post(() -> web.evaluateJavascript(js, null));
    }

    @Override
    public void onUssdUpdate(String id, String status, String text) {
        onUssdDetail(id, status, text, null);
    }

    @Override
    public void onUssdDetail(String id, String status, String text, Map<String, String> detail) {
        if ("pin".equals(status)) main.post(this::micOffForPin);
        if ("choose".equals(status) && text != null) main.post(() -> guideChoice(text, false));
        Event e = event("ussd").putSafe("id", id).putSafe("status", status).putSafe("text", text);
        if (detail != null && !detail.isEmpty()) e.putSafe("detail", new JSONObject(detail));
        emit(e);
    }

    /** MTN is asking for the PIN: nothing listens until it's over. */
    private void micOffForPin() {
        String id = listenId;
        listenId = null;
        if (recognizer != null) recognizer.cancel();
        if (id != null) {
            emit(event("listen").putSafe("id", id).putSafe("event", "error").putSafe("error", "not-allowed"));
            emit(event("listen").putSafe("id", id).putSafe("event", "end"));
        }
    }

    // ---- permissions ---------------------------------------------------------------------------

    private boolean granted(String p) { return checkSelfPermission(p) == PackageManager.PERMISSION_GRANTED; }

    private void withCall(Runnable then, Runnable refused) {
        // CALL_PHONE decides. READ_PHONE_STATE (and READ_PHONE_NUMBERS) only let a two-SIM phone
        // use the right SIM: asked once with it, even when calls were allowed before, never again
        // after a no.
        java.util.List<String> need = new java.util.ArrayList<>();
        if (!granted(Manifest.permission.CALL_PHONE)) need.add(Manifest.permission.CALL_PHONE);
        boolean askSims = !getSharedPreferences("ussd_launcher", MODE_PRIVATE).getBoolean("asked_sims", false);
        if (askSims && !granted(Manifest.permission.READ_PHONE_STATE)) need.add(Manifest.permission.READ_PHONE_STATE);
        if (askSims && android.os.Build.VERSION.SDK_INT >= 26 && !granted(Manifest.permission.READ_PHONE_NUMBERS)) need.add(Manifest.permission.READ_PHONE_NUMBERS);
        if (need.isEmpty()) { then.run(); return; }
        getSharedPreferences("ussd_launcher", MODE_PRIVATE).edit().putBoolean("asked_sims", true).apply();
        afterCall = then;
        callRefused = refused;
        requestPermissions(need.toArray(new String[0]), ASK_CALL);
    }

    private void withMic(Runnable then, Runnable refused) {
        if (granted(Manifest.permission.RECORD_AUDIO)) { then.run(); return; }
        afterMic = then;
        micRefused = refused;
        requestPermissions(new String[] {Manifest.permission.RECORD_AUDIO}, ASK_MIC);
    }

    private void withContacts(Runnable then, Runnable refused) {
        if (granted(Manifest.permission.READ_CONTACTS)) { then.run(); return; }
        afterContacts = then;
        contactsRefused = refused;
        requestPermissions(new String[] {Manifest.permission.READ_CONTACTS}, ASK_CONTACTS);
    }

    /** One SMS permission (RECEIVE_SMS for new MoMo messages, READ_SMS for the last 30 days), asked for when the person turns it on. */
    private void withSms(String permission, Runnable then, Runnable refused) {
        if (granted(permission)) { then.run(); return; }
        afterSms = then;
        smsRefused = refused;
        requestPermissions(new String[] {permission}, ASK_SMS);
    }

    /** A MoMo message, to the page (gh.voicefinance.app.sms.MomoSms decided it may go). */
    private void emitMomo(String sender, String body, long at) {
        if (!onOurPage()) return;
        emit(event("momo_sms").putSafe("id", "momo" + at + "-" + Integer.toHexString((sender + body).hashCode()))
            .putSafe("sender", sender).putSafe("body", body).putSafe("at", at));
    }

    /** While the page is open, new MoMo messages go straight to it; those that came while it was closed go now. */
    private void momoLive() {
        gh.voicefinance.app.sms.MomoSmsReceiver.Companion.setDeliver((sender, body, at) -> {
            main.post(() -> emitMomo(sender, body, at));
            return kotlin.Unit.INSTANCE;
        });
        for (kotlin.Triple<String, String, Long> m : gh.voicefinance.app.sms.MomoSms.INSTANCE.takeWaiting(this)) emitMomo(m.getFirst(), m.getSecond(), m.getThird());
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] permissions, int[] results) {
        boolean ok = results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED;
        Runnable next;
        if (code == ASK_SMS) {
            next = ok ? afterSms : smsRefused;
            afterSms = smsRefused = null;
        } else if (code == ASK_CONTACTS) {
            next = ok ? afterContacts : contactsRefused;
            afterContacts = contactsRefused = null;
        } else {
            if (code == ASK_CALL) ok = granted(Manifest.permission.CALL_PHONE);
            next = code == ASK_CALL ? (ok ? afterCall : callRefused) : (ok ? afterMic : micRefused);
            afterCall = callRefused = afterMic = micRefused = null;
        }
        if (next != null) next.run();
    }

    // ---- USSD ----------------------------------------------------------------------------------

    private void ussd(String id, String status, String text) {
        emit(event("ussd").putSafe("id", id).putSafe("status", status).putSafe("text", text));
    }

    /**
     * The declared flow in a plan ({"flow": "SEND_MOMO_ON_NET", "phone": ..., "amountPesewas": ...}),
     * or null when the plan has none. Throws for a blocked flow or a bad value.
     */
    static MtnFlowRunner flowRunner(android.content.Context context, JSONObject flow) {
        if (flow == null) return null;
        Map<String, String> values = new HashMap<>();
        for (java.util.Iterator<String> it = flow.keys(); it.hasNext(); ) {
            String k = it.next();
            values.put(k, flow.isNull(k) ? null : flow.optString(k, null));
        }
        MtnFlowIntent intent = MtnFlowPlan.INSTANCE.intent(values);
        return new MtnFlowRunner(intent, 20);
    }

    private static boolean validCode(String code) { return code != null && code.matches("\\*[0-9*]{1,20}#"); }

    /**
     * Dials directly through UssdLauncher (ACTION_CALL, or the saved MTN SIM on dual-SIM phones).
     * notDialled runs when nothing was dialled (the SIM choice was cancelled, or the phone refused).
     */
    private void call(String code, Runnable dialled, Runnable notDialled) {
        DialResult r = launcher().dial(code);
        if (r instanceof DialResult.Dialing) {
            dialled.run();
        } else if (r instanceof DialResult.NeedsSimChoice) {
            java.util.List<SimOption> options = ((DialResult.NeedsSimChoice) r).getOptions();
            String[] labels = new String[options.size()];
            for (int i = 0; i < labels.length; i++) labels[i] = options.get(i).getLabel();
            new android.app.AlertDialog.Builder(this)
                .setTitle("Which SIM do you use for MoMo?")
                .setItems(labels, (d, which) -> {
                    launcher().saveMtnSim(options.get(which).getHandle());
                    call(code, dialled, notDialled);
                })
                .setNegativeButton(android.R.string.cancel, (d, w) -> notDialled.run())
                .setOnCancelListener(d -> notDialled.run())
                .show();
        } else {
            notDialled.run();
        }
    }

    private UssdLauncher ussdLauncher;

    private UssdLauncher launcher() {
        if (ussdLauncher == null) ussdLauncher = new UssdLauncher(this);
        return ussdLauncher;
    }

    // ---- speech --------------------------------------------------------------------------------

    private void listenNow(String id, String lang) {
        if (UssdSession.pausedAtPin() || !SpeechRecognizer.isRecognitionAvailable(this)) {
            emit(event("listen").putSafe("id", id).putSafe("event", "error").putSafe("error", UssdSession.pausedAtPin() ? "not-allowed" : "service-not-allowed"));
            emit(event("listen").putSafe("id", id).putSafe("event", "end"));
            return;
        }
        if (recognizer == null) {
            recognizer = SpeechRecognizer.createSpeechRecognizer(this);
            recognizer.setRecognitionListener(new RecognitionListener() {
                @Override public void onReadyForSpeech(Bundle b) {}
                @Override public void onBeginningOfSpeech() {}
                @Override public void onRmsChanged(float db) {
                    if (listenId != null) emit(event("level").putSafe("level", Math.max(0, Math.min(1, (db + 2) / 12))));
                }
                @Override public void onBufferReceived(byte[] b) {}
                @Override public void onEndOfSpeech() {}
                @Override public void onEvent(int t, Bundle b) {}

                @Override public void onPartialResults(Bundle b) {
                    ArrayList<String> heard = b.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                    if (listenId != null && heard != null && !heard.isEmpty()) {
                        emit(event("listen").putSafe("id", listenId).putSafe("event", "partial").putSafe("text", heard.get(0)));
                    }
                }

                @Override public void onResults(Bundle b) {
                    String id = listenId;
                    listenId = null;
                    if (id == null) return;
                    ArrayList<String> heard = b.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                    float[] conf = b.getFloatArray(SpeechRecognizer.CONFIDENCE_SCORES);
                    Event e = event("listen").putSafe("id", id).putSafe("event", "final")
                        .putSafe("text", heard == null || heard.isEmpty() ? "" : heard.get(0))
                        .putSafe("confidence", conf == null || conf.length == 0 ? 0 : (double) conf[0]);
                    emit(e);
                    emit(event("listen").putSafe("id", id).putSafe("event", "end"));
                }

                @Override public void onError(int error) {
                    String id = listenId;
                    listenId = null;
                    if (id == null) return;
                    String name;
                    switch (error) {
                        case SpeechRecognizer.ERROR_NO_MATCH:
                        case SpeechRecognizer.ERROR_SPEECH_TIMEOUT: name = "no-speech"; break;
                        case SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS: name = "not-allowed"; break;
                        case SpeechRecognizer.ERROR_CLIENT: name = "aborted"; break;
                        case SpeechRecognizer.ERROR_NETWORK:
                        case SpeechRecognizer.ERROR_NETWORK_TIMEOUT: name = "network"; break;
                        default: name = "audio-capture";
                    }
                    emit(event("listen").putSafe("id", id).putSafe("event", "error").putSafe("error", name));
                    emit(event("listen").putSafe("id", id).putSafe("event", "end"));
                }
            });
        }
        listenId = id;
        Intent i = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
        i.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
        i.putExtra(RecognizerIntent.EXTRA_LANGUAGE, lang == null || lang.isEmpty() ? "en-GH" : lang);
        i.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
        i.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1);
        recognizer.startListening(i);
    }

    /** What the page can call. Every method checks the page is the app's own site. */
    /**
     * A short click and buzz for each tap. The view's own haptic and sound effects only work when the
     * phone's "touch sounds" and "touch vibration" settings are on (often off on Samsung), so this
     * asks the vibrator and the system click sound directly. The click still follows silent mode.
     */
    private void tapFeedback() {
        try {
            android.os.Vibrator v = Build.VERSION.SDK_INT >= 31
                ? getSystemService(android.os.VibratorManager.class).getDefaultVibrator()
                : getSystemService(android.os.Vibrator.class);
            if (v != null && v.hasVibrator()) {
                if (Build.VERSION.SDK_INT >= 29) v.vibrate(android.os.VibrationEffect.createPredefined(android.os.VibrationEffect.EFFECT_CLICK));
                else v.vibrate(android.os.VibrationEffect.createOneShot(20, android.os.VibrationEffect.DEFAULT_AMPLITUDE));
            }
        } catch (RuntimeException ignored) {
            // No vibrator, or not allowed: the click alone.
        }
        android.media.AudioManager audio = getSystemService(android.media.AudioManager.class);
        if (audio != null) audio.playSoundEffect(android.media.AudioManager.FX_KEY_CLICK, 0.6f);
    }

    // ---- guided USSD steps: read the options out, listen for the choice --------------------------

    private static final String GUIDE = "guide";
    /** The guided prompt being read right now (null when quiet), and how far the voice has got in it. */
    private volatile String speaking;
    private volatile int spokenAt;
    private boolean guideListening;
    private static final java.util.regex.Pattern READ_THEM = java.util.regex.Pattern.compile(
        "\\b(read|options|choices|repeat|what are|kenkan|san ka)\\b", java.util.regex.Pattern.CASE_INSENSITIVE);
    private SpeechRecognizer guideRecognizer;
    private String guideScreen;

    /**
     * A screen the plan doesn't cover: a short prompt, then listen at once (the network's menu times
     * out, so the options are on the card and read aloud only when asked: "read them").
     */
    private void guideChoice(String screen, boolean again) {
        guideChoice(screen, again, false);
    }

    private void guideChoice(String screen, boolean again, boolean readAll) {
        UssdSession s = UssdSession.active();
        if (s == null || s.stage != UssdSession.Stage.AWAIT_CHOICE) return;
        guideScreen = screen;
        boolean menu = !UssdDriver.options(screen).isEmpty();
        String say = readAll ? s.words.choose + " " + UssdDriver.spokenOptions(screen)
            : again ? s.words.again
            : menu ? s.words.chooseShort
            : UssdDriver.withoutPinQuestion(screen) + ". " + s.words.answer;
        if (s.speak && ttsReady) {
            tts.setLanguage(Locale.UK);
            // Listen while it speaks, so the person can answer or cut in at once (even in the middle of
            // the options). What the voice has only just said is its own echo and is never the answer.
            String text = SpokenMoney.say(say);
            speaking = text;
            spokenAt = 0;
            tts.speak(text, TextToSpeech.QUEUE_FLUSH, null, GUIDE);
            listenForChoice();
        } else {
            listenForChoice();
        }
    }

    /** One spoken answer for the waiting step (menu labels are in English on the networks' menus). */
    private void listenForChoice() {
        UssdSession s = UssdSession.active();
        if (s == null || s.stage != UssdSession.Stage.AWAIT_CHOICE || UssdSession.pausedAtPin()) return;
        if (!granted(Manifest.permission.RECORD_AUDIO) || !SpeechRecognizer.isRecognitionAvailable(this)) {
            UssdService.tapIt(); // no microphone: the card asks them to tap it
            return;
        }
        if (guideRecognizer == null) {
            guideRecognizer = SpeechRecognizer.createSpeechRecognizer(this);
            guideRecognizer.setRecognitionListener(new RecognitionListener() {
                @Override public void onReadyForSpeech(Bundle b) {}
                @Override public void onBeginningOfSpeech() {}
                @Override public void onRmsChanged(float db) {}
                @Override public void onBufferReceived(byte[] b) {}
                @Override public void onEndOfSpeech() {}
                @Override public void onEvent(int t, Bundle b) {}
                @Override public void onPartialResults(Bundle b) {
                    ArrayList<String> heard = b.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                    String now = speaking;
                    if (now != null && heard != null && !heard.isEmpty() && !BargeIn.recentEcho(heard.get(0), now, spokenAt)) {
                        speaking = null;
                        tts.stop();
                    }
                }
                @Override public void onResults(Bundle b) {
                    guideListening = false;
                    ArrayList<String> heard = b.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                    String said = heard == null || heard.isEmpty() ? "" : heard.get(0);
                    // Only how much was heard, never the words (the Test log is shared for fixing).
                    UssdLog.i("Voice", "menu choice heard: " + (said.isEmpty() ? 0 : said.trim().split("\\s+").length) + " word(s)" + (speaking != null ? " while speaking" : ""));
                    // Only the voice coming back through the speaker (while it still talks): keep listening.
                    String now = speaking;
                    if (now != null && !said.isEmpty() && BargeIn.recentEcho(said, now, spokenAt)) {
                        listenForChoice();
                        return;
                    }
                    // "Read them", "what are the options", "repeat": the options aloud, then listen again.
                    if (guideScreen != null && READ_THEM.matcher(said).find()) { guideChoice(guideScreen, false, true); return; }
                    String outcome = UssdService.choose(said);
                    UssdLog.i("Voice", "menu choice outcome: " + outcome);
                    afterChoice(outcome);
                }
                @Override public void onError(int error) {
                    guideListening = false;
                    UssdLog.i("Voice", "menu choice error " + error + (speaking != null ? " while speaking" : ""));
                    // Timed out while the prompt was still playing: listen again instead of saying "sorry".
                    if (speaking != null) { listenForChoice(); return; }
                    if (error == SpeechRecognizer.ERROR_RECOGNIZER_BUSY) { main.postDelayed(MainActivity.this::listenForChoice, 300); return; }
                    afterChoice(UssdService.choose(""));
                }
            });
        }
        Intent i = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
        i.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
        i.putExtra(RecognizerIntent.EXTRA_LANGUAGE, "en-GH");
        i.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1);
        i.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
        try {
            guideListening = true;
            guideRecognizer.startListening(i);
            UssdLog.i("Voice", "menu choice: listening");
        } catch (RuntimeException e) {
            UssdLog.i("Voice", "menu choice: could not listen (" + e.getClass().getSimpleName() + ")");
            afterChoice(UssdService.choose(""));
        }
    }

    private void afterChoice(String outcome) {
        if ("again".equals(outcome) && guideScreen != null) guideChoice(guideScreen, true);
    }

    final class Bridge {

        /** A tap on a button: the phone's own click sound and a light buzz (both follow the phone's touch settings). */
        /** The pop-up: open the full app with a request for it to check and confirm (?ask=…). */
        @JavascriptInterface
        public void openApp(String ask) {
            main.post(() -> {
                Uri.Builder b = home.buildUpon();
                if (ask != null && !ask.trim().isEmpty()) b.appendQueryParameter("ask", ask.trim().length() > 160 ? ask.trim().substring(0, 160) : ask.trim());
                Intent i = new Intent(MainActivity.this, MainActivity.class).setData(b.build()).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(i);
                if (isAssist()) finish();
            });
        }

        /** Android's "Digital assistant app" setting, where the person picks Voice Finance. */
        @JavascriptInterface
        public void openAssistantSettings() {
            main.post(() -> {
                for (String action : new String[] {Settings.ACTION_VOICE_INPUT_SETTINGS, "android.settings.MANAGE_DEFAULT_APPS_SETTINGS", Settings.ACTION_SETTINGS}) {
                    try {
                        startActivity(new Intent(action));
                        return;
                    } catch (Exception ignored) {
                    }
                }
            });
        }

        /** "Scan a bill": a photo is read on the phone; only its words come back (a "scan" event). */
        @JavascriptInterface
        public void scanBill(String id) {
            main.post(() -> {
                if (onOurPage() && !isAssist() && id != null && id.matches("b\\d{1,6}")) billScan.start(id);
            });
        }

        /** The pop-up: close it (tapped outside, or said goodbye). */
        @JavascriptInterface
        public void closeAssist() {
            main.post(() -> {
                if (isAssist()) finish();
            });
        }

        @JavascriptInterface
        public void tap() {
            main.post(MainActivity.this::tapFeedback);
        }

        @JavascriptInterface
        public String status() {
            return event("status")
                .putSafe("version", BuildConfig.VERSION_NAME)
                .putSafe("call", granted(Manifest.permission.CALL_PHONE))
                .putSafe("mic", granted(Manifest.permission.RECORD_AUDIO))
                .putSafe("menus", UssdService.isOn())
                .putSafe("tts", ttsReady)
                .toString();
        }

        /** One-step codes like *124#: dials in the background and answers with MTN's words. */
        @JavascriptInterface
        public void askUssd(String id, String code) {
            main.post(() -> {
                if (!onOurPage() || !validCode(code)) return;
                withCall(() -> {
                    TelephonyManager tm = getSystemService(TelephonyManager.class);
                    try {
                        tm.sendUssdRequest(code, new TelephonyManager.UssdResponseCallback() {
                            @Override
                            public void onReceiveUssdResponse(TelephonyManager t, String request, CharSequence response) {
                                ussd(id, "result", response == null ? "" : response.toString());
                            }

                            @Override
                            public void onReceiveUssdResponseFailed(TelephonyManager t, String request, int failure) {
                                ussd(id, "failed", null);
                            }
                        }, main);
                    } catch (SecurityException e) {
                        ussd(id, "no_permission", null);
                    }
                }, () -> ussd(id, "no_permission", null));
            });
        }

        /**
         * Menus like *170#: opens the code and, with the accessibility service on, goes through the
         * menu by plan (JSON: menu labels, number, amount, reference, words for the status card,
         * speak, readOnly) and stops at the PIN.
         */
        @JavascriptInterface
        public void runUssd(String id, String planJson) {
            main.post(() -> {
                if (!onOurPage()) return;
                try {
                    JSONObject p = new JSONObject(planJson);
                    String code = p.getString("code");
                    if (!validCode(code)) return;
                    if (!UssdService.isOn()) { UssdLog.i("App", "run " + code + ": Fill in MTN menus is off"); ussd(id, "menus_off", null); return; }
                    UssdDriver.Plan plan = new UssdDriver.Plan();
                    JSONArray menu = p.optJSONArray("menu");
                    for (int i = 0; menu != null && i < menu.length(); i++) plan.menu.add(menu.getString(i));
                    plan.number = p.isNull("number") ? null : p.optString("number", null);
                    plan.amount = p.isNull("amount") ? null : p.optString("amount", null);
                    plan.reference = p.isNull("reference") ? null : p.optString("reference", null);
                    // The person's own words for the choices ahead ("data bundles", "1GB"), at most 6.
                    JSONArray say = p.optJSONArray("say");
                    for (int i = 0; say != null && i < say.length() && i < 6; i++) {
                        String w = say.optString(i, "").trim();
                        if (!w.isEmpty() && w.length() <= 60) plan.say.add(w);
                    }
                    UssdSession.Words words = new UssdSession.Words();
                    JSONObject w = p.optJSONObject("words");
                    if (w != null) {
                        words.title = w.optString("title", words.title);
                        words.working = w.optString("working", words.working);
                        words.chose = w.optString("chose", words.chose);
                        words.number = w.optString("number", words.number);
                        words.amount = w.optString("amount", words.amount);
                        words.reference = w.optString("reference", words.reference);
                        words.pinBefore = w.optString("pinBefore", words.pinBefore);
                        words.pinAfter = w.optString("pinAfter", words.pinAfter);
                        words.result = w.optString("result", words.result);
                        words.lost = w.optString("lost", words.lost);
                        words.failed = w.optString("failed", words.failed);
                        words.pendingCheck = w.optString("pendingCheck", words.pendingCheck);
                        words.handoff = w.optString("handoff", words.handoff);
                        words.close = w.optString("close", words.close);
                        words.choose = w.optString("choose", words.choose);
                        words.again = w.optString("again", words.again);
                        words.tapIt = w.optString("tapIt", words.tapIt);
                        words.answer = w.optString("answer", words.answer);
                        words.chooseShort = w.optString("chooseShort", words.chooseShort);
                    }
                    boolean speak = p.optBoolean("speak", false);
                    boolean speakResult = p.optBoolean("speakResult", false);
                    boolean readOnly = p.optBoolean("readOnly", false);
                    // Guided (default): screens the plan doesn't cover are read out and the person
                    // says the choice, so any menu option works (airtime, loans, other networks).
                    boolean guided = p.optBoolean("guided", true);
                    MtnFlowRunner runner;
                    try {
                        runner = flowRunner(MainActivity.this, p.optJSONObject("flow"));
                    } catch (UnsupportedSensitiveFlowException e) {
                        UssdLog.i("App", "run " + code + ": blocked " + e.getMessage());
                        ussd(id, "blocked", e.getMessage());
                        return;
                    } catch (IllegalArgumentException e) {
                        UssdLog.i("App", "run " + code + ": bad flow value (" + e.getMessage() + ")");
                        ussd(id, "failed", null);
                        return;
                    }
                    if (runner != null && FlowLocks.get(MainActivity.this).heldFor(runner.getIntent()) > 0) {
                        // The same payment broke a moment ago: My Approvals first, never a silent redial.
                        UssdLog.i("App", "run " + code + ": same payment held for My Approvals check");
                        ussd(id, "pending_check_approvals", null);
                        return;
                    }
                    UssdLog.i("App", "run " + code + " flow=" + (runner != null ? runner.getIntent().getClass().getSimpleName() : "menu") + " readOnly=" + readOnly);
                    if (!readOnly) {
                        // A menu that ends at a PIN: first make sure nothing else can see the screen.
                        ScreenGuard.beforePin(MainActivity.this, () -> startRun(id, code, plan, words, speak, speakResult, readOnly, guided, runner), () -> ussd(id, "ended", null));
                        return;
                    }
                    startRun(id, code, plan, words, speak, speakResult, readOnly, guided, runner);
                } catch (JSONException e) {
                    ussd(id, "failed", null);
                }
            });
        }

        private void startRun(String id, String code, UssdDriver.Plan plan, UssdSession.Words words, boolean speak, boolean speakResult, boolean readOnly, boolean guided, MtnFlowRunner runner) {
                    withCall(() -> {
                        UssdSession started = UssdSession.start(id, plan, words, speak, speakResult, readOnly, runner);
                        started.guided = runner == null && !readOnly && guided;
                        // Spoken choices over the menu: keep the mic on while the menu covers the app.
                        if (started.guided && granted(Manifest.permission.RECORD_AUDIO)) MicService.start(MainActivity.this);
                        Map<String, String> detail = new HashMap<>();
                        if (runner != null) detail.put("clientTxnId", runner.getIntent().getClientTxnId());
                        call(code, () -> onUssdDetail(id, "filling", null, detail), () -> {
                            UssdSession.end();
                            ussd(id, "failed", null);
                        });
                    }, () -> { UssdLog.i("App", "run " + code + ": Phone permission refused"); ussd(id, "no_permission", null); });
        }

        /** Our sign-in page waits for its SMS code: Google's consent screen, see SMS_CODE_JS. */
        @JavascriptInterface
        public void smsCode(String id) {
            main.post(() -> {
                if (onOurPage() && id != null && id.matches("sms\\d{1,6}")) smsConsent.start(id);
            });
        }

        @JavascriptInterface
        public void smsStop() {
            main.post(() -> smsConsent.stop());
        }

        // ---- MoMo messages (wallet linking): only after the in-app switch; only MoMo senders ----

        private boolean momoId(String id) { return id != null && id.matches("[A-Za-z0-9_-]{1,40}"); }

        /** "on", "off", or "no_permission" (turned on, but Android's SMS permission was taken away). */
        @JavascriptInterface
        public String momoSmsStatus() {
            if (!gh.voicefinance.app.sms.MomoSms.INSTANCE.isOn(MainActivity.this)) return "off";
            return granted(Manifest.permission.RECEIVE_SMS) ? "on" : "no_permission";
        }

        /** The person turned MoMo messages on: Android asks for SMS permission, then new MoMo messages come in. */
        @JavascriptInterface
        public void momoSmsStart(String id) {
            main.post(() -> {
                if (!onOurPage() || !momoId(id) || isAssist()) return;
                withSms(Manifest.permission.RECEIVE_SMS, () -> {
                    gh.voicefinance.app.sms.MomoSms.INSTANCE.setOn(MainActivity.this, true);
                    UssdLog.i("MoMo SMS", "turned on");
                    emit(event("momo_sms_status").putSafe("id", id).putSafe("status", "on"));
                    momoLive();
                }, () -> emit(event("momo_sms_status").putSafe("id", id).putSafe("status", "no_permission")));
            });
        }

        /** Turned off: nothing more is read, and any waiting messages are forgotten. */
        @JavascriptInterface
        public void momoSmsStop() {
            main.post(() -> {
                if (!onOurPage()) return;
                gh.voicefinance.app.sms.MomoSms.INSTANCE.setOn(MainActivity.this, false);
                gh.voicefinance.app.sms.MomoSmsReceiver.Companion.setDeliver(null);
                UssdLog.i("MoMo SMS", "turned off");
            });
        }

        /** The page is ready for MoMo messages: those that came while the app was closed, then new ones live. */
        @JavascriptInterface
        public void momoSmsReady() {
            main.post(() -> {
                if (!onOurPage() || isAssist() || !gh.voicefinance.app.sms.MomoSms.INSTANCE.isOn(MainActivity.this)) return;
                momoLive();
            });
        }

        /** On request: the last 30 days of MoMo messages (Android asks for READ_SMS first). Only MoMo senders. */
        @JavascriptInterface
        public void momoHistory(String id) {
            main.post(() -> {
                if (!onOurPage() || !momoId(id) || isAssist() || !gh.voicefinance.app.sms.MomoSms.INSTANCE.isOn(MainActivity.this)) return;
                withSms(Manifest.permission.READ_SMS, () -> new Thread(() -> {
                    JSONArray messages = new JSONArray();
                    JSONArray unlisted = new JSONArray();
                    int fromMomo = 0;
                    int withSecret = 0;
                    try {
                        gh.voicefinance.app.sms.MomoSmsReceiver.Companion.Found found = gh.voicefinance.app.sms.MomoSmsReceiver.Companion.history(getContentResolver(), System.currentTimeMillis());
                        for (kotlin.Triple<String, String, Long> m : found.getMessages()) {
                            messages.put(new JSONObject().put("sender", m.getFirst()).put("body", m.getSecond()).put("at", m.getThird()));
                        }
                        // Counts, and only the NAMES of unlisted senders whose texts look like MoMo: never their texts.
                        fromMomo = found.getFromMomo();
                        withSecret = found.getWithSecret();
                        for (String name : found.getUnlisted()) unlisted.put(name);
                    } catch (SecurityException | JSONException e) {
                        // Permission withdrawn meanwhile: answer with what we have.
                    }
                    Event e = event("momo_sms_history").putSafe("id", id).putSafe("status", "ok").putSafe("from_momo", fromMomo).putSafe("with_secret", withSecret);
                    try {
                        e.put("messages", messages);
                        e.put("unlisted", unlisted);
                    } catch (JSONException ignored) {
                    }
                    UssdLog.i("MoMo SMS", "history: " + messages.length() + " MoMo message(s) passed on, " + fromMomo + " from MoMo senders, " + withSecret + " with a code, " + unlisted.length() + " unlisted sender(s)");
                    emit(e);
                }).start(), () -> emit(event("momo_sms_history").putSafe("id", id).putSafe("status", "no_permission").putSafe("messages", new JSONArray())));
            });
        }

        /**
         * Saves a file the page made (a statement or receipt) in the phone's Downloads folder: a
         * download link does nothing inside the app. Plain text only (CSV or TXT), at most 2 MB.
         * Answers {"type":"file_saved","id","ok","name"}.
         */
        @JavascriptInterface
        public void saveFile(String id, String name, String mime, String text) {
            main.post(() -> {
                if (!onOurPage()) return;
                boolean okName = name != null && name.matches("[A-Za-z0-9._-]{1,80}") && (name.endsWith(".csv") || name.endsWith(".txt"));
                boolean okMime = "text/csv".equals(mime) || "text/plain".equals(mime);
                if (!okName || !okMime || text == null || text.length() > 2_000_000) {
                    emit(event("file_saved").putSafe("id", id).putSafe("ok", false).putSafe("name", name));
                    return;
                }
                new Thread(() -> {
                    boolean ok = false;
                    try {
                        byte[] bytes = text.getBytes(java.nio.charset.StandardCharsets.UTF_8);
                        if (android.os.Build.VERSION.SDK_INT >= 29) {
                            android.content.ContentValues v = new android.content.ContentValues();
                            v.put(android.provider.MediaStore.Downloads.DISPLAY_NAME, name);
                            v.put(android.provider.MediaStore.Downloads.MIME_TYPE, mime);
                            v.put(android.provider.MediaStore.Downloads.IS_PENDING, 1);
                            android.net.Uri uri = getContentResolver().insert(android.provider.MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
                            if (uri != null) {
                                try (java.io.OutputStream out = getContentResolver().openOutputStream(uri)) {
                                    if (out != null) { out.write(bytes); ok = true; }
                                }
                                v.clear();
                                v.put(android.provider.MediaStore.Downloads.IS_PENDING, 0);
                                getContentResolver().update(uri, v, null, null);
                            }
                        } else {
                            java.io.File dir = getExternalFilesDir(android.os.Environment.DIRECTORY_DOWNLOADS);
                            if (dir != null && (dir.isDirectory() || dir.mkdirs())) {
                                try (java.io.FileOutputStream out = new java.io.FileOutputStream(new java.io.File(dir, name))) {
                                    out.write(bytes);
                                    ok = true;
                                }
                            }
                        }
                    } catch (java.io.IOException | RuntimeException e) {
                        UssdLog.w("Files", "could not save a file", e);
                    }
                    final boolean saved = ok;
                    main.post(() -> {
                        if (saved) android.widget.Toast.makeText(MainActivity.this, "Saved in Downloads: " + name, android.widget.Toast.LENGTH_LONG).show();
                        emit(event("file_saved").putSafe("id", id).putSafe("ok", saved).putSafe("name", name));
                    });
                }).start();
            });
        }

        /** The number the person signed in with: on a two-SIM phone, the SIM with this number is used for MoMo. */
        @JavascriptInterface
        public void setOwnPhone(String e164) {
            main.post(() -> {
                if (!onOurPage()) return;
                launcher().setOwnNumber(e164 != null && e164.matches("\\+?[0-9]{9,15}") ? e164 : null);
            });
        }

        /** {"sims": n, "saved": "SIM 2 · MTN"|null}: how many SIMs the app can see, and the MoMo one. */
        @JavascriptInterface
        public String simInfo() {
            try {
                int n = launcher().simOptions().size();
                String saved = launcher().savedLabel();
                return new JSONObject().put("sims", n).put("saved", saved == null ? JSONObject.NULL : saved).toString();
            } catch (JSONException | RuntimeException e) {
                return "{\"sims\":0,\"saved\":null}";
            }
        }

        /** The active SIMs (see UssdLauncher.simCards) as a JSON array; the page works out each network. */
        @JavascriptInterface
        public String simCards() {
            try {
                org.json.JSONArray out = new org.json.JSONArray();
                for (java.util.Map<String, Object> card : launcher().simCards()) out.put(new JSONObject(card));
                return out.toString();
            } catch (RuntimeException e) {
                return "[]";
            }
        }

        /** Dials MoMo on the SIM with this subscription id from now on; true when saved. */
        @JavascriptInterface
        public boolean useSim(int subscriptionId) {
            try {
                return launcher().useSubscription(subscriptionId);
            } catch (RuntimeException e) {
                return false;
            }
        }

        /** Asks which SIM is the MoMo line (from Profile); answers {"type":"sim","id","label"|null}. */
        @JavascriptInterface
        public void chooseSim(String id) {
            main.post(() -> {
                if (!onOurPage()) return;
                getSharedPreferences("ussd_launcher", MODE_PRIVATE).edit().remove("asked_sims").apply();
                withCall(() -> {
                    java.util.List<SimOption> options = launcher().simOptions();
                    if (options.size() < 2) { emit(event("sim").putSafe("id", id).putSafe("label", null).putSafe("sims", options.size())); return; }
                    String[] labels = new String[options.size()];
                    for (int i = 0; i < labels.length; i++) labels[i] = options.get(i).getLabel();
                    new android.app.AlertDialog.Builder(MainActivity.this)
                        .setTitle("Which SIM do you use for MoMo?")
                        .setItems(labels, (d, which) -> {
                            launcher().saveMtnSim(options.get(which).getHandle());
                            emit(event("sim").putSafe("id", id).putSafe("label", labels[which]).putSafe("sims", options.size()));
                        })
                        .setNegativeButton(android.R.string.cancel, (d, w) -> emit(event("sim").putSafe("id", id).putSafe("label", launcher().savedLabel()).putSafe("sims", options.size())))
                        .show();
                }, () -> emit(event("sim").putSafe("id", id).putSafe("label", null).putSafe("sims", 0)));
            });
        }

        /** Opens the code in the phone app without going through the menu. */
        @JavascriptInterface
        public void dial(String id, String code) {
            main.post(() -> {
                if (!onOurPage() || !validCode(code)) return;
                ScreenGuard.beforePin(MainActivity.this,
                    () -> withCall(() -> call(code, () -> ussd(id, "opened", null), () -> ussd(id, "failed", null)), () -> ussd(id, "no_permission", null)),
                    () -> ussd(id, "ended", null));
            });
        }

        /**
         * Searches the phone's contacts for one spoken name, on the phone, and answers with only
         * the matches (at most 10, Ghana mobile numbers): never the whole list, never stored or logged.
         */
        @JavascriptInterface
        public void findContacts(String id, String name) {
            main.post(() -> {
                if (!onOurPage() || id == null || name == null || name.trim().isEmpty() || name.length() > 60) return;
                withContacts(() -> new Thread(() -> {
                    JSONArray matches = new JSONArray();
                    try {
                        for (kotlin.Pair<String, String> m : PhoneContacts.search(getContentResolver(), name)) {
                            matches.put(new JSONObject().put("name", m.getFirst()).put("national", m.getSecond()));
                        }
                    } catch (SecurityException | JSONException e) {
                        // Permission withdrawn meanwhile, or a bad row: answer with what we have.
                    }
                    Event e = event("contacts").putSafe("id", id).putSafe("status", "ok");
                    try {
                        e.put("matches", matches);
                    } catch (JSONException ignored) {
                    }
                    emit(e);
                }).start(), () -> emit(event("contacts").putSafe("id", id).putSafe("status", "no_permission")));
            });
        }

        @JavascriptInterface
        public void openMenuSettings() {
            main.post(() -> {
                if (onOurPage()) startActivity(new Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS));
            });
        }

        @JavascriptInterface
        public void listen(String id, String lang) {
            main.post(() -> {
                if (!onOurPage()) return;
                withMic(() -> listenNow(id, lang), () -> {
                    emit(event("listen").putSafe("id", id).putSafe("event", "error").putSafe("error", "not-allowed"));
                    emit(event("listen").putSafe("id", id).putSafe("event", "end"));
                });
            });
        }

        @JavascriptInterface
        public void stopListening() {
            main.post(() -> {
                String id = listenId;
                listenId = null;
                if (recognizer != null) recognizer.cancel();
                if (id != null) {
                    emit(event("listen").putSafe("id", id).putSafe("event", "error").putSafe("error", "aborted"));
                    emit(event("listen").putSafe("id", id).putSafe("event", "end"));
                }
            });
        }

        /** The phone's voices, as [{name, lang}]. */
        @JavascriptInterface
        public String voices() {
            JSONArray out = new JSONArray();
            if (!ttsReady) return out.toString();
            try {
                for (Voice v : tts.getVoices()) {
                    if (v.getFeatures() != null && v.getFeatures().contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED)) continue;
                    out.put(new Event().putSafe("name", v.getName()).putSafe("lang", v.getLocale().toLanguageTag()));
                }
            } catch (Exception ignored) {
            }
            return out.toString();
        }

        @JavascriptInterface
        public void speak(String id, String text, String lang, String voiceName, float rate) {
            main.post(() -> {
                if (!onOurPage() || !ttsReady) {
                    emit(event("tts").putSafe("id", id).putSafe("event", "end").putSafe("error", "no_engine"));
                    return;
                }
                Voice chosen = null;
                try {
                    for (Voice v : tts.getVoices()) if (v.getName().equals(voiceName)) chosen = v;
                } catch (Exception ignored) {
                }
                if (chosen != null) tts.setVoice(chosen);
                else if (lang != null && !lang.isEmpty() && tts.setLanguage(Locale.forLanguageTag(lang)) < 0) {
                    // No voice for this language on the phone (Twi usually): say so, so the page can
                    // use the server's voice instead of reading Twi in an English accent, or nothing.
                    UssdLog.i("App", "speak: no phone voice for " + lang);
                    emit(event("tts").putSafe("id", id).putSafe("event", "end").putSafe("error", "no_voice"));
                    return;
                }
                tts.setSpeechRate(rate > 0 ? rate : 1f);
                tts.speak(text, TextToSpeech.QUEUE_FLUSH, null, id);
            });
        }

        @JavascriptInterface
        public void stopSpeaking() {
            main.post(() -> { if (ttsReady) tts.stop(); });
        }
    }
}
