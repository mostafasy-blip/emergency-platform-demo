package com.example.emergencydemo.battery

import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.BatteryManager

/**
 * Shared battery-percentage read (a sticky-broadcast query, not a registered listener), used by
 * both HomeActivity (for its own display) and AlertPollingService (for background reporting
 * while the app is not on screen) - kept in one place alongside BatteryHelper.computePercentage()
 * so both call sites always agree on what "the current battery percentage" means.
 */
object BatteryReader {
    fun readPercent(context: Context): Int? {
        val batteryIntent = context.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
        val level = batteryIntent?.getIntExtra(BatteryManager.EXTRA_LEVEL, -1) ?: -1
        val scale = batteryIntent?.getIntExtra(BatteryManager.EXTRA_SCALE, -1) ?: -1
        return BatteryHelper.computePercentage(level, scale)
    }
}
