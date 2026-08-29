package com.example.emergencydemo.json

/**
 * Minimal hand-rolled JSON parser/serializer.
 *
 * Why not org.json or Gson/Moshi? org.json on Android is a stub in JVM unit
 * tests (calls throw "not mocked" unless Robolectric is added), and
 * Gson/Moshi are extra Maven dependencies to fetch on a time-boxed demo
 * build. This class is pure Kotlin with zero Android framework calls, so it
 * runs identically on-device and in a plain JVM unit test.
 *
 * It only supports what the demo backend actually sends: objects, arrays,
 * strings, numbers, booleans, and null.
 */
object SimpleJson {

    class JsonParseException(message: String) : Exception(message)

    fun parseObject(text: String): Map<String, Any?> {
        val value = parse(text)
        @Suppress("UNCHECKED_CAST")
        return value as? Map<String, Any?>
            ?: throw JsonParseException("Expected a JSON object at top level")
    }

    fun parse(text: String): Any? {
        val parser = Parser(text)
        parser.skipWhitespace()
        val value = parser.parseValue()
        parser.skipWhitespace()
        if (!parser.isAtEnd()) {
            throw JsonParseException("Unexpected trailing content in JSON")
        }
        return value
    }

    fun stringify(value: Any?): String {
        val sb = StringBuilder()
        writeValue(value, sb)
        return sb.toString()
    }

    private fun writeValue(value: Any?, sb: StringBuilder) {
        when (value) {
            null -> sb.append("null")
            is String -> writeString(value, sb)
            is Boolean -> sb.append(value.toString())
            is Int -> sb.append(value.toString())
            is Long -> sb.append(value.toString())
            is Double -> sb.append(value.toString())
            is Map<*, *> -> {
                sb.append('{')
                var first = true
                for ((k, v) in value) {
                    if (!first) sb.append(',')
                    first = false
                    writeString(k.toString(), sb)
                    sb.append(':')
                    writeValue(v, sb)
                }
                sb.append('}')
            }
            is List<*> -> {
                sb.append('[')
                var first = true
                for (v in value) {
                    if (!first) sb.append(',')
                    first = false
                    writeValue(v, sb)
                }
                sb.append(']')
            }
            else -> throw IllegalArgumentException("Unsupported JSON value type: ${value::class}")
        }
    }

    private fun writeString(s: String, sb: StringBuilder) {
        sb.append('"')
        for (ch in s) {
            when (ch) {
                '"' -> sb.append("\\\"")
                '\\' -> sb.append("\\\\")
                '\n' -> sb.append("\\n")
                '\r' -> sb.append("\\r")
                '\t' -> sb.append("\\t")
                else -> if (ch.code < 0x20) {
                    sb.append("\\u").append(String.format("%04x", ch.code))
                } else {
                    sb.append(ch)
                }
            }
        }
        sb.append('"')
    }

    private class Parser(private val text: String) {
        var pos = 0

        fun isAtEnd() = pos >= text.length

        fun skipWhitespace() {
            while (pos < text.length && text[pos].isWhitespace()) pos++
        }

        fun parseValue(): Any? {
            skipWhitespace()
            if (isAtEnd()) throw JsonParseException("Unexpected end of JSON")
            return when (text[pos]) {
                '{' -> parseObjectValue()
                '[' -> parseArrayValue()
                '"' -> parseStringValue()
                't', 'f' -> parseBooleanValue()
                'n' -> parseNullValue()
                else -> parseNumberValue()
            }
        }

        private fun expect(c: Char) {
            if (isAtEnd() || text[pos] != c) {
                throw JsonParseException("Expected '$c' at position $pos")
            }
            pos++
        }

        private fun parseObjectValue(): Map<String, Any?> {
            val map = LinkedHashMap<String, Any?>()
            expect('{')
            skipWhitespace()
            if (!isAtEnd() && text[pos] == '}') {
                pos++
                return map
            }
            while (true) {
                skipWhitespace()
                val key = parseStringValue()
                skipWhitespace()
                expect(':')
                val value = parseValue()
                map[key] = value
                skipWhitespace()
                if (!isAtEnd() && text[pos] == ',') {
                    pos++
                    continue
                }
                break
            }
            skipWhitespace()
            expect('}')
            return map
        }

        private fun parseArrayValue(): List<Any?> {
            val list = ArrayList<Any?>()
            expect('[')
            skipWhitespace()
            if (!isAtEnd() && text[pos] == ']') {
                pos++
                return list
            }
            while (true) {
                val value = parseValue()
                list.add(value)
                skipWhitespace()
                if (!isAtEnd() && text[pos] == ',') {
                    pos++
                    continue
                }
                break
            }
            skipWhitespace()
            expect(']')
            return list
        }

        private fun parseStringValue(): String {
            expect('"')
            val sb = StringBuilder()
            while (true) {
                if (isAtEnd()) throw JsonParseException("Unterminated string")
                val ch = text[pos]
                pos++
                if (ch == '"') break
                if (ch == '\\') {
                    if (isAtEnd()) throw JsonParseException("Unterminated escape sequence")
                    val esc = text[pos]
                    pos++
                    when (esc) {
                        '"' -> sb.append('"')
                        '\\' -> sb.append('\\')
                        '/' -> sb.append('/')
                        'n' -> sb.append('\n')
                        'r' -> sb.append('\r')
                        't' -> sb.append('\t')
                        'b' -> sb.append('\b')
                        'u' -> {
                            if (pos + 4 > text.length) throw JsonParseException("Invalid unicode escape")
                            val hex = text.substring(pos, pos + 4)
                            pos += 4
                            sb.append(hex.toInt(16).toChar())
                        }
                        else -> throw JsonParseException("Invalid escape character: $esc")
                    }
                } else {
                    sb.append(ch)
                }
            }
            return sb.toString()
        }

        private fun parseBooleanValue(): Boolean {
            return when {
                text.startsWith("true", pos) -> {
                    pos += 4
                    true
                }
                text.startsWith("false", pos) -> {
                    pos += 5
                    false
                }
                else -> throw JsonParseException("Invalid literal at position $pos")
            }
        }

        private fun parseNullValue(): Any? {
            if (text.startsWith("null", pos)) {
                pos += 4
                return null
            }
            throw JsonParseException("Invalid literal at position $pos")
        }

        private fun parseNumberValue(): Double {
            val start = pos
            if (!isAtEnd() && (text[pos] == '-' || text[pos] == '+')) pos++
            while (!isAtEnd() && (text[pos].isDigit() || text[pos] == '.' || text[pos] == 'e' || text[pos] == 'E' || text[pos] == '+' || text[pos] == '-')) {
                pos++
            }
            val slice = text.substring(start, pos)
            return slice.toDoubleOrNull() ?: throw JsonParseException("Invalid number at position $start")
        }
    }
}
