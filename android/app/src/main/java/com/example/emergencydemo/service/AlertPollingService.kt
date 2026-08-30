package com.example.emergencydemo.service

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Intent
import android.media.AudioAttributes
import android.media.RingtoneManager
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import com.example.emergencydemo.EmergencyActivity
import com.example.emergencydemo.HomeActivity
import com.example.emergencydemo.R
import com.example.emergencydemo.battery.BatteryReader
import com.example.emergencydemo.models.Alert
import com.example.emergencydemo.models.AlertStatus
import com.example.emergencydemo.net.ApiClient
import com.example.emergencydemo.polling.AlertLaunchTracker
import com.example.emergencydemo.polling.PollingPolicy
import com.example.emergencydemo.storage.DevicePrefs
import com.example.emergencydemo.util.BackgroundTask
import com.example.emergencydemo.util.LocationReader

/**
 * Keeps checking for an active alert - and keeps reporting battery/location - while
 * HomeActivity is NOT on screen, so a real alert reaches the phone WITHOUT the user having the
 * app open: locked screen, another app in front, phone in a pocket. This is the one deliberate
 * exception to this project's original "foreground-only, no background service" rule - added on
 * explicit request, because an emergency alert that only ever arrives while someone happens to
 * have the app open on screen defeats the point of an emergency alert. See README "Sudden,
 * always-on alert delivery" for the full picture.
 *
 * HANDOFF WITH HomeActivity (never both polling at once, never a duplicate/overlapping
 * network request for the same device):
 * - HomeActivity.onPause() starts this service.
 * - HomeActivity.onResume() stops it again, and its own foreground poll loop takes back over.
 * This service has no idea HomeActivity exists beyond that - it just polls independently on the
 * same ~2 second cadence for as long as it is told to run.
 *
 * REQUIRED "IS RUNNING" NOTIFICATION: Android requires a persistent, visible notification for
 * any foreground service. It is LOW importance (silent, no heads-up), says nothing sensitive -
 * only that background monitoring is active - and tapping it reopens the app.
 *
 * WHEN AN ALERT IS FOUND: a HIGH-importance notification is posted with a full-screen intent
 * (Notification.CATEGORY_ALARM, the same mechanism an incoming call or alarm clock uses) so
 * Android itself wakes the screen and shows EmergencyActivity directly, even over a locked
 * screen - the "arrives suddenly, without touching the phone" behavior this exists for. If the
 * screen already happens to be on and unlocked, the very same notification instead appears as a
 * heads-up banner (Android only forces the full-screen takeover when it judges the phone is not
 * already in active use) with its own tap target. Either way, PollingPolicy/AlertLaunchTracker -
 * the same pure, unit-tested decision used by HomeActivity - decide whether a given alert id has
 * already been surfaced, so returning to a screen where the alert was already shown never
 * re-fires the notification for the same alert.
 *
 * This never starts a location-updates subscription, never polls faster than the existing
 * foreground cadence, and stops itself (stopSelf()) the moment there is no logged-in account to
 * poll for (e.g. after a dashboard reset clears this device's account) rather than looping
 * forever with nothing useful to do.
 */
class AlertPollingService : Service() {

    private lateinit var prefs: DevicePrefs
    private val pollHandler = Handler(Looper.getMainLooper())
    private val pollRunnable = Runnable { pollTick() }

    private var requestInFlight = false
    private var lastReportedBatteryPercent: Int? = null
    private var batteryReportInFlight = false
    private var lastReportedLatitude: Double? = null
    private var lastReportedLongitude: Double? = null
    private var locationReportInFlight = false

    override fun onCreate() {
        super.onCreate()
        prefs = DevicePrefs(this)
        createNotificationChannels()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (prefs.deviceId == null || prefs.token == null) {
            stopSelf()
            return START_NOT_STICKY
        }
        startForeground(NOTIFICATION_ID_MONITORING, buildMonitoringNotification())
        schedulePollTick(0L)
        // START_STICKY: if the system kills this process under memory pressure, Android
        // recreates it and calls onStartCommand() again - the right default for a life-safety
        // feature, where "silently stop watching" is a worse failure mode than a brief restart.
        return START_STICKY
    }

    override fun onDestroy() {
        super.onDestroy()
        pollHandler.removeCallbacks(pollRunnable)
    }

    override fun onBind(intent: Intent?): IBinder? = null

    // ---- Poll loop (mirrors HomeActivity.pollTick(), reports via notification, not a UI dot) --

    private fun schedulePollTick(delayMillis: Long) {
        pollHandler.removeCallbacks(pollRunnable)
        pollHandler.postDelayed(pollRunnable, delayMillis)
    }

    private fun pollTick() {
        val deviceId = prefs.deviceId
        val token = prefs.token
        if (deviceId == null || token == null) {
            stopSelf()
            return
        }
        if (requestInFlight) return

        reportBatteryIfChanged(deviceId, token)
        reportLocationIfChanged(deviceId, token)

        requestInFlight = true
        BackgroundTask.run(
            work = { ApiClient.getActiveAlert(deviceId) },
            onResult = { result -> handlePollResult(result) }
        )
    }

    private fun handlePollResult(result: Result<String>) {
        requestInFlight = false
        result.onSuccess { json -> handlePollSuccess(json) }
        // A network hiccup while backgrounded just retries on the next tick, exactly like the
        // foreground loop - no notification is shown for a transient connection problem.
        schedulePollTick(POLL_INTERVAL_MS)
    }

    private fun handlePollSuccess(json: String) {
        try {
            val status = AlertStatus.fromJson(json)
            val alert = status.alert
            if (status.active && alert != null &&
                PollingPolicy.shouldLaunchAlert(alert.id, AlertLaunchTracker.lastOpenedAlertId)
            ) {
                AlertLaunchTracker.lastOpenedAlertId = alert.id
                showAlertNotification(alert)
            }
        } catch (e: Exception) {
            // Malformed response - stay quiet, retry on the next tick (same as HomeActivity).
        }
    }

    // ---- Battery / location reporting (same guarded, only-on-change pattern as HomeActivity) --

    private fun reportBatteryIfChanged(deviceId: String, token: String) {
        val pct = BatteryReader.readPercent(this) ?: return
        if (batteryReportInFlight || lastReportedBatteryPercent == pct) return
        batteryReportInFlight = true
        BackgroundTask.run(
            work = { ApiClient.postBattery(deviceId, token, pct) },
            onResult = { result ->
                batteryReportInFlight = false
                result.onSuccess { lastReportedBatteryPercent = pct }
            }
        )
    }

    private fun reportLocationIfChanged(deviceId: String, token: String) {
        val loc = LocationReader.readLastKnown(this) ?: return
        if (locationReportInFlight) return
        if (lastReportedLatitude == loc.latitude && lastReportedLongitude == loc.longitude) return
        locationReportInFlight = true
        BackgroundTask.run(
            work = { ApiClient.postLocation(deviceId, token, loc.latitude, loc.longitude) },
            onResult = { result ->
                locationReportInFlight = false
                result.onSuccess {
                    lastReportedLatitude = loc.latitude
                    lastReportedLongitude = loc.longitude
                }
            }
        )
    }

    // ---- Notifications ------------------------------------------------------------------------

    private fun createNotificationChannels() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val manager = getSystemService(NotificationManager::class.java) ?: return

        val monitoring = NotificationChannel(
            CHANNEL_MONITORING,
            getString(R.string.notif_channel_monitoring_name),
            NotificationManager.IMPORTANCE_LOW
        ).apply {
            description = getString(R.string.notif_channel_monitoring_desc)
            setShowBadge(false)
        }
        val alert = NotificationChannel(
            CHANNEL_ALERT,
            getString(R.string.notif_channel_alert_name),
            NotificationManager.IMPORTANCE_HIGH
        ).apply {
            description = getString(R.string.notif_channel_alert_desc)
            // Plays on the ALARM stream with the device's actual alarm sound - not the default
            // notification chime every other app (WhatsApp included) shares. This is the same
            // STREAM_ALARM idea EmergencyActivity's own ToneGenerator already uses, applied here
            // too so this specific notification is unmistakably "alarm", not "message": it is
            // audible over a low ringer/notification volume, and alarms are exempt from Do Not
            // Disturb filtering by the OS itself on stock Android - no extra permission needed.
            val alarmAttributes = AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_ALARM)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build()
            val alarmSound = RingtoneManager.getActualDefaultRingtoneUri(this@AlertPollingService, RingtoneManager.TYPE_ALARM)
                ?: RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM)
            setSound(alarmSound, alarmAttributes)
            enableVibration(true)
            vibrationPattern = longArrayOf(0, 500, 200, 500, 200, 500, 400)
            lockscreenVisibility = Notification.VISIBILITY_PUBLIC
        }
        manager.createNotificationChannel(monitoring)
        manager.createNotificationChannel(alert)
    }

    /** Notification.Builder(context, channelId) needs API 26+; minSdk here is 24. */
    private fun notificationBuilder(channelId: String): Notification.Builder {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            Notification.Builder(this, channelId)
        } else {
            @Suppress("DEPRECATION")
            Notification.Builder(this)
        }
    }

    private fun buildMonitoringNotification(): Notification {
        val openAppIntent = PendingIntent.getActivity(
            this,
            0,
            Intent(this, HomeActivity::class.java),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        return notificationBuilder(CHANNEL_MONITORING)
            .setContentTitle(getString(R.string.notif_monitoring_title))
            .setContentText(getString(R.string.notif_monitoring_text))
            .setSmallIcon(android.R.drawable.ic_dialog_alert)
            .setOngoing(true)
            .setContentIntent(openAppIntent)
            .build()
    }

    private fun showAlertNotification(alert: Alert) {
        val fullScreenIntent = Intent(this, EmergencyActivity::class.java).apply {
            putExtra(EmergencyActivity.EXTRA_ALERT_TITLE, alert.title)
            putExtra(EmergencyActivity.EXTRA_ALERT_HAZARD, alert.hazardType)
            putExtra(EmergencyActivity.EXTRA_ALERT_SEVERITY, alert.severity)
            putExtra(EmergencyActivity.EXTRA_ALERT_INSTRUCTIONS, alert.instructions)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
        }
        val fullScreenPendingIntent = PendingIntent.getActivity(
            this,
            1,
            fullScreenIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val notification = notificationBuilder(CHANNEL_ALERT)
            .setContentTitle(alert.title)
            .setContentText(alert.instructions)
            .setSmallIcon(android.R.drawable.ic_dialog_alert)
            .setCategory(Notification.CATEGORY_ALARM)
            .setPriority(Notification.PRIORITY_MAX)
            .setFullScreenIntent(fullScreenPendingIntent, true)
            .setContentIntent(fullScreenPendingIntent)
            .setAutoCancel(true)
            .build()

        (getSystemService(NotificationManager::class.java))?.notify(NOTIFICATION_ID_ALERT, notification)
    }

    companion object {
        private const val POLL_INTERVAL_MS = 2000L
        // NOTE ON CHANNEL IDS: Android locks a channel's sound/vibration/importance the first
        // time it is created on a device - re-declaring the same channel id with different
        // settings later is silently ignored, by design, so a user's own customization is never
        // overridden by an app update. That means changing a channel's settings in code (like the
        // alert-sound fix below) requires bumping its id string, not just editing this file - an
        // already-installed test build keeps the old channel with the old settings until then.
        private const val CHANNEL_MONITORING = "alert_monitoring_v2"
        private const val CHANNEL_ALERT = "alert_triggered_v2"
        private const val NOTIFICATION_ID_MONITORING = 5001
        private const val NOTIFICATION_ID_ALERT = 5002
    }
}
