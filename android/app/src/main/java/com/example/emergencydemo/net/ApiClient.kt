package com.example.emergencydemo.net

import com.example.emergencydemo.BuildConfig
import java.io.IOException
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URL
import java.nio.charset.StandardCharsets

/**
 * Tiny HTTP client built directly on java.net.HttpURLConnection - no OkHttp,
 * no Retrofit. That is a deliberate demo-day reliability choice: one less
 * Maven artifact that has to resolve on a constrained Windows build machine
 * right before the presentation.
 *
 * All methods are synchronous; callers MUST invoke them off the main thread
 * (see BackgroundTask).
 *
 * Errors are surfaced as a typed ApiException so the UI layer can show a
 * specific, demo-safe message instead of a generic "check your connection".
 */
object ApiClient {

    enum class ErrorKind { NETWORK, HTTP_ERROR, PARSE_ERROR }

    class ApiException(val kind: ErrorKind, message: String, val httpCode: Int? = null) : Exception(message)

    private const val CONNECT_TIMEOUT_MS = 5000
    private const val READ_TIMEOUT_MS = 5000

    private fun baseUrl(): String = BuildConfig.BACKEND_BASE_URL

    private fun request(path: String, method: String, jsonBody: String? = null): String {
        val connection: HttpURLConnection
        try {
            connection = URL(baseUrl() + path).openConnection() as HttpURLConnection
        } catch (e: IOException) {
            throw ApiException(ErrorKind.NETWORK, "Failed to open connection: ${e.message}")
        }

        try {
            connection.requestMethod = method
            connection.connectTimeout = CONNECT_TIMEOUT_MS
            connection.readTimeout = READ_TIMEOUT_MS
            connection.setRequestProperty("Accept", "application/json")

            if (jsonBody != null) {
                connection.doOutput = true
                connection.setRequestProperty("Content-Type", "application/json; charset=utf-8")
                OutputStreamWriter(connection.outputStream, StandardCharsets.UTF_8).use { writer ->
                    writer.write(jsonBody)
                }
            }

            val status = try {
                connection.responseCode
            } catch (e: IOException) {
                throw ApiException(ErrorKind.NETWORK, "Failed to reach server: ${e.message}")
            }

            val stream = if (status in 200..299) connection.inputStream else connection.errorStream
            val text = stream?.bufferedReader(StandardCharsets.UTF_8)?.use { it.readText() } ?: ""

            if (status !in 200..299) {
                throw ApiException(ErrorKind.HTTP_ERROR, "Server returned $status", status)
            }

            return text
        } catch (e: ApiException) {
            throw e
        } catch (e: IOException) {
            throw ApiException(ErrorKind.NETWORK, "Network error: ${e.message}")
        } finally {
            connection.disconnect()
        }
    }

    /** Returns true only on a genuine 2xx from /health - never assumes reachability. */
    fun health(): Boolean {
        return try {
            request("/health", "GET")
            true
        } catch (e: ApiException) {
            false
        }
    }

    fun registerDevice(): String = request("/demo/device/register", "POST", "{}")

    fun getActiveAlert(): String = request("/demo/alert", "GET")

    /**
     * Used only to check whether this device's stored id is still known to
     * the backend (e.g. after an operator hits "إعادة ضبط الديمو" on the
     * dashboard, which wipes all devices server-side without the phone
     * knowing). See HomeActivity.verifyDeviceStillRegistered().
     */
    fun listDevices(): String = request("/demo/devices", "GET")

    fun postResponse(deviceId: String, response: String): String {
        val body = "{\"deviceId\":${quote(deviceId)},\"response\":${quote(response)}}"
        return request("/demo/response", "POST", body)
    }

    private fun quote(s: String): String {
        val sb = StringBuilder()
        sb.append('"')
        for (ch in s) {
            when (ch) {
                '"' -> sb.append("\\\"")
                '\\' -> sb.append("\\\\")
                else -> sb.append(ch)
            }
        }
        sb.append('"')
        return sb.toString()
    }
}
