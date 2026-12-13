package app.aurora.forecast.data

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.decodeFromString
import kotlinx.serialization.json.Json
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.time.Instant
import java.util.Base64
import java.util.Locale

// Mirrors packages/core/src/contract.ts (API v1). Changes are additive, so unknown
// keys are ignored. Times stay ISO strings; use [instant] to read them.

fun String.instant(): Instant = Instant.parse(this)

@Serializable
data class ForecastV1(
    val generatedAt: String,
    val location: Location,
    val verdict: Verdict,
    val factors: Factors,
    val hourly: List<Hour>,
    val nights: List<Night>,
    val live: Live,
    val moon: Moon,
    val attribution: List<String> = emptyList(),
) {
    @Serializable
    data class Location(val lat: Double, val lon: Double, val geomagneticLat: Double, val timezone: String? = null, val kpNeeded: Double)

    @Serializable
    data class Factors(val activity: Activity, val clouds: Clouds, val darkness: Darkness) {
        @Serializable data class Activity(val level: String, val kp: Double? = null, val auroraProbability: Double? = null)
        @Serializable data class Clouds(val cloudCover: Int? = null)
        @Serializable data class Darkness(val sky: String, val darkFrom: String? = null, val darkUntil: String? = null, val moonIllumination: Double)
    }

    @Serializable data class Moon(val illumination: Double, val phase: Double)
}

@Serializable
data class Verdict(
    val level: String,
    val score: Int,
    val bestStart: String? = null,
    val bestEnd: String? = null,
    val limitingFactor: String? = null,
    val headline: String,
    val detail: String,
)

@Serializable
data class Hour(
    val time: String,
    val score: Int,
    val activity: Double,
    val clarity: Double? = null,
    val darkness: Double,
    val kp: Double? = null,
    val cloudCover: Int? = null,
    val sunAltitude: Double,
    val moonAltitude: Double,
)

@Serializable
data class Night(
    val start: String,
    val end: String,
    val score: Int,
    val level: String,
    val bestTime: String? = null,
    val kpMax: Double? = null,
    val cloudCover: Int? = null,
    val moonIllumination: Double,
    val limitingFactor: String? = null,
)

@Serializable
data class Live(
    val kp: Double? = null,
    val kpTime: String? = null,
    val kpTimeline: List<KpPoint> = emptyList(),
    val solarWind: SolarWind? = null,
    val solarWindSeries: List<WindPoint> = emptyList(),
) {
    @Serializable data class KpPoint(val time: String, val kp: Double, val kind: String)
    @Serializable
    data class SolarWind(
        val time: String,
        val bz: Double? = null,
        val bt: Double? = null,
        val speed: Double? = null,
        val density: Double? = null,
        val bzAvg30m: Double? = null,
        val arrivalMinutes: Double? = null,
    )
    @Serializable data class WindPoint(val time: String, val bz: Double? = null, val speed: Double? = null)
}

@Serializable
data class PlaceSummary(
    val lat: Double,
    val lon: Double,
    val level: String,
    val score: Int,
    val bestStart: String? = null,
    val cloudCover: Int? = null,
    val timezone: String? = null,
)

/** OVATION and GFS clouds share one layout: 360 × 181, index = (lat + 90) * 360 + lon. */
@Serializable
data class Grid(
    val width: Int,
    val height: Int,
    val grid: String? = null,
    val forecastTime: String? = null,
    val validTime: String? = null,
) {
    fun bytes(): ByteArray? {
        val g = grid ?: return null
        val b = runCatching { Base64.getDecoder().decode(g) }.getOrNull() ?: return null
        return if (b.size == width * height) b else null
    }
}

@Serializable private data class PlacesWrap(val places: List<PlaceSummary>)
@Serializable private data class ErrorWrap(val error: ErrorBody) {
    @Serializable data class ErrorBody(val code: String = "", val message: String)
}

class ApiException(message: String) : Exception(message)

object Api {
    const val BASE = "https://d2lob939zv3hnx.cloudfront.net"
    val json = Json { ignoreUnknownKeys = true; explicitNulls = false; coerceInputValues = true }

    fun round2(v: Double): String = String.format(Locale.ROOT, "%.2f", Math.round(v * 100) / 100.0)

    suspend fun getText(url: String): String = withContext(Dispatchers.IO) {
        val c = URL(url).openConnection() as HttpURLConnection
        c.connectTimeout = 15_000
        c.readTimeout = 20_000
        try {
            val code = c.responseCode
            val body = (if (code in 200..299) c.inputStream else c.errorStream)?.bufferedReader()?.use { it.readText() } ?: ""
            if (code != 200) {
                val msg = runCatching { json.decodeFromString<ErrorWrap>(body).error.message }.getOrNull()
                throw ApiException(msg ?: if (code == 503) "The forecast is warming up. Try again in a minute." else "The forecast service answered $code.")
            }
            body
        } finally {
            c.disconnect()
        }
    }

    private fun enc(s: String) = URLEncoder.encode(s, "UTF-8")

    suspend fun forecast(lat: Double, lon: Double): ForecastV1 =
        json.decodeFromString(getText("$BASE/v1/forecast?lat=${round2(lat)}&lon=${round2(lon)}"))

    suspend fun places(coords: List<Pair<Double, Double>>): List<PlaceSummary> {
        if (coords.isEmpty()) return emptyList()
        val at = coords.take(12).joinToString(";") { "${round2(it.first)},${round2(it.second)}" }
        return json.decodeFromString<PlacesWrap>(getText("$BASE/v1/places?at=${enc(at)}")).places
    }

    suspend fun ovation(): Grid = json.decodeFromString(getText("$BASE/v1/ovation"))
    suspend fun clouds(): Grid = json.decodeFromString(getText("$BASE/v1/clouds"))
}
