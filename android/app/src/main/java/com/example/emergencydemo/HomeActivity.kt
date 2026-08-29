package com.example.emergencydemo

import android.app.Activity
import android.content.Intent
import android.content.IntentFilter
import android.content.res.ColorStateList
import android.graphics.drawable.GradientDrawable
import android.os.BatteryManager
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.View
import android.widget.Button
import android.widget.ProgressBar
import android.widget.TextView
import com.example.emergencydemo.battery.BatteryHelper
import com.example.emergencydemo.models.Alert
import com.example.emergencydemo.models.AlertStatus
import com.example.emergencydemo.models.DeviceList
import com.example.emergencydemo.models.DeviceRegistration
import com.example.emergencydemo.net.ApiClient
import com.example.emergencydemo.polling.AlertLaunchTracker
import com.example.emergencydemo.polling.PollingPolicy
import com.example.emergencydemo.storage.DevicePrefs
import com.example.emergencydemo.util.BackgroundTask

/**
 * Home screen: a premium, spacious "ready" dashboard for the phone - status
 * card, battery card, and an auto-alert status card - plus both an
 * automatic and a manual way to notice an active alert.
 *
 * AUTO-ALERT POLLING (foreground-only, no background service/WorkManager/
 * AlarmManager/wake locks/FCM):
 * - While this Activity is resumed AND the device is registered AND the
 *   battery is known and above the low-power threshold, it checks
 *   GET /demo/alert every ~2 seconds using a plain Handler + Runnable tied
 *   to the Activity lifecycle.
 * - Polling starts in onResume() and unconditionally stops in onPause() -
 *   there is never more than one pending poll callback (`pollHandler`
 *   only ever holds `pollRunnable`, and every schedule call removes any
 *   previous one first), and a request in flight is tracked with
 *   `requestInFlight` so a slow response can never overlap with the next
 *   tick.
 * - As soon as an active alert is seen for the first time (its id differs
 *   from the last one we auto-launched - see AlertLaunchTracker), polling
 *   stops and EmergencyActivity opens automatically. Returning to this
 *   screen while that same alert is still active will not reopen it.
 * - At <=15% battery, or while the battery reading is not yet known, this
 *   screen does NOT auto-poll; the existing manual
 *   "التحقق من وجود تنبيه" button remains the only way to check.
 */
class HomeActivity : Activity() {

    private lateinit var prefs: DevicePrefs

    private lateinit var headerConnectionDot: View
    private lateinit var headerConnectionText: TextView
    private lateinit var lowPowerBanner: TextView
    private lateinit var batteryText: TextView
    private lateinit var batteryProgress: ProgressBar
    private lateinit var deviceStatusText: TextView
    private lateinit var autoAlertDot: View
    private lateinit var connectionStatusText: TextView
    private lateinit var checkAlertButton: Button
    private lateinit var homeErrorText: TextView

    private val pollHandler = Handler(Looper.getMainLooper())
    private val pollRunnable = Runnable { pollTick() }

    private var activityVisible = false
    private var pollingActive = false
    private var requestInFlight = false
    private var lastBatteryPercent: Int? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_home)

        prefs = DevicePrefs(this)

        headerConnectionDot = findViewById(R.id.headerConnectionDot)
        headerConnectionText = findViewById(R.id.headerConnectionText)
        lowPowerBanner = findViewById(R.id.lowPowerBanner)
        batteryText = findViewById(R.id.batteryText)
        batteryProgress = findViewById(R.id.batteryProgress)
        deviceStatusText = findViewById(R.id.deviceStatusText)
        autoAlertDot = findViewById(R.id.autoAlertDot)
        connectionStatusText = findViewById(R.id.connectionStatusText)
        checkAlertButton = findViewById(R.id.checkAlertButton)
        homeErrorText = findViewById(R.id.homeErrorText)

        // Manual check remains a fully working fallback/debug control - it is
        // no longer the primary way an alert is discovered, but it still
        // works exactly as before, including while auto-polling is disabled.
        checkAlertButton.setOnClickListener { checkForAlertManually() }
    }

    override fun onResume() {
        super.onResume()
        activityVisible = true

        refreshBatteryDisplay()
        ensureDeviceRegistered()
        decideAutoPolling()
    }

    override fun onPause() {
        super.onPause()
        activityVisible = false
        stopPolling()
    }

    // ---- Connection/auto-alert indicator (header dot + status card) -----------

    private fun setConnectionState(colorRes: Int, text: String) {
        val color = getColor(colorRes)
        (headerConnectionDot.background as? GradientDrawable)?.setColor(color)
        (autoAlertDot.background as? GradientDrawable)?.setColor(color)
        headerConnectionText.text = text
        connectionStatusText.text = text
    }

    // ---- Battery -------------------------------------------------------------

    private fun refreshBatteryDisplay() {
        val batteryIntent = registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
        val level = batteryIntent?.getIntExtra(BatteryManager.EXTRA_LEVEL, -1) ?: -1
        val scale = batteryIntent?.getIntExtra(BatteryManager.EXTRA_SCALE, -1) ?: -1
        val pct = BatteryHelper.computePercentage(level, scale)
        lastBatteryPercent = pct

        if (pct == null) {
            batteryText.text = getString(R.string.battery_unknown)
            batteryProgress.progress = 0
            lowPowerBanner.visibility = View.GONE
        } else {
            batteryText.text = getString(R.string.battery_percent_format, pct)
            batteryProgress.progress = pct
            val lowPower = BatteryHelper.isLowPower(pct)
            val barColorRes = if (lowPower) R.color.warningOrange else R.color.statusGreen
            batteryProgress.progressTintList = ColorStateList.valueOf(getColor(barColorRes))
            lowPowerBanner.visibility = if (lowPower) View.VISIBLE else View.GONE
        }
    }

    // ---- Device registration ---------------------------------------------------

    /**
     * If we have no stored device id, register fresh. If we do have one,
     * still verify it against GET /demo/devices - the operator dashboard's
     * "إعادة ضبط الديمو" button wipes all devices server-side, and the phone
     * has no other way to find out its old id is now stale. This keeps
     * re-registration reliable after a reset without ever re-registering
     * (and inflating the device count) when the stored id is still good.
     */
    private fun ensureDeviceRegistered() {
        val storedId = prefs.deviceId
        if (storedId == null) {
            registerNewDevice()
            return
        }
        deviceStatusText.text = getString(R.string.device_registered)
        verifyDeviceStillRegistered(storedId)
    }

    private fun verifyDeviceStillRegistered(storedId: String) {
        BackgroundTask.run(
            work = { ApiClient.listDevices() },
            onResult = { result ->
                val stillKnown = result.fold(
                    onSuccess = { json -> DeviceList.stillContains(json, storedId) },
                    // A network hiccup here should never force a spurious
                    // re-registration - just assume it's still fine.
                    onFailure = { true }
                )
                if (!stillKnown) {
                    registerNewDevice()
                }
            }
        )
    }

    private fun registerNewDevice() {
        deviceStatusText.text = getString(R.string.device_registering)
        BackgroundTask.run(
            work = { ApiClient.registerDevice() },
            onResult = { result ->
                result.onSuccess { json ->
                    try {
                        val reg = DeviceRegistration.fromJson(json)
                        prefs.deviceId = reg.deviceId
                        prefs.token = reg.token
                        deviceStatusText.text = getString(R.string.device_registered)
                    } catch (e: Exception) {
                        deviceStatusText.text = getString(R.string.device_not_registered)
                    }
                }
                result.onFailure {
                    deviceStatusText.text = getString(R.string.device_not_registered)
                }
                // Registration may have just finished after onResume already ran -
                // re-evaluate whether auto-polling can now start.
                if (activityVisible) {
                    decideAutoPolling()
                }
            }
        )
    }

    // ---- Auto-poll lifecycle ----------------------------------------------------

    private fun decideAutoPolling() {
        val batteryOk = PollingPolicy.shouldAutoPoll(lastBatteryPercent)
        if (!batteryOk) {
            stopPolling()
            // Auto-polling is off (low/unknown battery) - still give the user
            // some connection feedback with a single one-off health check.
            refreshConnectionStatusOnce()
            return
        }
        if (prefs.deviceId != null) {
            startPolling()
        } else {
            // Not registered yet; ensureDeviceRegistered()'s callback will call
            // decideAutoPolling() again once registration finishes.
            setConnectionState(R.color.dotPending, getString(R.string.device_registering))
        }
    }

    private fun startPolling() {
        if (pollingActive) return
        pollingActive = true
        setConnectionState(R.color.dotOk, getString(R.string.auto_check_active))
        homeErrorText.visibility = View.GONE
        schedulePollTick(0L)
    }

    private fun stopPolling() {
        pollingActive = false
        requestInFlight = false
        pollHandler.removeCallbacks(pollRunnable)
    }

    private fun schedulePollTick(delayMillis: Long) {
        pollHandler.removeCallbacks(pollRunnable)
        pollHandler.postDelayed(pollRunnable, delayMillis)
    }

    private fun pollTick() {
        if (!pollingActive || requestInFlight) return
        requestInFlight = true
        BackgroundTask.run(
            work = { ApiClient.getActiveAlert() },
            onResult = { result -> handlePollResult(result) }
        )
    }

    private fun handlePollResult(result: Result<String>) {
        requestInFlight = false
        // The Activity may have been paused while this request was in flight;
        // never act on a stale result and never re-schedule from here.
        if (!pollingActive) return

        result.fold(
            onSuccess = { json -> handlePollSuccess(json) },
            onFailure = { handlePollFailure() }
        )
    }

    private fun handlePollSuccess(json: String) {
        try {
            val status = AlertStatus.fromJson(json)
            val alert = status.alert
            if (status.active && alert != null &&
                PollingPolicy.shouldLaunchAlert(alert.id, AlertLaunchTracker.lastOpenedAlertId)
            ) {
                AlertLaunchTracker.lastOpenedAlertId = alert.id
                stopPolling()
                launchEmergency(alert)
                return
            }
            setConnectionState(R.color.dotOk, getString(R.string.auto_check_active))
        } catch (e: Exception) {
            // Malformed poll response - stay quiet and just retry on the next tick.
        }
        if (pollingActive) {
            schedulePollTick(POLL_INTERVAL_MS)
        }
    }

    private fun handlePollFailure() {
        // Never spam a dialog - a subtle status line is enough, and we keep
        // retrying on the normal 2-second cadence.
        setConnectionState(R.color.dotWarn, getString(R.string.retrying_connection))
        if (pollingActive) {
            schedulePollTick(POLL_INTERVAL_MS)
        }
    }

    private fun launchEmergency(alert: Alert) {
        val intent = Intent(this, EmergencyActivity::class.java).apply {
            putExtra(EmergencyActivity.EXTRA_ALERT_TITLE, alert.title)
            putExtra(EmergencyActivity.EXTRA_ALERT_HAZARD, alert.hazardType)
            putExtra(EmergencyActivity.EXTRA_ALERT_SEVERITY, alert.severity)
            putExtra(EmergencyActivity.EXTRA_ALERT_INSTRUCTIONS, alert.instructions)
        }
        startActivity(intent)
    }

    // ---- Manual fallback/debug check --------------------------------------------

    private fun checkForAlertManually() {
        homeErrorText.visibility = View.GONE
        checkAlertButton.isEnabled = false
        BackgroundTask.run(
            work = { ApiClient.getActiveAlert() },
            onResult = { result ->
                checkAlertButton.isEnabled = true
                result.onSuccess { json ->
                    try {
                        val status = AlertStatus.fromJson(json)
                        val alert = status.alert
                        if (status.active && alert != null) {
                            // A manual, explicit tap always opens the alert, even if
                            // auto-poll already opened (and the tracker remembers)
                            // this same alert once before.
                            AlertLaunchTracker.lastOpenedAlertId = alert.id
                            stopPolling()
                            launchEmergency(alert)
                        } else {
                            showHomeError(getString(R.string.no_active_alert))
                        }
                    } catch (e: Exception) {
                        showHomeError(getString(R.string.error_invalid_response))
                    }
                }
                result.onFailure { error ->
                    showHomeError(describeError(error))
                }
            }
        )
    }

    // ---- One-off connection check (used only when auto-poll is not running) ----

    private fun refreshConnectionStatusOnce() {
        setConnectionState(R.color.dotPending, getString(R.string.connection_checking))
        BackgroundTask.run(
            work = { ApiClient.health() },
            onResult = { result ->
                val reachable = result.getOrDefault(false)
                if (reachable) {
                    setConnectionState(R.color.dotOk, getString(R.string.connection_ok))
                } else {
                    setConnectionState(R.color.dotBad, getString(R.string.connection_failed))
                }
            }
        )
    }

    // ---- Shared error display ----------------------------------------------------

    private fun showHomeError(message: String) {
        homeErrorText.text = message
        homeErrorText.visibility = View.VISIBLE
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
        private const val POLL_INTERVAL_MS = 2000L
    }
}
