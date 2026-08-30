package com.example.emergencydemo

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.res.ColorStateList
import android.graphics.drawable.GradientDrawable
import android.media.AudioManager
import android.media.ToneGenerator
import android.os.BatteryManager
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.view.View
import android.view.WindowManager
import android.widget.Button
import android.widget.TextView
import com.example.emergencydemo.battery.BatteryHelper
import com.example.emergencydemo.models.ResponseResult
import com.example.emergencydemo.net.ApiClient
import com.example.emergencydemo.presentation.SeverityPresentation
import com.example.emergencydemo.storage.DevicePrefs
import com.example.emergencydemo.util.BackgroundTask

/**
 * Emergency screen - the centerpiece of the demo. Shows the active alert and
 * keeps a repeating tone + repeating vibration running until the user
 * explicitly responds (SAFE or NEED_HELP) or leaves this screen. Either
 * response can be changed later by tapping the other button again, which
 * simply overwrites this device's response server-side (see backend
 * store.js) rather than adding a new one; changing a response later never
 * restarts the alarm, since it is only ever started once, in onCreate().
 *
 * PERSISTENT ALARM DESIGN (kept lifecycle-safe on purpose):
 * - Vibration uses the platform's own indefinite-repeat support
 *   (VibrationEffect.createWaveform(pattern, repeatIndex = 0) on API 26+,
 *   legacy vibrator.vibrate(pattern, repeatIndex = 0) below that) - no
 *   Handler loop is needed to keep the vibration going.
 * - ToneGenerator has no built-in "repeat forever" mode, so the tone is
 *   re-triggered by a single self-rescheduling Handler/Runnable
 *   (`toneHandler`/`toneRunnable`), started once from onCreate().
 * - stopAlarm() is idempotent and is the only place that cancels the
 *   vibrator, removes the pending tone callback, and releases the
 *   ToneGenerator. It runs immediately when SAFE/NEED_HELP is tapped
 *   (before the network call, per spec) and again from onPause()/
 *   onDestroy() as a lifecycle-safety net, so the alarm can never keep
 *   running (and no Handler callback can ever leak) once this screen is
 *   gone from the foreground.
 * - This never touches Do Not Disturb, never requests a special/privileged
 *   permission, and never uses a hidden API - STREAM_ALARM plus the public
 *   Vibrator/VibrationEffect APIs only.
 *
 * SHOWS OVER A LOCKED SCREEN AND WAKES THE DEVICE (see showOverLockScreenAndWake()) - this is
 * what makes an alert that arrives while the phone is locked/asleep appear immediately and
 * "suddenly" instead of silently waiting for the user to unlock and open the app themselves.
 * It does NOT dismiss/unlock the keyguard - the screen and its SAFE/NEED_HELP buttons are shown
 * and usable directly on top of the lock screen, the same way an incoming call is, without
 * forcing entry of a PIN/pattern.
 */
class EmergencyActivity : Activity() {

    private lateinit var prefs: DevicePrefs

    private lateinit var lowPowerBanner: TextView
    private lateinit var alertTitleText: TextView
    private lateinit var alertSeverityBadge: TextView
    private lateinit var alertHazardText: TextView
    private lateinit var alertInstructionsText: TextView
    private lateinit var batteryTextEmergency: TextView
    private lateinit var safeButton: Button
    private lateinit var needHelpButton: Button
    private lateinit var confirmationText: TextView
    private lateinit var emergencyErrorText: TextView

    private var vibrator: Vibrator? = null
    private var toneGenerator: ToneGenerator? = null
    private val toneHandler = Handler(Looper.getMainLooper())
    private var alarmActive = false

    // A self-referencing `object : Runnable` (rather than a lambda that
    // captures its own property before it finishes initializing) - this is
    // the deliberately safe form for a self-rescheduling Runnable.
    private val toneRunnable = object : Runnable {
        override fun run() {
            playToneOnce()
            if (alarmActive) {
                toneHandler.postDelayed(this, TONE_REPEAT_INTERVAL_MS)
            }
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        showOverLockScreenAndWake()
        setContentView(R.layout.activity_emergency)

        prefs = DevicePrefs(this)

        lowPowerBanner = findViewById(R.id.lowPowerBannerEmergency)
        alertTitleText = findViewById(R.id.alertTitleText)
        alertSeverityBadge = findViewById(R.id.alertSeverityBadge)
        alertHazardText = findViewById(R.id.alertHazardText)
        alertInstructionsText = findViewById(R.id.alertInstructionsText)
        batteryTextEmergency = findViewById(R.id.batteryTextEmergency)
        safeButton = findViewById(R.id.safeButton)
        needHelpButton = findViewById(R.id.needHelpButton)
        confirmationText = findViewById(R.id.confirmationText)
        emergencyErrorText = findViewById(R.id.emergencyErrorText)

        val severityRaw = intent.getStringExtra(EXTRA_ALERT_SEVERITY).orEmpty()
        alertTitleText.text = intent.getStringExtra(EXTRA_ALERT_TITLE).orEmpty()
        alertHazardText.text = intent.getStringExtra(EXTRA_ALERT_HAZARD).orEmpty()
        alertInstructionsText.text = intent.getStringExtra(EXTRA_ALERT_INSTRUCTIONS).orEmpty()
        bindSeverityBadge(severityRaw)

        refreshBatteryDisplay()
        startAlarm()

        safeButton.setOnClickListener { onRespondTapped("SAFE") }
        needHelpButton.setOnClickListener { onRespondTapped("NEED_HELP") }
    }

    override fun onPause() {
        super.onPause()
        // Leaving this screen (home button, task switch, back, etc.) is one
        // of the three explicit "stop" triggers from the spec - never let
        // the alarm keep making noise once the user is no longer looking at
        // the emergency screen.
        stopAlarm()
    }

    override fun onDestroy() {
        // Idempotent lifecycle-safety net in case onPause() was ever skipped
        // (e.g. the process is being torn down) - guarantees no dangling
        // Handler callback and no un-released ToneGenerator.
        stopAlarm()
        super.onDestroy()
    }

    /**
     * Lets this screen appear directly over a locked screen and wakes the device if it was
     * asleep - the platform-standard way an incoming call or alarm clock behaves. Deliberately
     * does NOT call requestDismissKeyguard() - that would force a PIN/pattern entry prompt,
     * which is an unnecessary extra interruption; SAFE/NEED_HELP are fully tappable directly on
     * top of the lock screen without unlocking it.
     */
    private fun showOverLockScreenAndWake() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
            setShowWhenLocked(true)
            setTurnScreenOn(true)
        } else {
            @Suppress("DEPRECATION")
            window.addFlags(
                WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or
                    WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON or
                    WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON
            )
        }
    }

    private fun bindSeverityBadge(severityRaw: String) {
        alertSeverityBadge.text = severityRaw.ifBlank { getString(R.string.severity_unknown) }
        val colorRes = when (SeverityPresentation.tierFor(severityRaw)) {
            SeverityPresentation.Tier.CRITICAL -> R.color.severityCritical
            SeverityPresentation.Tier.HIGH -> R.color.errorRed
            SeverityPresentation.Tier.MEDIUM -> R.color.warningOrange
            SeverityPresentation.Tier.NEUTRAL -> R.color.severityNeutral
        }
        (alertSeverityBadge.background as? GradientDrawable)?.setColor(getColor(colorRes))
    }

    private fun refreshBatteryDisplay() {
        val batteryIntent = registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
        val level = batteryIntent?.getIntExtra(BatteryManager.EXTRA_LEVEL, -1) ?: -1
        val scale = batteryIntent?.getIntExtra(BatteryManager.EXTRA_SCALE, -1) ?: -1
        val pct = BatteryHelper.computePercentage(level, scale)

        if (pct == null) {
            batteryTextEmergency.text = getString(R.string.battery_unknown)
            lowPowerBanner.visibility = View.GONE
        } else {
            batteryTextEmergency.text = getString(R.string.battery_format, pct)
            lowPowerBanner.visibility = if (BatteryHelper.isLowPower(pct)) View.VISIBLE else View.GONE
        }
    }

    // ---- Persistent alarm (repeating tone + repeating vibration) --------------

    /**
     * Starts both loops exactly once. Best-effort throughout: a device or
     * emulator missing a vibrator or audio output must never crash the
     * emergency screen - the visual alert is what matters most.
     */
    private fun startAlarm() {
        if (alarmActive) return
        alarmActive = true
        startRepeatingVibration()
        toneHandler.post(toneRunnable)
    }

    /**
     * Idempotent: safe to call from a button tap, onPause(), and onDestroy()
     * without worrying about double-cancelling or double-releasing.
     */
    private fun stopAlarm() {
        if (!alarmActive) return
        alarmActive = false
        toneHandler.removeCallbacks(toneRunnable)
        try {
            vibrator?.cancel()
        } catch (e: Exception) {
            // Best-effort.
        }
        vibrator = null
        try {
            toneGenerator?.release()
        } catch (e: Exception) {
            // Best-effort.
        }
        toneGenerator = null
    }

    private fun startRepeatingVibration() {
        try {
            val v: Vibrator? = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                val manager = getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as? VibratorManager
                manager?.defaultVibrator
            } else {
                @Suppress("DEPRECATION")
                getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator
            }
            if (v != null && v.hasVibrator()) {
                // repeatIndex = 0 means "repeat the whole pattern from the
                // start forever" - this is what makes the vibration persist
                // without any Handler loop of our own. vibrator.cancel() in
                // stopAlarm() is the only thing that ever ends it.
                val pattern = longArrayOf(0, 500, 200, 500, 200, 500, 400)
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    v.vibrate(VibrationEffect.createWaveform(pattern, 0))
                } else {
                    @Suppress("DEPRECATION")
                    v.vibrate(pattern, 0)
                }
                vibrator = v
            }
        } catch (e: Exception) {
            // Best-effort - never let a missing vibrator break the screen.
        }
    }

    private fun playToneOnce() {
        try {
            var tg = toneGenerator
            if (tg == null) {
                // NOTE: TONE_CDMA_EMERGENCY_RINGBACK_TONE_ON is not a valid
                // constant on the real Android SDK (confirmed by an actual
                // compile failure on-device) - TONE_CDMA_ALERT_CALL_GUARD is
                // the correct, available tone constant. Do not revert this.
                tg = ToneGenerator(AudioManager.STREAM_ALARM, ToneGenerator.MAX_VOLUME)
                toneGenerator = tg
            }
            tg.startTone(ToneGenerator.TONE_CDMA_ALERT_CALL_GUARD, TONE_DURATION_MS.toInt())
        } catch (e: Exception) {
            // Best-effort - some devices/emulators have no audio output.
        }
    }

    // ---- Response handling -----------------------------------------------------

    private fun onRespondTapped(response: String) {
        // Stop the alarm immediately on tap, unconditionally - the spec is
        // explicit that this must not wait on the network call succeeding.
        stopAlarm()
        sendResponse(response)
    }

    private fun sendResponse(response: String) {
        val deviceId = prefs.deviceId
        val token = prefs.token
        emergencyErrorText.visibility = View.GONE

        if (deviceId == null || token == null) {
            emergencyErrorText.text = getString(R.string.error_device_not_registered)
            emergencyErrorText.visibility = View.VISIBLE
            return
        }

        safeButton.isEnabled = false
        needHelpButton.isEnabled = false

        BackgroundTask.run(
            work = { ApiClient.postResponse(deviceId, token, response) },
            onResult = { result ->
                safeButton.isEnabled = true
                needHelpButton.isEnabled = true
                result.onSuccess { json ->
                    try {
                        val parsed = ResponseResult.fromJson(json)
                        showConfirmation(parsed.response)
                    } catch (e: Exception) {
                        emergencyErrorText.text = getString(R.string.error_invalid_response)
                        emergencyErrorText.visibility = View.VISIBLE
                    }
                }
                result.onFailure { error ->
                    emergencyErrorText.text = describeError(error)
                    emergencyErrorText.visibility = View.VISIBLE
                }
            }
        )
    }

    /**
     * Both buttons stay enabled after a response, so the user can change
     * their mind (SAFE -> NEED_HELP or back) at any time - the backend
     * simply overwrites the stored response rather than counting a new one.
     * Tapping the other button again never restarts the alarm: startAlarm()
     * only ever runs once, from onCreate().
     */
    private fun showConfirmation(response: String) {
        confirmationText.text = if (response == "SAFE") {
            getString(R.string.confirmation_safe)
        } else {
            getString(R.string.confirmation_need_help)
        }
        confirmationText.visibility = View.VISIBLE
    }

    private fun describeError(error: Throwable): String {
        return if (error is ApiClient.ApiException) {
            when (error.kind) {
                ApiClient.ErrorKind.NETWORK -> getString(R.string.error_unreachable)
                ApiClient.ErrorKind.HTTP_ERROR -> getString(R.string.error_server_status, error.httpCode ?: 0)
                ApiClient.ErrorKind.PARSE_ERROR -> getString(R.string.error_invalid_response)
            }
        } else {
            getString(R.string.error_invalid_response)
        }
    }

    companion object {
        const val EXTRA_ALERT_TITLE = "extra_alert_title"
        const val EXTRA_ALERT_HAZARD = "extra_alert_hazard"
        const val EXTRA_ALERT_SEVERITY = "extra_alert_severity"
        const val EXTRA_ALERT_INSTRUCTIONS = "extra_alert_instructions"

        private const val TONE_DURATION_MS = 1500L
        private const val TONE_REPEAT_INTERVAL_MS = 1800L
    }
}
