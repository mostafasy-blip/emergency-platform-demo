package com.example.emergencydemo.storage

import android.content.Context
import android.content.SharedPreferences

/**
 * Tiny SharedPreferences wrapper holding this device's demo account
 * identity: the id+token issued at registration/login, and the account
 * name the user chose at signup (also the device's display name on the
 * operator dashboard).
 *
 * The token is now a REAL per-account credential (checked by the backend on
 * every /demo/response and /demo/battery call - see backend SECURITY
 * NOTE), not just demo flavor. It is never logged.
 */
class DevicePrefs(context: Context) {

    private val prefs: SharedPreferences =
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    var deviceId: String?
        get() = prefs.getString(KEY_DEVICE_ID, null)
        set(value) = prefs.edit().putString(KEY_DEVICE_ID, value).apply()

    var token: String?
        get() = prefs.getString(KEY_TOKEN, null)
        set(value) = prefs.edit().putString(KEY_TOKEN, value).apply()

    var name: String?
        get() = prefs.getString(KEY_NAME, null)
        set(value) = prefs.edit().putString(KEY_NAME, value).apply()

    /** Clears all locally-stored account state (used on logout or after a server-side reset). */
    fun clear() {
        prefs.edit().remove(KEY_DEVICE_ID).remove(KEY_TOKEN).remove(KEY_NAME).apply()
    }

    companion object {
        private const val PREFS_NAME = "emergency_demo_prefs"
        private const val KEY_DEVICE_ID = "device_id"
        private const val KEY_TOKEN = "token"
        private const val KEY_NAME = "name"
    }
}
