package com.example.emergencydemo.models

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ModelsTest {

    // ---- Alert / AlertStatus parsing (matches GET /demo/alert) ----------------

    @Test
    fun `parses an active alert response`() {
        val json = """
            {"active":true,"alert":{
                "id":"a1","title":"إنذار حريق","hazardType":"fire",
                "severity":"high","instructions":"غادر المبنى","createdAt":"2026-01-01T00:00:00.000Z"
            }}
        """.trimIndent()

        val status = AlertStatus.fromJson(json)
        assertTrue(status.active)
        assertEquals("إنذار حريق", status.alert?.title)
        assertEquals("fire", status.alert?.hazardType)
        assertEquals("high", status.alert?.severity)
    }

    @Test
    fun `parses a no-active-alert response`() {
        val status = AlertStatus.fromJson("""{"active":false}""")
        assertFalse(status.active)
        assertNull(status.alert)
    }

    @Test(expected = IllegalArgumentException::class)
    fun `active true without an alert object is rejected`() {
        AlertStatus.fromJson("""{"active":true}""")
    }

    // ---- DeviceRegistration parsing (matches POST /demo/device/register) ------

    @Test
    fun `parses a device registration response`() {
        val reg = DeviceRegistration.fromJson(
            """{"deviceId":"d1","token":"tok123","registeredAt":"2026-01-01T00:00:00.000Z"}"""
        )
        assertEquals("d1", reg.deviceId)
        assertEquals("tok123", reg.token)
    }

    @Test(expected = IllegalArgumentException::class)
    fun `registration missing deviceId is rejected`() {
        DeviceRegistration.fromJson("""{"token":"tok123","registeredAt":"now"}""")
    }

    // ---- Summary parsing + invariant (matches GET /demo/summary) --------------

    @Test
    fun `parses a summary response and checks the invariant`() {
        val summary = Summary.fromJson("""{"total":4,"safe":1,"needHelp":1,"unknown":2}""")
        assertEquals(4, summary.total)
        assertTrue(summary.isConsistent())
    }

    @Test
    fun `detects an inconsistent summary`() {
        val summary = Summary.fromJson("""{"total":5,"safe":1,"needHelp":1,"unknown":2}""")
        assertFalse(summary.isConsistent())
    }

    // ---- ResponseResult parsing (matches POST /demo/response) ------------------

    @Test
    fun `parses a SAFE response result`() {
        val result = ResponseResult.fromJson(
            """{"ok":true,"deviceId":"d1","response":"SAFE","respondedAt":"2026-01-01T00:00:00.000Z"}"""
        )
        assertTrue(result.ok)
        assertEquals("SAFE", result.response)
    }

    @Test
    fun `parses a NEED_HELP response result`() {
        val result = ResponseResult.fromJson(
            """{"ok":true,"deviceId":"d1","response":"NEED_HELP","respondedAt":"2026-01-01T00:00:00.000Z"}"""
        )
        assertEquals("NEED_HELP", result.response)
    }

    @Test(expected = IllegalArgumentException::class)
    fun `response result missing response field is rejected`() {
        ResponseResult.fromJson("""{"ok":true,"deviceId":"d1","respondedAt":"now"}""")
    }

    // ---- DeviceList parsing (matches GET /demo/devices) ------------------------

    @Test
    fun `parses a device list and finds a known id`() {
        val json = """{"devices":[
            {"id":"d1","status":"SAFE","updatedAt":"2026-01-01T00:00:00.000Z"},
            {"id":"d2","status":"UNKNOWN","updatedAt":"2026-01-01T00:00:00.000Z"}
        ]}"""
        val list = DeviceList.fromJson(json)
        assertEquals(setOf("d1", "d2"), list.ids)
        assertTrue(DeviceList.stillContains(json, "d1"))
        assertFalse(DeviceList.stillContains(json, "d-not-present"))
    }

    @Test
    fun `an empty device list means no id is still registered`() {
        val json = """{"devices":[]}"""
        assertFalse(DeviceList.stillContains(json, "d1"))
    }

    @Test
    fun `a malformed device list fails safe rather than forcing re-registration`() {
        assertTrue(DeviceList.stillContains("not json at all", "d1"))
    }
}
