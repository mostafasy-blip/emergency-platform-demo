package com.example.emergencydemo

import android.app.Activity
import android.content.Intent
import android.os.Bundle
import android.os.Handler
import android.os.Looper

/**
 * A lightweight branded launch screen - a single local full-bleed image
 * (no network, no splash-screen library/dependency) shown briefly before
 * handing off to HomeActivity, the app's real launcher-of-record before
 * this upgrade.
 *
 * Deliberately simple: a plain Activity, a single Handler.postDelayed(),
 * and a guard against firing after the Activity has already been left, so
 * it can never leak a callback or crash if the user backs out immediately.
 */
class SplashActivity : Activity() {

    private val handler = Handler(Looper.getMainLooper())
    private val goToHome = Runnable {
        if (!isFinishing) {
            startActivity(Intent(this, HomeActivity::class.java))
            finish()
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_splash)
        handler.postDelayed(goToHome, SPLASH_DURATION_MS)
    }

    override fun onDestroy() {
        handler.removeCallbacks(goToHome)
        super.onDestroy()
    }

    companion object {
        private const val SPLASH_DURATION_MS = 1300L
    }
}
