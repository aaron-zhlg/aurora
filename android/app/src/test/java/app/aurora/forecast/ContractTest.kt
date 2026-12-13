package app.aurora.forecast

import app.aurora.forecast.data.Api
import app.aurora.forecast.data.ForecastV1
import app.aurora.forecast.data.instant
import app.aurora.forecast.ui.Fmt
import app.aurora.forecast.ui.GlobeScene
import app.aurora.forecast.ui.explainHour
import app.aurora.forecast.ui.tableHours
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ContractTest {
    private fun fixture(): ForecastV1 {
        val text = javaClass.classLoader!!.getResource("forecast.json")!!.readText()
        return Api.json.decodeFromString(ForecastV1.serializer(), text)
    }

    @Test fun decodesLiveForecast() {
        val f = fixture()
        assertEquals(72, f.hourly.size)
        assertTrue(f.live.kpTimeline.isNotEmpty())
        assertNotNull(f.location.timezone)
        assertTrue(f.verdict.score in 0..100)
    }

    @Test fun roundsToTwoDecimals() {
        assertEquals("69.65", Api.round2(69.6489))
        assertEquals("-147.72", Api.round2(-147.7164))
    }

    @Test fun firstNightIsTonight() {
        val f = fixture()
        val n = f.nights.first()
        assertEquals("Tonight", Fmt.nightLabel(n.start.instant(), n.end.instant(), f.location.timezone, 0).first)
    }

    @Test fun tableStartsAtNowAndCoversTheNight() {
        val f = fixture()
        val now = f.hourly.first().time.instant().plusSeconds(600)
        val hours = tableHours(f, now)
        assertTrue(hours.isNotEmpty())
        assertTrue(!hours.first().time.instant().isAfter(now))
        assertEquals("Now", explainHour(hours.first(), f, now).first)
    }

    @Test fun projectsCentreToMiddle() {
        val p = GlobeScene.project(60.0, 10.0, 60.0, 10.0)!!
        assertEquals(0.0, p.first, 1e-9)
        assertEquals(0.0, p.second, 1e-9)
        assertNull(GlobeScene.project(-60.0, -170.0, 60.0, 10.0))
    }
}
