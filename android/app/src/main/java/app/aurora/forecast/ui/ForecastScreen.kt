package app.aurora.forecast.ui

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Cloud
import androidx.compose.material.icons.outlined.DarkMode
import androidx.compose.material.icons.automirrored.outlined.ShowChart
import androidx.compose.material.icons.outlined.WifiOff
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.aurora.forecast.data.AppViewModel
import app.aurora.forecast.data.ForecastV1
import app.aurora.forecast.data.instant
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import java.time.Instant
import java.time.ZoneId
import kotlin.math.ceil
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ForecastScreen(vm: AppViewModel, modifier: Modifier) {
    val scope = rememberCoroutineScope()
    var refreshing by remember { mutableStateOf(false) }
    // Re-render every minute so "Now" and "Updated … ago" stay true.
    var tick by remember { mutableStateOf(0) }
    LaunchedEffect(Unit) { while (true) { delay(60_000); tick++ } }

    PullToRefreshBox(
        isRefreshing = refreshing,
        onRefresh = { scope.launch { refreshing = true; vm.reload(); refreshing = false } },
        modifier = modifier.fillMaxSize(),
    ) {
        Column(
            Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 16.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            val place = vm.selected
            val f = vm.forecast?.takeIf { vm.forecastFor == place?.id }
            Header(place?.name ?: "Aurora", subtitle(f, vm.loading, tick))
            when {
                f != null -> {
                    vm.locateError?.let { Banner(it) }
                    Hero(f)
                    FactorTiles(f)
                    HourTable(f)
                    NightsCard(f)
                    LiveCard(f)
                    KpChartCard(f)
                    Text(f.attribution.joinToString(" · "), fontSize = 11.sp, color = Palette.ink3)
                    Spacer(Modifier.height(16.dp))
                }
                vm.forecastError != null -> ErrorState(vm.forecastError!!) { vm.retry() }
                else -> Column(Modifier.fillMaxWidth().heightIn(min = 320.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.Center) {
                    CircularProgressIndicator(color = Palette.aurora)
                    Spacer(Modifier.height(12.dp))
                    Text(if (vm.locating) "Finding your location…" else "Loading the forecast…", color = Palette.ink2)
                }
            }
        }
    }
}

private fun subtitle(f: ForecastV1?, loading: Boolean, @Suppress("UNUSED_PARAMETER") tick: Int): String {
    if (f == null) return if (loading) "Updating…" else ""
    var s = "Updated ${Fmt.ago(f.generatedAt.instant())}"
    val now = Instant.now()
    val there = Fmt.zone(f.location.timezone).rules.getOffset(now)
    if (there != ZoneId.systemDefault().rules.getOffset(now)) s += " · ${Fmt.time(now, f.location.timezone)} there"
    return s
}

@Composable
fun Header(title: String, sub: String) {
    Column(Modifier.fillMaxWidth().padding(top = 12.dp, bottom = 2.dp)) {
        Text(title, fontSize = 22.sp, fontWeight = FontWeight.SemiBold)
        if (sub.isNotEmpty()) Text(sub, fontSize = 12.sp, color = Palette.ink3)
    }
}

@Composable
fun Banner(text: String) {
    Text(
        text, fontSize = 13.sp,
        modifier = Modifier.fillMaxWidth().background(Palette.amber.copy(alpha = 0.12f), RoundedCornerShape(14.dp)).padding(12.dp),
    )
}

@Composable
fun ErrorState(text: String, retry: () -> Unit) {
    Column(Modifier.fillMaxWidth().heightIn(min = 320.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.Center) {
        Icon(Icons.Outlined.WifiOff, null, tint = Palette.ink3, modifier = Modifier.size(40.dp))
        Spacer(Modifier.height(12.dp))
        Text(text, color = Palette.ink2, textAlign = TextAlign.Center)
        Spacer(Modifier.height(12.dp))
        OutlinedButton(onClick = retry) { Text("Try again") }
    }
}

@Composable
private fun Hero(f: ForecastV1) {
    val v = f.verdict
    val color = Palette.level(v.level)
    val shape = RoundedCornerShape(24.dp)
    Column(
        Modifier
            .fillMaxWidth()
            .background(Brush.verticalGradient(listOf(Palette.bg, Color(0xFF0F1429))), shape)
            .background(Brush.radialGradient(listOf(color.copy(alpha = 0.1f + 0.35f * v.score / 100f), Color.Transparent), center = Offset(700f, 0f), radius = 900f), shape)
            .border(1.dp, Palette.line, shape)
            .padding(20.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.size(8.dp).background(color, CircleShape))
            Spacer(Modifier.width(6.dp))
            Text(Fmt.level(v.level).uppercase(), color = color, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
        }
        Text(v.headline, fontSize = 32.sp, fontFamily = FontFamily.Serif, lineHeight = 36.sp)
        Text(v.detail, color = Palette.ink2)
        Row(verticalAlignment = Alignment.CenterVertically) {
            Row(Modifier.semantics { contentDescription = "Score ${v.score} out of 100" }, verticalAlignment = Alignment.Bottom) {
                Text("${v.score}", fontSize = 44.sp, fontWeight = FontWeight.SemiBold)
                Spacer(Modifier.width(6.dp))
                Text("out of\n100", fontSize = 11.sp, color = Palette.ink3, modifier = Modifier.padding(bottom = 8.dp))
            }
            Spacer(Modifier.width(14.dp))
            if (v.bestStart != null && v.bestEnd != null) {
                Row(
                    Modifier.background(Color.White.copy(alpha = 0.08f), CircleShape).padding(horizontal = 12.dp, vertical = 8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Icon(Icons.Outlined.DarkMode, null, Modifier.size(16.dp))
                    Spacer(Modifier.width(6.dp))
                    Text("${Fmt.time(v.bestStart.instant(), f.location.timezone)} – ${Fmt.time(v.bestEnd.instant(), f.location.timezone)}", fontWeight = FontWeight.Medium)
                }
            }
        }
    }
}

@Composable
private fun FactorTiles(f: ForecastV1) {
    val a = f.factors.activity
    val need = f.location.kpNeeded
    val outOfReach = a.level == "quiet" && (need > 9 || need - (a.kp ?: 0.0) >= 2)
    val weak = f.verdict.limitingFactor
    val dark = f.factors.darkness
    val darkText = dark.darkFrom?.instant()?.let { if (!it.isAfter(Instant.now())) "Dark now" else "From ${Fmt.time(it, f.location.timezone)}" } ?: Fmt.sky(dark.sky)
    var kpLine = a.kp?.let { "Kp ${it.roundToInt()} tonight" } ?: "Kp —"
    if (need > (a.kp ?: 0.0) + 0.5) kpLine += " · needs ${if (need > 9) "9+" else ceil(need).toInt().toString()}"
    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        Tile(Icons.AutoMirrored.Outlined.ShowChart, "Activity", if (outOfReach) "Out of reach" else Fmt.activity(a.level), kpLine, weak == "activity")
        Tile(Icons.Outlined.Cloud, "Sky", Fmt.cloud(f.factors.clouds.cloudCover), f.factors.clouds.cloudCover?.let { "$it% cloud" } ?: "No cloud data", weak == "clouds")
        Tile(Icons.Outlined.DarkMode, "Darkness", darkText, "Moon ${(dark.moonIllumination * 100).roundToInt()}%", weak == "darkness")
    }
}

@Composable
private fun androidx.compose.foundation.layout.RowScope.Tile(icon: ImageVector, key: String, value: String, sub: String, weak: Boolean) {
    val shape = RoundedCornerShape(16.dp)
    Column(
        Modifier.weight(1f).heightIn(min = 118.dp)
            .background(Palette.card, shape)
            .border(1.dp, if (weak) Palette.amber.copy(alpha = 0.5f) else Palette.line, shape)
            .padding(12.dp),
        verticalArrangement = Arrangement.spacedBy(3.dp),
    ) {
        Icon(icon, null, tint = if (weak) Palette.amber else Palette.aurora, modifier = Modifier.size(20.dp))
        Text(key, fontSize = 11.sp, color = Palette.ink3)
        Text(value, fontSize = 14.sp, fontWeight = FontWeight.SemiBold, maxLines = 2)
        Text(sub, fontSize = 11.sp, color = Palette.ink2, maxLines = 2)
    }
}

@Composable
private fun NightsCard(f: ForecastV1) {
    val tz = f.location.timezone
    Card("Next three nights") {
        if (f.nights.isEmpty()) Text("No dark hours in the next three days at this location.", color = Palette.ink2)
        f.nights.forEachIndexed { i, n ->
            val (title, sub) = Fmt.nightLabel(n.start.instant(), n.end.instant(), tz, i)
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.width(92.dp)) {
                    Text(title, fontWeight = FontWeight.SemiBold, fontSize = 14.sp)
                    Text(sub, fontSize = 11.sp, color = Palette.ink3)
                }
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Box(Modifier.fillMaxWidth().height(6.dp).background(Color.White.copy(alpha = 0.08f), CircleShape)) {
                        Box(Modifier.fillMaxWidth(max(0.03f, n.score / 100f)).fillMaxHeight().background(Palette.score(n.score), CircleShape))
                    }
                    Text(
                        listOf(
                            n.bestTime?.let { "Best ${Fmt.time(it.instant(), tz)}" } ?: "No good window",
                            "Kp ${n.kpMax?.roundToInt() ?: "—"}",
                            "☁ ${n.cloudCover?.let { "$it%" } ?: "—"}",
                        ).joinToString("   "),
                        fontSize = 11.sp, color = Palette.ink2,
                    )
                }
                Spacer(Modifier.width(10.dp))
                Text(
                    "${n.score}", fontWeight = FontWeight.Bold, fontSize = 14.sp, textAlign = TextAlign.Center,
                    modifier = Modifier.widthIn(min = 38.dp).background(Palette.level(n.level).copy(alpha = 0.18f), CircleShape).padding(vertical = 4.dp, horizontal = 6.dp),
                )
            }
        }
    }
}

@Composable
private fun LiveCard(f: ForecastV1) {
    val sw = f.live.solarWind
    val bz = sw?.bzAvg30m ?: sw?.bz
    val south = (bz ?: 0.0) < 0
    val note = when {
        sw == null -> "Solar wind data is unavailable right now."
        bz != null && bz <= -5 -> "Bz is pointing south — activity is likely to rise in about ${(sw.arrivalMinutes ?: 45.0).toInt()} minutes."
        bz != null && bz < 0 -> "Bz is slightly south — conditions are mildly favourable."
        else -> "Bz is pointing north — the solar wind isn't coupling well right now."
    }
    Card("Right now", Fmt.kpNeededShort(f.location.kpNeeded)) {
        Row {
            Metric("Kp index", Fmt.one(f.live.kp), "Global activity")
            Metric("Bz", Fmt.one(bz), "nT · ${if (south) "south" else "north"}", if (south) Palette.aurora else null)
            Metric("Wind", sw?.speed?.roundToInt()?.toString() ?: "—", "km/s")
        }
        Text(note, fontSize = 13.sp, color = Palette.ink2)
    }
}

@Composable
private fun androidx.compose.foundation.layout.RowScope.Metric(label: String, value: String, sub: String, color: Color? = null) {
    Column(Modifier.weight(1f)) {
        Text(label, fontSize = 11.sp, color = Palette.ink3)
        Text(value, fontSize = 22.sp, fontWeight = FontWeight.SemiBold, color = color ?: Palette.ink)
        Text(sub, fontSize = 11.sp, color = Palette.ink3)
    }
}

@Composable
private fun KpChartCard(f: ForecastV1) {
    val pts = f.live.kpTimeline
    if (pts.isEmpty()) return
    val first = pts.first().time.instant().toEpochMilli()
    val last = pts.last().time.instant().toEpochMilli() + 3 * 3_600_000
    val span = (last - first).toFloat()
    val need = f.location.kpNeeded
    Card("Kp forecast", "NOAA, 3-hourly") {
        Canvas(Modifier.fillMaxWidth().height(130.dp).semantics { contentDescription = "Kp forecast chart" }) {
            val w = size.width
            val h = size.height
            fun x(t: Long) = (t - first) / span * w
            fun y(kp: Double) = h - (min(9.0, max(0.0, kp)) / 9.0).toFloat() * h
            for (g in listOf(3.0, 6.0, 9.0)) drawLine(Color.White.copy(alpha = 0.07f), Offset(0f, y(g)), Offset(w, y(g)), 1f)
            for (p in pts) {
                val t = p.time.instant().toEpochMilli()
                val x0 = x(t) + 2
                val x1 = x(t + 3 * 3_600_000) - 2
                val c = when {
                    p.kp >= 7 -> Palette.violet
                    p.kp >= 5 -> Palette.aurora
                    p.kp >= 4 -> Palette.auroraDeep
                    else -> Palette.slate.copy(alpha = 0.5f)
                }
                val top = y(max(0.15, p.kp))
                drawRoundRect(if (p.kind == "predicted") c.copy(alpha = c.alpha * 0.65f) else c, Offset(x0, top), Size(max(1f, x1 - x0), h - top), CornerRadius(4f))
            }
            if (need <= 9) drawLine(Palette.amber, Offset(0f, y(max(0.0, need))), Offset(w, y(max(0.0, need))), 2f, pathEffect = PathEffect.dashPathEffect(floatArrayOf(10f, 10f)))
            val nx = x(System.currentTimeMillis())
            drawLine(Color.White.copy(alpha = 0.6f), Offset(nx, 0f), Offset(nx, h), 2f)
        }
        Text("Kp measures global aurora activity from 0 to 9. ${Fmt.kpNeededLabel(need)} (dashed line). The white line is now.", fontSize = 12.sp, color = Palette.ink3)
    }
}
