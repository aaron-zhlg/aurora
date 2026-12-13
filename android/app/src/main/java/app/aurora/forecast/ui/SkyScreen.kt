package app.aurora.forecast.ui

import android.graphics.Bitmap
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.aurora.forecast.data.AppViewModel
import app.aurora.forecast.data.instant
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.withContext
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

@Composable
fun SkyScreen(vm: AppViewModel, modifier: Modifier) {
    LaunchedEffect(Unit) { vm.loadGrids() }
    val place = vm.selected
    Column(
        modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        Header("Sky", vm.ovationTime?.let { "NOAA OVATION · ${Fmt.time(it.instant(), null)}" } ?: "")
        Card("Aurora oval") {
            Globe(vm.ovation, if (vm.showClouds) vm.clouds else null, place?.lat ?: 65.0, place?.lon ?: 0.0)
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text("Low", fontSize = 11.sp, color = Palette.ink3)
                Spacer(Modifier.width(6.dp))
                Box(
                    Modifier.width(90.dp).height(6.dp).background(
                        Brush.horizontalGradient(listOf(Palette.auroraDeep, Palette.aurora, Palette.violet, Color(0xFFFF7AB8))),
                        CircleShape,
                    ),
                )
                Spacer(Modifier.width(6.dp))
                Text("High", fontSize = 11.sp, color = Palette.ink3)
                Spacer(Modifier.weight(1f))
                OutlinedButton(onClick = vm::toggleClouds) { Text(if (vm.showClouds) "Clouds on" else "Clouds off", fontSize = 12.sp) }
            }
            var caption = "Where the aurora is likely right now, from NOAA's OVATION model. Drag to rotate."
            val ct = vm.cloudsTime
            if (vm.showClouds && ct != null) {
                caption += " Clouds: NOAA GFS for ${Fmt.time(ct.instant(), null)}, a coarse global view (~100 km). Your forecast uses MET Norway's finer local data, so the two can differ."
            }
            Text(caption, fontSize = 12.sp, color = Palette.ink3)
        }
        vm.forecast?.let { f ->
            Card("Tonight here", Fmt.kpNeededShort(f.location.kpNeeded)) {
                Text(f.verdict.headline, fontSize = 20.sp)
                Text("Kp now ${Fmt.one(f.live.kp)}. The dot is ${place?.name ?: "your place"}.", fontSize = 13.sp, color = Palette.ink2)
            }
        }
        Spacer(Modifier.height(16.dp))
    }
}

@Composable
private fun Globe(aurora: ByteArray?, clouds: ByteArray?, lat: Double, lon: Double) {
    val context = LocalContext.current
    val mask by produceState<ByteArray?>(null) { value = withContext(Dispatchers.Default) { GlobeScene.mask(context) } }
    val softAurora by produceState<FloatArray?>(null, aurora) { value = aurora?.let { withContext(Dispatchers.Default) { GlobeScene.soften(it, 2) } } }
    val softClouds by produceState<FloatArray?>(null, clouds) { value = clouds?.let { withContext(Dispatchers.Default) { GlobeScene.soften(it, 1) } } }

    // Look from above the nearer pole, so the place and its oval are both in view.
    val tilt = if (lat >= 0) min(75.0, max(lat + 15, 45.0)) else max(-75.0, min(lat - 15, -45.0))
    var center by remember(lat, lon) { mutableStateOf(tilt to lon) }
    var dragging by remember { mutableStateOf(false) }
    var image by remember { mutableStateOf<Bitmap?>(null) }

    BoxWithConstraints(
        Modifier.fillMaxWidth().aspectRatio(1f).semantics { contentDescription = "Globe showing the aurora oval" },
        contentAlignment = Alignment.Center,
    ) {
        val sidePx = with(LocalDensity.current) { maxWidth.toPx() }
        val full = min(720, max(240, sidePx.roundToInt()))
        // Re-render whenever the inputs change; a newer request cancels an older one.
        LaunchedEffect(mask, softAurora, softClouds, clouds == null, full) {
            val m = mask ?: return@LaunchedEffect
            snapshotFlow { Triple(center, dragging, Unit) }.collectLatest { (c, d, _) ->
                val scene = GlobeScene(softAurora, if (clouds == null) null else softClouds, GlobeScene.sunVector())
                image = withContext(Dispatchers.Default) { scene.render(m, if (d) 220 else full, c.first, c.second) }
            }
        }
        Canvas(Modifier.fillMaxSize()) {
            drawCircle(
                Brush.radialGradient(
                    0.9f to Color(0x386EAAFF), 1f to Color.Transparent,
                    center = this.center, radius = size.minDimension * 0.545f,
                ),
                radius = size.minDimension * 0.545f,
            )
        }
        val img = image
        if (img != null) {
            Image(
                img.asImageBitmap(), null,
                Modifier.fillMaxSize().pointerInput(sidePx) {
                    detectDragGestures(
                        onDragStart = { dragging = true },
                        onDragEnd = { dragging = false },
                        onDragCancel = { dragging = false },
                    ) { change, drag ->
                        change.consume()
                        val k = 180.0 / sidePx
                        val (la, lo) = center
                        var nl = lo - drag.x * k
                        if (nl > 180) nl -= 360
                        if (nl < -180) nl += 360
                        center = (la + drag.y * k).coerceIn(-89.0, 89.0) to nl
                    }
                },
            )
        } else {
            CircularProgressIndicator(color = Palette.aurora)
        }
        GlobeScene.project(lat, lon, center.first, center.second)?.let { (x, y) ->
            val half = sidePx / 2
            val dot = with(LocalDensity.current) { 4.dp.toPx() }
            Box(
                Modifier
                    .align(Alignment.TopStart)
                    .offset { IntOffset((half + x * half - dot).roundToInt(), (half - y * half - dot).roundToInt()) }
                    .size(8.dp)
                    .shadow(4.dp, CircleShape)
                    .background(Color.White, CircleShape),
            )
        }
    }
}
