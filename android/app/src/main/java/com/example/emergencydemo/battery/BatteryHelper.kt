package com.example.emergencydemo.battery

/**
 * Pure battery-percentage math, kept free of any Android framework class so
 * it is directly testable on the plain JVM. The Activity is responsible for
 * reading the raw level/scale from the ACTION_BATTERY_CHANGED sticky
 * broadcast and handing them here.
 */
object BatteryHelper {

    const val LOW_POWER_THRESHOLD_PERCENT = 15

    /**
     * Computes a 0-100 battery percentage from the raw level/scale the
     * platform reports. Returns null when the platform hasn't reported a
     * usable reading yet - this is never papered over with a fake number.
     */
    fun computePercentage(level: Int, scale: Int): Int? {
        if (level < 0 || scale <= 0) return null
        val pct = (level * 100.0 / scale).toInt()
        return pct.coerceIn(0, 100)
    }

    /** True only when we have a real reading at or below the low-power threshold. */
    fun isLowPower(percentage: Int?): Boolean {
        return percentage != null && percentage <= LOW_POWER_THRESHOLD_PERCENT
    }
}
