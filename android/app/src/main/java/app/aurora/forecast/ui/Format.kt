package app.aurora.forecast.ui

import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale
import kotlin.math.ceil
import kotlin.math.roundToInt

/** Times are shown in the place's own time zone, as on the web. */
object Fmt {
    fun zone(id: String?): ZoneId = id?.let { runCatching { ZoneId.of(it) }.getOrNull() } ?: ZoneId.systemDefault()

    private fun f(pattern: String, tz: String?) = DateTimeFormatter.ofPattern(pattern, Locale.UK).withZone(zone(tz))

    fun time(i: Instant?, tz: String?): String = i?.let { f("HH:mm", tz).format(it) } ?: "—"
    fun hour(i: Instant, tz: String?): String = f("HH", tz).format(i)
    fun weekday(i: Instant, tz: String?): String = f("EEE", tz).format(i)
    fun dayMonth(i: Instant, tz: String?): String = f("EEE d MMM", tz).format(i)
    fun dayKey(i: Instant, tz: String?): String = f("yyyy-MM-dd", tz).format(i)

    fun isNow(t: Instant, now: Instant = Instant.now()): Boolean = !now.isBefore(t) && now.isBefore(t.plusSeconds(3600))

    fun ago(i: Instant?): String {
        if (i == null) return "never"
        val m = ((System.currentTimeMillis() - i.toEpochMilli()) / 60_000.0).roundToInt()
        if (m < 1) return "just now"
        if (m < 60) return "$m min ago"
        val h = (m / 60.0).roundToInt()
        return if (h < 24) "$h h ago" else "${h / 24} d ago"
    }

    fun level(l: String) = when (l) {
        "go" -> "Good chance"
        "maybe" -> "Possible"
        "unlikely" -> "Unlikely"
        else -> "No darkness"
    }

    fun activity(a: String) = a.replaceFirstChar { it.uppercase() }

    fun sky(s: String) = when (s) {
        "day" -> "Daylight"
        "civil" -> "Twilight"
        "nautical" -> "Dusk"
        "astronomical" -> "Nearly dark"
        else -> "Dark"
    }

    fun cloud(c: Int?) = when {
        c == null -> "Unknown"
        c < 20 -> "Clear"
        c < 50 -> "Partly cloudy"
        c < 80 -> "Mostly cloudy"
        else -> "Overcast"
    }

    fun kpNeededShort(kp: Double) = when {
        kp <= 1 -> "Most nights here"
        kp > 9 -> "Here: extreme storms only"
        else -> "Here: needs Kp ${ceil(kp).toInt()}+"
    }

    fun kpNeededLabel(kp: Double) = when {
        kp <= 1 -> "Here, aurora shows on most clear, dark nights"
        kp > 9 -> "Here, aurora shows only in an extreme storm"
        else -> "Here, aurora needs about Kp ${ceil(kp).toInt()} to reach the horizon"
    }

    /** "Tonight", "Tomorrow" or a weekday, dated by the evening the night begins. */
    fun nightLabel(start: Instant, end: Instant, tz: String?, index: Int, now: Instant = Instant.now()): Pair<String, String> {
        val d = end.minusSeconds(12 * 3600)
        val sub = dayMonth(d, tz)
        if (index == 0) return "Tonight" to sub
        val key = dayKey(d, tz)
        if (index == 1 && (key == dayKey(now.plusSeconds(86_400), tz) || key == dayKey(now, tz))) return "Tomorrow" to sub
        return weekday(d, tz) to sub
    }

    fun one(v: Double?) = v?.let { String.format(Locale.ROOT, "%.1f", it) } ?: "—"
}
