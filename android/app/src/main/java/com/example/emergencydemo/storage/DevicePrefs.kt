package com.example.emergencydemo.storage

import android.content.Context
import android.content.SharedPreferences

/**
 * Tiny SharedPreferences wrapper holding this device's demo identity.
 *
 * Not sensitive: the "token" is a random disposable demo value the backend
 * never actually checks (see backend SECURITY NOTE). It is never logged.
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

    companion object {
        private const val PREFS_NAME = "emergency_demo_prefs"
        private const val KEY_DEVICE_ID = "device_id"
        private const val KEY_TOKEN = "token"
    }
}
