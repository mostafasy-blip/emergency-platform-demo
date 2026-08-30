package com.example.emergencydemo

import android.app.Activity
import android.content.Intent
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.animation.AnimationUtils

/**
 * A lightweight branded launch screen - a single local full-bleed image
 * (no network, no splash-screen library/dependency) plus a small developer
 * credit line at the bottom, shown briefly before handing off to
 * HomeActivity, the app's real launcher-of-record before this upgrade.
 *
 * Deliberately simple: a plain Activity, a single Handler.postDelayed(),
 * and a guard against firing after the Activity has already been left, so
 * it can never leak a callback or crash if the user backs out immediately.
 *
 * ANIMATION (the screen that "appears and disappears" - explicitly called
 * out as the most important part to polish): the hero image + credit fade
 * and softly zoom in on appearance (R.anim.splash_reveal, applied to the
 * root view - the artwork itself is unchanged, only its entrance is
 * animated), and the handoff to HomeActivity cross-fades via
 * overridePendingTransition(fade_in, fade_out) instead of the default
 * abrupt cut. Both are plain platform Animation resources - no dependency.
 */
class SplashActivity : Activity() {

    private val handler = Handler(Looper.getMainLooper())
    private val goToHome = Runnable {
        if (!isFinishing) {
            startActivity(Intent(this, HomeActivity::class.java))
            @Suppress("DEPRECATION") // Plain, still-supported API; no androidx dependency needed for this.
            overridePendingTransition(R.anim.fade_in, R.anim.fade_out)
            finish()
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_splash)
        findViewById<android.view.View>(R.id.splashRoot)
            .startAnimation(AnimationUtils.loadAnimation(this, R.anim.splash_reveal))
        handler.postDelayed(goToHome, SPLASH_DURATION_MS)
    }

    override fun onDestroy() {
        handler.removeCallbacks(goToHome)
        super.onDestroy()
    }

    companion object {
        // Was 1300ms; extended by one more second per explicit request so
        // the branded launch screen (and the new developer credit on it)
        // stays on screen a little longer.
        private const val SPLASH_DURATION_MS = 2300L
    }
}
