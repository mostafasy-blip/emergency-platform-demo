package com.example.emergencydemo.util

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.location.Location
import android.location.LocationManager

/**
 * Shared last-known-location read, used by both HomeActivity (while the app is on screen) and
 * AlertPollingService (while it is not) - kept in exactly one place so the permission-check and
 * provider-selection logic can never quietly drift between the two call sites. Plain
 * android.location.LocationManager only - no Google Play Services/FusedLocationProvider,
 * consistent with the rest of this app's dependency-light approach.
 */
object LocationReader {

    fun hasPermission(context: Context): Boolean {
        return context.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED ||
            context.checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED
    }

    /**
     * Returns whichever of the GPS/network providers has the more recent last-known fix, or
     * null without permission, without an enabled provider, or without any fix at all yet.
     * Never forces a fresh location request - this is a cheap, instantaneous read only.
     */
    fun readLastKnown(context: Context): Location? {
        if (!hasPermission(context)) return null
        val manager = context.getSystemService(Context.LOCATION_SERVICE) as? LocationManager ?: return null
        return try {
            var best: Location? = null
            for (provider in listOf(LocationManager.GPS_PROVIDER, LocationManager.NETWORK_PROVIDER)) {
                if (!manager.isProviderEnabled(provider)) continue
                val loc = manager.getLastKnownLocation(provider) ?: continue
                if (best == null || loc.time > best!!.time) best = loc
            }
            best
        } catch (e: SecurityException) {
            // Permission revoked between the check above and the call - fail quiet, not crash.
            null
        }
    }
}
