package com.example.emergencydemo.presentation

/**
 * Pure mapping from a free-text severity string (typed by the operator into
 * the dashboard's severity selector, e.g. "حرجة", "عالية", "High") to a
 * small set of visual tiers. Kept free of any Android framework class so it
 * is directly unit-testable on a plain JVM; EmergencyActivity is the only
 * place that maps a Tier to an actual color resource.
 */
object SeverityPresentation {

    enum class Tier { CRITICAL, HIGH, MEDIUM, NEUTRAL }

    fun tierFor(severity: String?): Tier {
        val normalized = severity?.trim()?.lowercase().orEmpty()
        return when {
            normalized.contains("حرج") || normalized.contains("critical") -> Tier.CRITICAL
            normalized.contains("عالي") || normalized.contains("high") -> Tier.HIGH
            normalized.contains("متوسط") || normalized.contains("medium") -> Tier.MEDIUM
            else -> Tier.NEUTRAL
        }
    }
}
