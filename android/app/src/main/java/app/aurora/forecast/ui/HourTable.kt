package app.aurora.forecast.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.aurora.forecast.data.ForecastV1
import app.aurora.forecast.data.Hour
import app.aurora.forecast.data.instant
import java.time.Instant
import kotlin.math.max
import kotlin.math.roundToInt

private sealed interface Col {
    val key: String
    data class One(val h: Hour) : Col { override val key get() = h.time }
    data class Gap(val hours: List<Hour>) : Col { override val key get() = "gap-" + hours.first().time }
}

fun skyWord(h: Hour) = if (h.sunAltitude > 0) "Day" else if (h.sunAltitude > -12) "Dusk" else "Dark"

/** The hours to show: from now (or shortly before dark) to just after the night. */
fun tableHours(f: ForecastV1, now: Instant = Instant.now()): List<Hour> {
    val night = f.nights.firstOrNull() ?: return f.hourly.take(24)
    val nowHour = now.epochSecond / 3600 * 3600
    val beforeDark = night.start.instant().epochSecond - 2 * 3600
    val s = if (beforeDark - nowHour <= 12 * 3600) minOf(nowHour, beforeDark) else beforeDark
    val e = night.end.instant().epochSecond + 3600
    return f.hourly.filter { val t = it.time.instant().epochSecond; t >= s && t < e }
}

/** Runs of two or more full-daylight hours fold into one narrow column. */
private fun columns(hours: List<Hour>, now: Instant): List<Col> {
    val out = mutableListOf<Col>()
    val run = mutableListOf<Hour>()
    fun flush() {
        if (run.size >= 2) out += Col.Gap(run.toList()) else run.forEach { out += Col.One(it) }
        run.clear()
    }
    for (h in hours) {
        if (skyWord(h) == "Day" && !Fmt.isNow(h.time.instant(), now)) run += h else { flush(); out += Col.One(h) }
    }
    flush()
    return out
}

@Composable
fun HourTable(f: ForecastV1) {
    val tz = f.location.timezone
    val now = Instant.now()
    val hours = remember(f) { tableHours(f, now) }
    val cols = remember(hours) { columns(hours, now) }
    val best = f.nights.firstOrNull()?.bestTime
    var picked by remember(f) { mutableStateOf<String?>(null) }
    val selTime = picked ?: best ?: hours.firstOrNull { Fmt.isNow(it.time.instant(), now) }?.time
    val sel = hours.firstOrNull { it.time == selTime } ?: hours.firstOrNull()
    val night = f.nights.firstOrNull()
    val trailing = night?.let {
        if (!it.start.instant().isAfter(now)) "Dark until ${Fmt.time(it.end.instant(), tz)}"
        else "Dark ${Fmt.time(it.start.instant(), tz)} – ${Fmt.time(it.end.instant(), tz)}"
    }
    val list = rememberLazyListState()
    LaunchedEffect(f) {
        // Scroll only when the selected hour would otherwise be out of view.
        val i = cols.indexOfFirst { c -> c is Col.One && c.h.time == sel?.time || c is Col.Gap && c.hours.any { it.time == sel?.time } }
        if (i > 5) list.scrollToItem(max(0, i - 1))
    }

    Card("Hour by hour", trailing) {
        Row {
            Column(Modifier.width(72.dp)) {
                Box(Modifier.height(40.dp))
                RowLabel("Chance", "0–100", bold = true)
                RowLabel("Activity", "Kp")
                RowLabel("Clouds", "% of sky")
                RowLabel("Sky", "sun & moon")
            }
            LazyRow(state = list) {
                items(cols, key = { it.key }) { c ->
                    when (c) {
                        is Col.One -> HourColumn(c.h, tz, selected = sel?.time == c.h.time, best = c.h.time == best, now = now) { picked = c.h.time }
                        is Col.Gap -> GapColumn(c.hours, tz, selected = c.hours.any { it.time == sel?.time }) { picked = c.hours.first().time }
                    }
                }
            }
        }
        if (sel != null) {
            val (title, text) = explainHour(sel, f, now)
            Text(
                buildAnnotatedString {
                    withStyle(SpanStyle(fontWeight = FontWeight.Bold)) { append(title) }
                    append("  ")
                    append(text)
                },
                fontSize = 13.sp,
                modifier = Modifier.fillMaxWidth().background(Color.White.copy(alpha = 0.05f), RoundedCornerShape(12.dp)).padding(12.dp),
            )
        }
        Text("Chance needs all three: activity, a clear sky and darkness. Tap an hour for details.", fontSize = 12.sp, color = Palette.ink3)
    }
}

@Composable
private fun RowLabel(title: String, sub: String, bold: Boolean = false) {
    Column(Modifier.height(40.dp), verticalArrangement = Arrangement.Center) {
        Text(title, fontSize = 12.sp, lineHeight = 14.sp, fontWeight = if (bold) FontWeight.Bold else FontWeight.Normal)
        Text(sub, fontSize = 9.sp, lineHeight = 11.sp, color = Palette.ink3)
    }
}

@Composable
private fun Cell(text: String, bg: Color, color: Color = Palette.ink, bold: Boolean = false) {
    Box(
        Modifier.padding(vertical = 1.dp).size(44.dp, 38.dp).background(bg, RoundedCornerShape(6.dp)),
        contentAlignment = Alignment.Center,
    ) {
        Text(text, fontSize = 11.sp, color = color, fontWeight = if (bold) FontWeight.Bold else FontWeight.Normal)
    }
}

private fun dayMark(t: Instant, tz: String?) = if (Fmt.hour(t, tz) == "00") Fmt.weekday(t, tz) else ""

@Composable
private fun colModifier(selected: Boolean, label: String, onClick: () -> Unit): Modifier {
    val shape = RoundedCornerShape(8.dp)
    return Modifier
        .width(46.dp)
        .background(if (selected) Color.White.copy(alpha = 0.08f) else Color.Transparent, shape)
        .border(1.dp, if (selected) Palette.aurora.copy(alpha = 0.6f) else Color.Transparent, shape)
        .clickable(role = Role.Button, onClick = onClick)
        .semantics(mergeDescendants = true) { contentDescription = label }
}

@Composable
private fun HourColumn(h: Hour, tz: String?, selected: Boolean, best: Boolean, now: Instant, onClick: () -> Unit) {
    val t = h.time.instant()
    Column(colModifier(selected, "${Fmt.time(t, tz)}: chance ${h.score} out of 100", onClick), horizontalAlignment = Alignment.CenterHorizontally) {
        Column(Modifier.height(40.dp), verticalArrangement = Arrangement.Center, horizontalAlignment = Alignment.CenterHorizontally) {
            Text(dayMark(t, tz), fontSize = 9.sp, lineHeight = 11.sp, color = Palette.ink3)
            Text(
                if (Fmt.isNow(t, now)) "Now" else Fmt.hour(t, tz),
                fontSize = 12.sp,
                fontWeight = if (best) FontWeight.Bold else FontWeight.Medium,
                color = if (best) Palette.aurora else Palette.ink,
            )
        }
        val s = h.score
        Cell(
            "$s",
            when {
                s >= 50 -> Palette.aurora.copy(alpha = 0.3f + s / 200f)
                s >= 25 -> Palette.amber.copy(alpha = 0.3f + s / 100f)
                else -> Color.Transparent
            },
            color = if (s >= 25) Palette.bg else Palette.ink3,
            bold = true,
        )
        Cell(Fmt.one(h.kp), Palette.auroraDeep.copy(alpha = (0.06 + h.activity * 0.4).toFloat()))
        Cell(h.cloudCover?.let { "$it%" } ?: "—", h.cloudCover?.let { Color(0xFFC8D4EB).copy(alpha = 0.03f + it / 100f * 0.26f) } ?: Color.Transparent)
        val w = skyWord(h)
        Cell(
            w,
            when (w) {
                "Day" -> Palette.amber.copy(alpha = 0.22f)
                "Dusk" -> Color(0xFF8CA0E6).copy(alpha = 0.16f)
                else -> Color(0xFF465AAA).copy(alpha = (0.06 + (1 - h.darkness) * 0.2).toFloat())
            },
        )
    }
}

@Composable
private fun GapColumn(hours: List<Hour>, tz: String?, selected: Boolean, onClick: () -> Unit) {
    val a = hours.first().time.instant()
    val b = hours.last().time.instant()
    Column(colModifier(selected, "Daylight ${Fmt.time(a, tz)} to ${Fmt.time(b, tz)}", onClick), horizontalAlignment = Alignment.CenterHorizontally) {
        Column(Modifier.height(40.dp), verticalArrangement = Arrangement.Center, horizontalAlignment = Alignment.CenterHorizontally) {
            Text(dayMark(a, tz), fontSize = 9.sp, color = Palette.ink3)
            Text("${Fmt.hour(a, tz)}–${Fmt.hour(b, tz)}", fontSize = 10.sp, fontWeight = FontWeight.Medium)
        }
        Cell("0", Color.Transparent, Palette.ink3)
        Cell("", Color.Transparent)
        Cell("", Color.Transparent)
        Cell("Day", Palette.amber.copy(alpha = 0.22f), Palette.ink3)
    }
}

/** One plain sentence on what decides this hour. */
fun explainHour(h: Hour, f: ForecastV1, now: Instant = Instant.now()): Pair<String, String> {
    val look = if (f.location.lat >= 0) "north" else "south"
    val t = h.time.instant()
    val title = if (Fmt.isNow(t, now)) "Now" else Fmt.time(t, f.location.timezone)
    if (h.darkness < 0.1) return title to "Still daylight. Too bright to see aurora."
    val reasons = mutableListOf<String>()
    h.cloudCover?.let { if (it >= 70) reasons += "$it% cloud covers the sky" }
    if (h.activity < 0.15) {
        val need = f.location.kpNeeded
        val needText = if (need > 9) "only an extreme storm reaches here" else "this place needs about Kp ${max(0.0, need).roundToInt()}"
        reasons += "activity is too weak to reach here (Kp ${Fmt.one(h.kp)}; $needText)"
    }
    if (h.darkness < 0.5) reasons += if (skyWord(h) == "Dusk") "it's still twilight" else "moonlight brightens the sky"
    val why = reasons.joinToString(", and ")
    val cap = why.replaceFirstChar { it.uppercase() }
    return when {
        h.score >= 50 -> title to "Good chance: dark, clear enough and active. Look $look, low on the horizon."
        h.score >= 25 -> title to "Possible. ${if (why.isEmpty()) "Borderline conditions." else "$cap."} Look $look."
        else -> title to if (why.isEmpty()) "Unlikely: conditions are weak." else "Unlikely: $why."
    }
}
