package com.example.emergencydemo.json

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class SimpleJsonTest {

    @Test
    fun `parses a flat object with strings, numbers, booleans and null`() {
        val map = SimpleJson.parseObject(
            """{"a":"hello","b":42,"c":true,"d":false,"e":null}"""
        )
        assertEquals("hello", map["a"])
        assertEquals(42.0, map["b"])
        assertEquals(true, map["c"])
        assertEquals(false, map["d"])
        assertNull(map["e"])
    }

    @Test
    fun `parses nested objects`() {
        val map = SimpleJson.parseObject(
            """{"active":true,"alert":{"id":"x1","title":"t"}}"""
        )
        assertTrue(map["active"] as Boolean)
        @Suppress("UNCHECKED_CAST")
        val nested = map["alert"] as Map<String, Any?>
        assertEquals("x1", nested["id"])
        assertEquals("t", nested["title"])
    }

    @Test
    fun `handles Arabic text and escaped characters`() {
        val map = SimpleJson.parseObject(
            """{"title":"إنذار حريق","note":"line1\nline2","quote":"a\"b"}"""
        )
        assertEquals("إنذار حريق", map["title"])
        assertEquals("line1\nline2", map["note"])
        assertEquals("a\"b", map["quote"])
    }

    @Test
    fun `stringify round-trips through parse`() {
        val original = mapOf("deviceId" to "abc-123", "response" to "SAFE")
        val json = SimpleJson.stringify(original)
        val parsed = SimpleJson.parseObject(json)
        assertEquals("abc-123", parsed["deviceId"])
        assertEquals("SAFE", parsed["response"])
    }

    @Test(expected = SimpleJson.JsonParseException::class)
    fun `throws on malformed JSON`() {
        SimpleJson.parseObject("{not valid json")
    }

    @Test
    fun `active false with no alert field parses cleanly`() {
        val map = SimpleJson.parseObject("""{"active":false}""")
        assertFalse(map["active"] as Boolean)
        assertNull(map["alert"])
    }
}
