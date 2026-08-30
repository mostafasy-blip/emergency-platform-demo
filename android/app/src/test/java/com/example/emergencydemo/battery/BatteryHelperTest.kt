package com.example.emergencydemo.battery

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class BatteryHelperTest {

    @Test
    fun `computes a normal percentage`() {
        assertEquals(50, BatteryHelper.computePercentage(level = 50, scale = 100))
        assertEquals(100, BatteryHelper.computePercentage(level = 100, scale = 100))
        assertEquals(0, BatteryHelper.computePercentage(level = 0, scale = 100))
    }

    @Test
    fun `rounds down fractional percentages`() {
        // 33/50 = 66% - not a suspiciously round "fake" number.
        assertEquals(66, BatteryHelper.computePercentage(level = 33, scale = 50))
    }

    @Test
    fun `returns null for unusable readings instead of guessing`() {
        assertNull(BatteryHelper.computePercentage(level = -1, scale = 100))
        assertNull(BatteryHelper.computePercentage(level = 50, scale = 0))
        assertNull(BatteryHelper.computePercentage(level = 50, scale = -1))
    }

    @Test
    fun `low power threshold is inclusive at 15 percent`() {
        assertTrue(BatteryHelper.isLowPower(15))
        assertTrue(BatteryHelper.isLowPower(0))
        assertFalse(BatteryHelper.isLowPower(16))
        assertFalse(BatteryHelper.isLowPower(100))
    }

    @Test
    fun `unknown battery is never treated as low power`() {
        assertFalse(BatteryHelper.isLowPower(null))
    }
}
