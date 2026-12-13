package app.aurora.forecast.data

import android.content.Context
import kotlinx.serialization.Serializable
import kotlinx.serialization.decodeFromString
import kotlinx.serialization.encodeToString
import java.net.URLEncoder
import java.util.Locale

@Serializable
data class Place(
    val id: String,
    val name: String,
    val region: String = "",
    val lat: Double,
    val lon: Double,
    /** The device's own position ("current" id), refreshed on launch. */
    val current: Boolean = false,
) {
    val key: String get() = keyOf(lat, lon)

    companion object {
        fun keyOf(lat: Double, lon: Double) = "${Api.round2(lat)},${Api.round2(lon)}"
    }
}

/** Saved places in SharedPreferences, starting with a few aurora towns as on the web. */
class PlaceStore(context: Context) {
    private val prefs = context.getSharedPreferences("aurora", Context.MODE_PRIVATE)

    fun load(): List<Place> = prefs.getString("places.v1", null)
        ?.let { runCatching { Api.json.decodeFromString<List<Place>>(it) }.getOrNull() }
        ?: DEFAULTS

    fun save(places: List<Place>) = prefs.edit().putString("places.v1", Api.json.encodeToString(places)).apply()

    var selectedId: String?
        get() = prefs.getString("selected.v1", null)
        set(v) = prefs.edit().putString("selected.v1", v).apply()

    var locationAsked: Boolean
        get() = prefs.getBoolean("locationAsked.v1", false)
        set(v) = prefs.edit().putBoolean("locationAsked.v1", v).apply()

    var showClouds: Boolean
        get() = prefs.getBoolean("globeClouds.v1", true)
        set(v) = prefs.edit().putBoolean("globeClouds.v1", v).apply()

    companion object {
        val DEFAULTS = listOf(
            Place("tromso", "Tromsø", "Norway", 69.65, 18.96),
            Place("fairbanks", "Fairbanks", "Alaska, United States", 64.84, -147.72),
            Place("reykjavik", "Reykjavík", "Iceland", 64.15, -21.94),
            Place("yellowknife", "Yellowknife", "Canada", 62.45, -114.37),
            Place("queenstown", "Queenstown", "New Zealand", -45.03, 168.66),
        )
    }
}

/** City search through Open-Meteo's free geocoder (worldwide, localised names). */
object Geocoding {
    @Serializable private data class Result(
        val id: Long,
        val name: String,
        val latitude: Double,
        val longitude: Double,
        val country: String? = null,
        val admin1: String? = null,
    )
    @Serializable private data class Wrap(val results: List<Result>? = null)

    suspend fun search(text: String): List<Place> {
        val q = text.trim()
        if (q.length < 2) return emptyList()
        val lang = Locale.getDefault().language.ifEmpty { "en" }
        val url = "https://geocoding-api.open-meteo.com/v1/search?name=${URLEncoder.encode(q, "UTF-8")}&count=10&language=$lang&format=json"
        val w = Api.json.decodeFromString<Wrap>(Api.getText(url))
        return (w.results ?: emptyList()).map { r ->
            val region = listOfNotNull(r.admin1, r.country).filter { it != r.name }.joinToString(", ")
            Place("om-${r.id}", r.name, region, r.latitude, r.longitude)
        }
    }
}
