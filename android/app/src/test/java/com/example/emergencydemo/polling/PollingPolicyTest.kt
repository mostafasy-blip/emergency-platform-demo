package com.example.emergencydemo.polling

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class PollingPolicyTest {

    @Test
    fun `auto-polls above the low power threshold`() {
        assertTrue(PollingPolicy.shouldAutoPoll(16))
        assertTrue(PollingPolicy.shouldAutoPoll(100))
    }

    @Test
    fun `never auto-polls at or below 15 percent`() {
        assertFalse(PollingPolicy.shouldAutoPoll(15))
        assertFalse(PollingPolicy.shouldAutoPoll(0))
    }

    @Test
    fun `never auto-polls on an unknown battery reading`() {
        assertFalse(PollingPolicy.shouldAutoPoll(null))
    }

    @Test
    fun `launches an alert never seen before`() {
        assertTrue(PollingPolicy.shouldLaunchAlert("alert-1", null))
        assertTrue(PollingPolicy.shouldLaunchAlert("alert-1", "alert-0"))
    }

    @Test
    fun `does not relaunch the same alert id already opened`() {
        assertFalse(PollingPolicy.shouldLaunchAlert("alert-1", "alert-1"))
    }
}
