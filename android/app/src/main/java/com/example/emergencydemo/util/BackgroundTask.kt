package com.example.emergencydemo.util

import android.os.Handler
import android.os.Looper

/**
 * Minimal background-work helper: a plain Thread plus a main-thread Handler
 * callback. This avoids pulling in a kotlinx-coroutines dependency for a
 * two-day demo build - one less artifact that has to resolve from Maven
 * right before the presentation.
 */
object BackgroundTask {
    private val mainHandler = Handler(Looper.getMainLooper())

    fun <T> run(work: () -> T, onResult: (Result<T>) -> Unit) {
        Thread {
            val result = try {
                Result.success(work())
            } catch (e: Throwable) {
                Result.failure(e)
            }
            mainHandler.post { onResult(result) }
        }.start()
    }
}
