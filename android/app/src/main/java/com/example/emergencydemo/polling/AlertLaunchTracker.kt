package com.example.emergencydemo.polling

/**
 * Process-memory-only record of the last alert id we auto-launched
 * EmergencyActivity for. Deliberately NOT persisted (SharedPreferences/disk)
 * - this is a disposable demo and a fresh process should be free to
 * re-launch on the next active alert it sees.
 *
 * Held here (rather than as a field on HomeActivity) so it survives the
 * Home -> Emergency -> back-to-Home round trip within the same app process,
 * which is exactly when the same still-active alert would otherwise be
 * seen again by the poll loop and reopened immediately.
 */
object AlertLaunchTracker {
    @Volatile
    var lastOpenedAlertId: String? = null
}
