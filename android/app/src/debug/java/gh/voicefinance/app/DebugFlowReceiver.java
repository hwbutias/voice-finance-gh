package gh.voicefinance.app;

import android.Manifest;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.util.Log;

import org.json.JSONException;
import org.json.JSONObject;

import gh.voicefinance.app.flow.FlowLocks;
import gh.voicefinance.app.flow.MtnFlowRegistry;
import gh.voicefinance.app.flow.MtnFlowRunner;
import gh.voicefinance.app.flow.UnsupportedSensitiveFlowException;

/**
 * Debug builds only. Runs one declared flow on a real phone, from a computer:
 *
 *   adb shell am broadcast -a gh.voicefinance.app.RUN_FLOW -n gh.voicefinance.app/.DebugFlowReceiver \
 *     --es flow '{"flow":"SEND_MOMO_ON_NET","phone":"0244001250","amountPesewas":"100","reference":"Test"}'
 *   adb logcat -s VF-USSD
 *
 * Keep the Voice Finance app open (Android only lets a visible app start a call). It stops at the
 * PIN like every flow: nothing is sent unless you type your PIN yourself.
 */
public class DebugFlowReceiver extends BroadcastReceiver {

    @Override
    public void onReceive(Context context, Intent intent) {
        String id = "adb-" + System.currentTimeMillis();
        try {
            JSONObject flow = new JSONObject(intent.getStringExtra("flow"));
            MtnFlowRunner runner = MainActivity.flowRunner(context, flow);
            if (!UssdService.isOn()) { Log.w(UssdLog.TAG, "menu filling is off in Accessibility settings"); return; }
            if (context.checkSelfPermission(Manifest.permission.CALL_PHONE) != PackageManager.PERMISSION_GRANTED) {
                Log.w(UssdLog.TAG, "allow Phone calls for Voice Finance first");
                return;
            }
            if (FlowLocks.get(context).heldFor(runner.getIntent()) > 0) {
                Log.w(UssdLog.TAG, "pending_check_approvals: this payment broke recently; check My Approvals first");
                return;
            }
            UssdSession.Words words = new UssdSession.Words();
            words.working = "Going through MTN's menu…";
            words.chose = "Chose: {x}";
            words.number = "Typed the number";
            words.amount = "Typed the amount";
            words.reference = "Typed the reference";
            words.pinBefore = "MTN shows:";
            words.pinAfter = "If that's right, enter your PIN. If not, press Cancel. I never see or type your PIN.";
            words.result = "MTN says:";
            words.lost = "I couldn't follow MTN's menu. Please carry on yourself on MTN's screen.";
            words.failed = "MTN said no. Nothing was sent.";
            words.pendingCheck = "MTN's session broke after the amount. Check My Approvals before trying again.";
            words.handoff = "Please do this step yourself on MTN's screen.";
            UssdSession.start(id, new UssdDriver.Plan(), words, true, true, false, runner);
            Log.d(UssdLog.TAG, "start " + id + " txn=" + runner.getIntent().getClientTxnId() + " steps=" + runner.getSteps());
            DialResult r = new UssdLauncher(context).dial(MtnFlowRegistry.CODE);
            if (!(r instanceof DialResult.Dialing)) {
                UssdSession.end();
                Log.w(UssdLog.TAG, "not dialled: " + r + " (choose the MTN SIM once in the app first)");
            }
        } catch (UnsupportedSensitiveFlowException e) {
            Log.w(UssdLog.TAG, "blocked: " + e.getMessage());
        } catch (JSONException | IllegalArgumentException | NullPointerException e) {
            Log.w(UssdLog.TAG, "bad flow: " + e.getMessage());
        }
    }
}
