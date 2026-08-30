package com.example.emergencydemo.polling

import com.example.emergencydemo.battery.BatteryHelper

/**
 * Pure decision logic for the home-screen auto-poll feature, kept free of
 * any Android framework class (Handler/Activity/etc.) so it is directly
 * unit-testable on a plain JVM. HomeActivity owns the actual Handler-based
 * poll loop and lifecycle wiring; this object only answers two yes/no
 * questions for it.
 */
object PollingPolicy {

    /**
     * Auto-polling only runs when we have a real battery reading AND it's
     * above the low-power threshold. An unknown reading is treated the same
     * as low battery here: never guess, just fall back to manual checks.
     */
    fun shouldAutoPoll(batteryPercent: Int?): Boolean {
        return batteryPercent != null && !BatteryHelper.isLowPower(batteryPercent)
    }

    /**
     * An active alert should only be auto-launched if it's not the same
     * alert we already opened (by id). This is what stops the home screen
     * from re-opening EmergencyActivity on every 2-second tick for the same
     * still-active alert, e.g. right after the user backs out of it.
     */
    fun shouldLaunchAlert(candidateAlertId: String, lastOpenedAlertId: String?): Boolean {
        return candidateAlertId != lastOpenedAlertId
    }
}
