package com.example.emergencydemo.models

import com.example.emergencydemo.json.SimpleJson

private fun Map<String, Any?>.str(key: String): String? = this[key] as? String
private fun Map<String, Any?>.bool(key: String): Boolean? = this[key] as? Boolean
private fun Map<String, Any?>.num(key: String): Double? = this[key] as? Double

/** Mirrors the alert object returned by the backend under /demo/alert. */
data class Alert(
    val id: String,
    val title: String,
    val hazardType: String,
    val severity: String,
    val instructions: String,
    val createdAt: String
) {
    companion object {
        fun fromMap(map: Map<String, Any?>): Alert? {
            val id = map.str("id") ?: return null
            val title = map.str("title") ?: return null
            val hazardType = map.str("hazardType") ?: return null
            val severity = map.str("severity") ?: return null
            val instructions = map.str("instructions") ?: return null
            val createdAt = map.str("createdAt") ?: return null
            return Alert(id, title, hazardType, severity, instructions, createdAt)
        }
    }
}

/** Response shape of GET /demo/alert: either {active:false} or {active:true, alert:{...}}. */
data class AlertStatus(val active: Boolean, val alert: Alert?) {
    companion object {
        fun fromJson(json: String): AlertStatus {
            val map = SimpleJson.parseObject(json)
            val active = map.bool("active") ?: false
            if (!active) return AlertStatus(active = false, alert = null)

            @Suppress("UNCHECKED_CAST")
            val alertMap = map["alert"] as? Map<String, Any?>
                ?: throw IllegalArgumentException("active=true but no alert object present")
            val alert = Alert.fromMap(alertMap)
                ?: throw IllegalArgumentException("Alert object missing required fields")
            return AlertStatus(active = true, alert = alert)
        }
    }
}

/** Response shape of POST /demo/device/register. */
data class DeviceRegistration(val deviceId: String, val token: String, val registeredAt: String) {
    companion object {
        fun fromJson(json: String): DeviceRegistration {
            val map = SimpleJson.parseObject(json)
            val deviceId = map.str("deviceId") ?: throw IllegalArgumentException("Missing deviceId")
            val token = map.str("token") ?: throw IllegalArgumentException("Missing token")
            val registeredAt = map.str("registeredAt") ?: throw IllegalArgumentException("Missing registeredAt")
            return DeviceRegistration(deviceId, token, registeredAt)
        }
    }
}

/** Response shape of GET /demo/summary. total must equal safe + needHelp + unknown. */
data class Summary(val total: Int, val safe: Int, val needHelp: Int, val unknown: Int) {
    fun isConsistent(): Boolean = total == safe + needHelp + unknown

    companion object {
        fun fromJson(json: String): Summary {
            val map = SimpleJson.parseObject(json)
            val total = (map.num("total") ?: throw IllegalArgumentException("Missing total")).toInt()
            val safe = (map.num("safe") ?: throw IllegalArgumentException("Missing safe")).toInt()
            val needHelp = (map.num("needHelp") ?: throw IllegalArgumentException("Missing needHelp")).toInt()
            val unknown = (map.num("unknown") ?: throw IllegalArgumentException("Missing unknown")).toInt()
            return Summary(total, safe, needHelp, unknown)
        }
    }
}

/** Response shape of POST /demo/response. */
data class ResponseResult(val ok: Boolean, val deviceId: String, val response: String, val respondedAt: String) {
    companion object {
        fun fromJson(json: String): ResponseResult {
            val map = SimpleJson.parseObject(json)
            val ok = map.bool("ok") ?: false
            val deviceId = map.str("deviceId") ?: throw IllegalArgumentException("Missing deviceId")
            val response = map.str("response") ?: throw IllegalArgumentException("Missing response")
            val respondedAt = map.str("respondedAt") ?: throw IllegalArgumentException("Missing respondedAt")
            return ResponseResult(ok, deviceId, response, respondedAt)
        }
    }
}

/**
 * Response shape of GET /demo/devices - used only to check whether this
 * device's stored id is still known to a (possibly reset) backend. Never
 * carries a token; the backend never sends one on this endpoint either.
 */
data class DeviceList(val ids: Set<String>) {
    companion object {
        fun fromJson(json: String): DeviceList {
            val map = SimpleJson.parseObject(json)
            @Suppress("UNCHECKED_CAST")
            val rawList = map["devices"] as? List<Map<String, Any?>> ?: emptyList()
            val ids = rawList.mapNotNull { it.str("id") }.toSet()
            return DeviceList(ids)
        }

        /**
         * Fail-safe on a malformed/unexpected response: assume the device is
         * still known rather than forcing a spurious re-registration (which
         * would otherwise inflate the device count on every transient
         * parse hiccup).
         */
        fun stillContains(json: String, deviceId: String): Boolean {
            return try {
                fromJson(json).ids.contains(deviceId)
            } catch (e: Exception) {
                true
            }
        }
    }
}
