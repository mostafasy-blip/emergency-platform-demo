package com.example.emergencydemo.net

import com.example.emergencydemo.BuildConfig
import com.example.emergencydemo.json.SimpleJson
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

    /**
     * Fetches the current alert state. `deviceId` MUST be passed whenever the
     * caller is an individual phone (not the operator dashboard): the backend
     * uses it to apply region-targeting - a region-targeted alert is only
     * reported as active to devices whose last known location falls inside
     * the target circle (see backend app.js GET /demo/alert and store.js
     * isAlertRelevantToDevice). Calling this without a deviceId always
     * returns the raw/global alert state, which is correct for the dashboard
     * but WRONG for a phone - a phone outside a region-targeted alert's
     * circle must not think the alert is active for it.
     */
    fun getActiveAlert(deviceId: String): String =
        request("/demo/alert?deviceId=" + java.net.URLEncoder.encode(deviceId, "UTF-8"), "GET")

    /**
     * Reports this device's last known location so the operator dashboard
     * can target region-based alerts at it (see backend app.js POST
     * /demo/location). Best-effort and silent on failure by design - see
     * HomeActivity.maybeReportLocation(), mirroring maybeReportBattery().
     */
    fun postLocation(deviceId: String, token: String, latitude: Double, longitude: Double): String {
        val body = linkedMapOf<String, Any?>(
            "deviceId" to deviceId,
            "token" to token,
            "latitude" to latitude,
            "longitude" to longitude
        )
        return request("/demo/location", "POST", SimpleJson.stringify(body))
    }

    /**
     * Used only to check whether this device's stored id is still known to
     * the backend (e.g. after an operator hits "إعادة ضبط الديمو" on the
     * dashboard, which wipes all accounts server-side without the phone
     * knowing). See HomeActivity.verifyDeviceStillRegistered().
     */
    fun listDevices(): String = request("/demo/devices", "GET")

    /**
     * Creates a new account. `name` doubles as the device's display name
     * everywhere (dashboard table, etc.) - the medical/emergency and
     * personal-info fields are all optional and omitted from the request
     * body entirely when blank, rather than sent as empty strings. The
     * national id is stored server-side but only ever comes back masked
     * (last 4 characters) on GET /demo/devices - see backend db.js.
     */
    fun registerAccount(
        name: String,
        password: String,
        bloodType: String?,
        chronicConditions: String?,
        allergies: String?,
        emergencyContact: String?,
        medicalNotes: String?,
        nationalId: String?,
        dateOfBirth: String?,
        gender: String?,
        personalPhone: String?,
        address: String?
    ): String {
        val body = LinkedHashMap<String, Any?>()
        body["name"] = name
        body["password"] = password
        if (!bloodType.isNullOrBlank()) body["bloodType"] = bloodType
        if (!chronicConditions.isNullOrBlank()) body["chronicConditions"] = chronicConditions
        if (!allergies.isNullOrBlank()) body["allergies"] = allergies
        if (!emergencyContact.isNullOrBlank()) body["emergencyContact"] = emergencyContact
        if (!medicalNotes.isNullOrBlank()) body["medicalNotes"] = medicalNotes
        if (!nationalId.isNullOrBlank()) body["nationalId"] = nationalId
        if (!dateOfBirth.isNullOrBlank()) body["dateOfBirth"] = dateOfBirth
        if (!gender.isNullOrBlank()) body["gender"] = gender
        if (!personalPhone.isNullOrBlank()) body["personalPhone"] = personalPhone
        if (!address.isNullOrBlank()) body["address"] = address
        return request("/demo/account/register", "POST", SimpleJson.stringify(body))
    }

    /** Logs into an existing account by name+password. */
    fun login(name: String, password: String): String {
        val body = linkedMapOf<String, Any?>("name" to name, "password" to password)
        return request("/demo/account/login", "POST", SimpleJson.stringify(body))
    }

    /**
     * Fetches the caller's OWN full account profile (medical + personal
     * fields, including the real UNMASKED national id) for the "my info"
     * card on HomeActivity - see backend app.js POST /demo/account/me.
     */
    fun getMyAccount(deviceId: String, token: String): String {
        val body = linkedMapOf<String, Any?>("deviceId" to deviceId, "token" to token)
        return request("/demo/account/me", "POST", SimpleJson.stringify(body))
    }

    /**
     * Persists this account's current battery percentage server-side (see
     * backend db.js) - requires the real per-account token, same as
     * postResponse below.
     */
    fun postBattery(deviceId: String, token: String, batteryPercent: Int): String {
        val body = linkedMapOf<String, Any?>(
            "deviceId" to deviceId,
            "token" to token,
            "batteryPercent" to batteryPercent
        )
        return request("/demo/battery", "POST", SimpleJson.stringify(body))
    }

    fun postResponse(deviceId: String, token: String, response: String): String {
        val body = linkedMapOf<String, Any?>("deviceId" to deviceId, "token" to token, "response" to response)
        return request("/demo/response", "POST", SimpleJson.stringify(body))
    }
}
