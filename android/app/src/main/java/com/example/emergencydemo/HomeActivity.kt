package com.example.emergencydemo

import android.Manifest
import android.app.Activity
import android.app.NotificationManager
import android.content.Intent
import android.content.pm.PackageManager
import android.content.res.ColorStateList
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.view.LayoutInflater
import android.view.View
import android.view.animation.AnimationUtils
import android.widget.Button
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.TextView
import com.example.emergencydemo.battery.BatteryHelper
import com.example.emergencydemo.battery.BatteryReader
import com.example.emergencydemo.models.Alert
import com.example.emergencydemo.models.AlertStatus
import com.example.emergencydemo.models.DeviceList
import com.example.emergencydemo.models.MyAccount
import com.example.emergencydemo.net.ApiClient
import com.example.emergencydemo.polling.AlertLaunchTracker
import com.example.emergencydemo.polling.PollingPolicy
import com.example.emergencydemo.service.AlertPollingService
import com.example.emergencydemo.storage.DevicePrefs
import com.example.emergencydemo.util.BackgroundTask
import com.example.emergencydemo.util.LocationReader

/**
 * Home screen: a premium, spacious "ready" dashboard for the phone - status
 * card, battery card, and an auto-alert status card - plus both an
 * automatic and a manual way to notice an active alert.
 *
 * AUTO-ALERT POLLING WHILE THIS SCREEN IS OPEN:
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
 *
 * AUTO-ALERT DELIVERY WHILE THIS SCREEN IS **NOT** OPEN (see
 * AlertPollingService): a real emergency alert must reach the phone whether
 * or not someone happens to have the app open at that moment, so this screen
 * hands off polling to a foreground Service the instant it is no longer
 * visible, and takes it back the instant it becomes visible again -
 * `onPause()` calls `startMonitoringService()`, `onResume()` calls
 * `stopMonitoringService()`. Exactly one of the two poll loops is ever
 * running for a logged-in device; they never overlap. See
 * AlertPollingService's own doc comment for how it detects an alert and
 * wakes the phone suddenly, even over a locked screen.
 *
 * ACCOUNTS (see AccountActivity): this screen requires a real logged-in
 * account (a name the user chose, real hashed password, checked server
 * side) - there is no more anonymous device registration. If there is no
 * stored account, or the operator dashboard's "إعادة ضبط الديمو" wiped this
 * account server-side, this screen hands off to AccountActivity instead of
 * silently recreating an account (we no longer hold a plaintext password to
 * do that safely, and shouldn't).
 *
 * BATTERY REPORTING: every time this screen (re)reads the phone's real
 * battery level - on each onResume and on every poll tick while auto-poll
 * is active - it reports a CHANGED percentage to POST /demo/battery so the
 * operator dashboard shows a durable, current reading. This is a plain,
 * best-effort fire-and-forget call; it never blocks the UI and a failure
 * just means the next changed reading will be retried.
 *
 * "معلوماتي" (MY INFO) CARD: fetches the account's own full profile via
 * POST /demo/account/me (see fetchMyInfoIfNeeded()) at most once per account
 * per process, and shows it collapsed by default - only fields that
 * actually have a value are rendered, and the whole card stays hidden if
 * none do. This is deliberately separate from the operator dashboard's view:
 * the phone shows its own owner the REAL national id, not a masked one.
 *
 * POLISH: the logout control is a real bordered pill button (not a bare
 * text link), every tappable control has ripple/press feedback via
 * android:foreground, and the screen's content fades/rises in once on
 * first load (see R.anim.fade_slide_in) - none of this changes behavior.
 *
 * LOCATION REPORTING (for region-targeted alerts - see backend geo.js /
 * store.js isAlertRelevantToDevice): on each onResume, and again on every
 * poll tick alongside the battery re-read, this screen asks the plain
 * android.location.LocationManager (no Play Services/FusedLocationProvider,
 * same dependency-light approach as everything else here) for the last-known
 * fix and reports a CHANGED one to POST /demo/location. Permission is
 * requested once via the standard runtime prompt; if denied, this device
 * simply never reports a location and will not receive a region-targeted
 * alert (an operator can still reach it with an all-devices alert) - that is
 * the explicit, safer-default behavior chosen for this feature, not a bug.
 * GET /demo/alert is now called WITH this device's id so the backend can
 * apply that same region filtering to what this phone sees as "active".
 */
class HomeActivity : Activity() {

    private lateinit var prefs: DevicePrefs

    private lateinit var homeContent: View
    private lateinit var headerConnectionDot: View
    private lateinit var headerConnectionText: TextView
    private lateinit var logoutButton: TextView
    private lateinit var lowPowerBanner: TextView
    private lateinit var batteryText: TextView
    private lateinit var batteryProgress: ProgressBar
    private lateinit var deviceStatusText: TextView
    private lateinit var autoAlertDot: View
    private lateinit var connectionStatusText: TextView
    private lateinit var checkAlertButton: Button
    private lateinit var homeErrorText: TextView
    private lateinit var myInfoCard: View
    private lateinit var myInfoToggleRow: View
    private lateinit var myInfoToggleText: TextView
    private lateinit var myInfoContent: LinearLayout

    private val pollHandler = Handler(Looper.getMainLooper())
    private val pollRunnable = Runnable { pollTick() }

    private var activityVisible = false
    private var pollingActive = false
    private var requestInFlight = false
    private var lastBatteryPercent: Int? = null
    private var lastReportedBatteryPercent: Int? = null
    private var batteryReportInFlight = false
    private var myInfoExpanded = false
    private var myInfoFetchedForDeviceId: String? = null

    private var lastReportedLatitude: Double? = null
    private var lastReportedLongitude: Double? = null
    private var locationReportInFlight = false
    private var fullScreenIntentPromptShown = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_home)

        prefs = DevicePrefs(this)

        homeContent = findViewById(R.id.homeContent)
        headerConnectionDot = findViewById(R.id.headerConnectionDot)
        headerConnectionText = findViewById(R.id.headerConnectionText)
        logoutButton = findViewById(R.id.logoutButton)
        lowPowerBanner = findViewById(R.id.lowPowerBanner)
        batteryText = findViewById(R.id.batteryText)
        batteryProgress = findViewById(R.id.batteryProgress)
        deviceStatusText = findViewById(R.id.deviceStatusText)
        autoAlertDot = findViewById(R.id.autoAlertDot)
        connectionStatusText = findViewById(R.id.connectionStatusText)
        checkAlertButton = findViewById(R.id.checkAlertButton)
        homeErrorText = findViewById(R.id.homeErrorText)
        myInfoCard = findViewById(R.id.myInfoCard)
        myInfoToggleRow = findViewById(R.id.myInfoToggleRow)
        myInfoToggleText = findViewById(R.id.myInfoToggleText)
        myInfoContent = findViewById(R.id.myInfoContent)

        // Manual check remains a fully working fallback/debug control - it is
        // no longer the primary way an alert is discovered, but it still
        // works exactly as before, including while auto-polling is disabled.
        checkAlertButton.setOnClickListener { checkForAlertManually() }
        logoutButton.setOnClickListener { logout() }
        myInfoToggleRow.setOnClickListener { toggleMyInfo() }

        // A gentle one-time fade/rise for the whole screen on first load -
        // subtle, not replayed on every onResume (e.g. returning from the
        // emergency screen), so it reads as a polish touch, not a distraction.
        homeContent.startAnimation(AnimationUtils.loadAnimation(this, R.anim.fade_slide_in))
    }

    override fun onResume() {
        super.onResume()
        activityVisible = true
        // Take polling back from the background service the instant this screen is visible
        // again - see the class doc comment ("AUTO-ALERT DELIVERY WHILE THIS SCREEN IS NOT
        // OPEN"). Harmless/no-op if the service was not running.
        stopMonitoringService()

        if (prefs.deviceId == null || prefs.token == null) {
            goToAccountScreen()
            return
        }

        refreshBatteryDisplay()
        ensureDeviceRegistered()
        decideAutoPolling()
        fetchMyInfoIfNeeded()
        ensureRuntimePermissions()
        ensureFullScreenIntentPermission()
    }

    override fun onPause() {
        super.onPause()
        activityVisible = false
        stopPolling()
        // Hand polling off to the background service the instant this screen is no longer
        // visible, so a real alert still reaches this device - see the class doc comment.
        if (prefs.deviceId != null && prefs.token != null) {
            startMonitoringService()
        }
    }

    override fun onRequestPermissionsResult(
        requestCode: Int,
        permissions: Array<out String>,
        grantResults: IntArray
    ) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode == RUNTIME_PERMISSION_REQUEST_CODE && hasLocationPermission()) {
            refreshLocation()
        }
        // Denied (location and/or notifications): this device simply never reports a
        // location, and/or the background alert/monitoring notifications may not be visible -
        // see the class doc comment above. No error is shown; nothing else changes, and the
        // app keeps working normally either way.
    }

    // ---- Background alert-monitoring service handoff ----------------------------

    private fun startMonitoringService() {
        val intent = Intent(this, AlertPollingService::class.java)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            startForegroundService(intent)
        } else {
            startService(intent)
        }
    }

    private fun stopMonitoringService() {
        stopService(Intent(this, AlertPollingService::class.java))
    }

    /**
     * Android 14+ only shows a notification's full-screen intent (the thing that makes an
     * alert wake the phone and appear over a locked screen "suddenly" - see AlertPollingService)
     * to apps the user has explicitly allowed in system settings. This opens that settings
     * screen once per process if it is not already allowed, so it can be granted ahead of a
     * demo rather than discovered missing when an alert fails to wake the phone. Never crashes
     * if the OEM/version does not support this settings screen, and never repeats once shown.
     */
    private fun ensureFullScreenIntentPermission() {
        if (fullScreenIntentPromptShown) return
        if (Build.VERSION.SDK_INT < 34) return
        val manager = getSystemService(NotificationManager::class.java) ?: return
        if (manager.canUseFullScreenIntent()) return
        fullScreenIntentPromptShown = true
        try {
            startActivity(
                Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT).apply {
                    data = Uri.parse("package:$packageName")
                }
            )
        } catch (e: Exception) {
            // Some OEMs/versions may not expose this settings screen - never crash for it;
            // the alert notification still shows as a heads-up banner either way.
        }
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
        val pct = BatteryReader.readPercent(this)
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
            maybeReportBattery(pct)
        }
    }

    /**
     * Persists the battery percentage server-side (see backend db.js) so it
     * survives a backend restart and shows up on the operator dashboard.
     * Only fires when the percentage actually changed since the last
     * successful report, and never more than one request at a time - this
     * screen re-reads the battery on every poll tick, so without that guard
     * it would otherwise hit the network every ~2 seconds for no reason.
     */
    private fun maybeReportBattery(pct: Int) {
        val deviceId = prefs.deviceId
        val token = prefs.token
        if (deviceId == null || token == null) return
        if (batteryReportInFlight || lastReportedBatteryPercent == pct) return

        batteryReportInFlight = true
        BackgroundTask.run(
            work = { ApiClient.postBattery(deviceId, token, pct) },
            onResult = { result ->
                batteryReportInFlight = false
                result.onSuccess { lastReportedBatteryPercent = pct }
                // On failure, leave lastReportedBatteryPercent as-is so the
                // next tick with a changed (or even the same) reading retries.
            }
        )
    }

    // ---- Location (for region-targeted alerts) ---------------------------------

    private fun hasLocationPermission(): Boolean = LocationReader.hasPermission(this)

    /**
     * Requests every runtime permission this screen still needs in one prompt: location (for
     * region-targeted alerts) and, on Android 13+, POST_NOTIFICATIONS (required for the
     * background service's monitoring/alert notifications - see AlertPollingService - to be
     * visible at all). Either can be denied independently without breaking the rest of the app;
     * see the class doc comment and onRequestPermissionsResult().
     */
    private fun ensureRuntimePermissions() {
        val needed = mutableListOf<String>()
        if (!hasLocationPermission()) {
            needed.add(Manifest.permission.ACCESS_FINE_LOCATION)
            needed.add(Manifest.permission.ACCESS_COARSE_LOCATION)
        }
        if (Build.VERSION.SDK_INT >= 33 &&
            checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) {
            needed.add(Manifest.permission.POST_NOTIFICATIONS)
        }
        if (needed.isEmpty()) {
            refreshLocation()
            return
        }
        requestPermissions(needed.toTypedArray(), RUNTIME_PERMISSION_REQUEST_CODE)
    }

    /**
     * Reads the phone's last-known location (via the shared LocationReader - plain
     * LocationManager, no Play Services/FusedLocationProvider). Silently does nothing without
     * permission, without location services enabled, or without any last-known fix on either
     * provider - never blocks, never shows an error. Called on every onResume and again on
     * every poll tick (like refreshBatteryDisplay) so a changed position is reported promptly
     * while the app is open.
     */
    private fun refreshLocation() {
        LocationReader.readLastKnown(this)?.let { maybeReportLocation(it.latitude, it.longitude) }
    }

    /**
     * Persists this account's last-known location server-side (see backend
     * db.js / POST /demo/location) so the operator dashboard can target
     * region-based alerts at it. Same guarded, best-effort, at-most-one-in-
     * flight, only-report-on-change pattern as maybeReportBattery().
     */
    private fun maybeReportLocation(latitude: Double, longitude: Double) {
        val deviceId = prefs.deviceId
        val token = prefs.token
        if (deviceId == null || token == null) return
        if (locationReportInFlight) return
        if (lastReportedLatitude == latitude && lastReportedLongitude == longitude) return

        locationReportInFlight = true
        BackgroundTask.run(
            work = { ApiClient.postLocation(deviceId, token, latitude, longitude) },
            onResult = { result ->
                locationReportInFlight = false
                result.onSuccess {
                    lastReportedLatitude = latitude
                    lastReportedLongitude = longitude
                }
                // On failure, leave the last-reported values as-is so the
                // next tick retries, exactly like maybeReportBattery().
            }
        )
    }

    // ---- Account / device verification -----------------------------------------

    /**
     * The account is guaranteed to exist locally by the time this is called
     * (onResume() already redirected to AccountActivity otherwise). This
     * only verifies it is still known to the backend - the operator
     * dashboard's "إعادة ضبط الديمو" button wipes all accounts server-side,
     * and the phone has no other way to find out its old id is now stale.
     */
    private fun ensureDeviceRegistered() {
        deviceStatusText.text = accountStatusLabel()
        val storedId = prefs.deviceId ?: return
        verifyDeviceStillRegistered(storedId)
    }

    private fun accountStatusLabel(): String {
        val name = prefs.name
        return if (name != null) getString(R.string.device_registered_as, name) else getString(R.string.device_registered)
    }

    private fun verifyDeviceStillRegistered(storedId: String) {
        BackgroundTask.run(
            work = { ApiClient.listDevices() },
            onResult = { result ->
                val stillKnown = result.fold(
                    onSuccess = { json -> DeviceList.stillContains(json, storedId) },
                    // A network hiccup here should never force a spurious
                    // logout - just assume it's still fine.
                    onFailure = { true }
                )
                if (!stillKnown) {
                    // Wiped server-side. We no longer hold a plaintext
                    // password to safely recreate this account, so clear
                    // local state and require the user to log in/register
                    // again - never silently auto-recreate it.
                    prefs.clear()
                    stopMonitoringService()
                    if (activityVisible) {
                        goToAccountScreen()
                    }
                }
            }
        )
    }

    private fun logout() {
        stopPolling()
        stopMonitoringService()
        prefs.clear()
        goToAccountScreen()
    }

    private fun goToAccountScreen() {
        stopPolling()
        startActivity(Intent(this, AccountActivity::class.java))
        finish()
    }

    // ---- "معلوماتي" (my info) card ------------------------------------------
    //
    // Shows the logged-in account's own medical/personal info neatly on the
    // home screen, collapsed by default. Fetched at most once per account
    // per process (myInfoFetchedForDeviceId) - not on every onResume/poll
    // tick - since this data essentially never changes during a session.

    private fun fetchMyInfoIfNeeded() {
        val deviceId = prefs.deviceId
        val token = prefs.token
        if (deviceId == null || token == null || deviceId == myInfoFetchedForDeviceId) return

        BackgroundTask.run(
            work = { ApiClient.getMyAccount(deviceId, token) },
            onResult = { result ->
                result.onSuccess { json ->
                    try {
                        myInfoFetchedForDeviceId = deviceId
                        populateMyInfo(MyAccount.fromJson(json))
                    } catch (e: Exception) {
                        // Malformed response - just keep the card hidden.
                    }
                }
                // A network hiccup here is never surfaced as an error - the
                // card simply stays hidden and the next onResume retries
                // (myInfoFetchedForDeviceId is only set on success).
            }
        )
    }

    private fun populateMyInfo(account: MyAccount) {
        if (!account.hasAnyDetails()) {
            myInfoCard.visibility = View.GONE
            return
        }
        myInfoContent.removeAllViews()
        addInfoRow(getString(R.string.my_info_blood_type), account.bloodType)
        addInfoRow(getString(R.string.my_info_chronic), account.chronicConditions)
        addInfoRow(getString(R.string.my_info_allergies), account.allergies)
        addInfoRow(getString(R.string.my_info_emergency_contact), account.emergencyContact)
        addInfoRow(getString(R.string.my_info_medical_notes), account.medicalNotes)
        addInfoRow(getString(R.string.my_info_national_id), account.nationalId)
        addInfoRow(getString(R.string.my_info_date_of_birth), account.dateOfBirth)
        addInfoRow(getString(R.string.my_info_gender), account.gender)
        addInfoRow(getString(R.string.my_info_personal_phone), account.personalPhone)
        addInfoRow(getString(R.string.my_info_address), account.address)
        myInfoCard.visibility = View.VISIBLE
    }

    /** Skips the row entirely when there is nothing to show for it. */
    private fun addInfoRow(label: String, value: String?) {
        if (value.isNullOrBlank()) return
        val row = LayoutInflater.from(this).inflate(R.layout.row_info_field, myInfoContent, false)
        row.findViewById<TextView>(R.id.infoFieldLabel).text = label
        row.findViewById<TextView>(R.id.infoFieldValue).text = value
        myInfoContent.addView(row)
    }

    private fun toggleMyInfo() {
        myInfoExpanded = !myInfoExpanded
        myInfoContent.visibility = if (myInfoExpanded) View.VISIBLE else View.GONE
        myInfoToggleText.text = getString(if (myInfoExpanded) R.string.my_info_hide else R.string.my_info_show)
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
        val deviceId = prefs.deviceId ?: return
        // Cheap local re-read on every tick, purely so a battery/location
        // change is reported to the backend promptly while the app is open -
        // never a network call by itself unless the value actually changed
        // and none is already in flight (see maybeReportBattery/maybeReportLocation).
        refreshBatteryDisplay()
        refreshLocation()
        requestInFlight = true
        BackgroundTask.run(
            work = { ApiClient.getActiveAlert(deviceId) },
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
        val deviceId = prefs.deviceId ?: return
        homeErrorText.visibility = View.GONE
        checkAlertButton.isEnabled = false
        BackgroundTask.run(
            work = { ApiClient.getActiveAlert(deviceId) },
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
        private const val RUNTIME_PERMISSION_REQUEST_CODE = 1001
    }
}
