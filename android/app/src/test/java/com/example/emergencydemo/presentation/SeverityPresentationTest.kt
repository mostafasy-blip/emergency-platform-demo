package com.example.emergencydemo.presentation

import org.junit.Assert.assertEquals
import org.junit.Test

class SeverityPresentationTest {

    @Test
    fun criticalArabicMapsToCriticalTier() {
        assertEquals(SeverityPresentation.Tier.CRITICAL, SeverityPresentation.tierFor("حرجة"))
    }

    @Test
    fun highArabicMapsToHighTier() {
        assertEquals(SeverityPresentation.Tier.HIGH, SeverityPresentation.tierFor("عالية"))
    }

    @Test
    fun mediumArabicMapsToMediumTier() {
        assertEquals(SeverityPresentation.Tier.MEDIUM, SeverityPresentation.tierFor("متوسطة"))
    }

    @Test
    fun englishKeywordsAlsoMap() {
        assertEquals(SeverityPresentation.Tier.CRITICAL, SeverityPresentation.tierFor("Critical"))
        assertEquals(SeverityPresentation.Tier.HIGH, SeverityPresentation.tierFor("high"))
        assertEquals(SeverityPresentation.Tier.MEDIUM, SeverityPresentation.tierFor("Medium"))
    }

    @Test
    fun unknownOrNullFallsBackToNeutral() {
        assertEquals(SeverityPresentation.Tier.NEUTRAL, SeverityPresentation.tierFor("منخفضة"))
        assertEquals(SeverityPresentation.Tier.NEUTRAL, SeverityPresentation.tierFor(null))
        assertEquals(SeverityPresentation.Tier.NEUTRAL, SeverityPresentation.tierFor(""))
    }
}
