package app.aurora.forecast.ui

import android.Manifest
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.MyLocation
import androidx.compose.material.icons.filled.NearMe
import androidx.compose.material.icons.filled.Search
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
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
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.aurora.forecast.data.AppViewModel
import app.aurora.forecast.data.Geocoding
import app.aurora.forecast.data.Place
import app.aurora.forecast.data.PlaceSummary
import app.aurora.forecast.data.instant
import kotlinx.coroutines.delay

@OptIn(ExperimentalFoundationApi::class)
@Composable
fun PlacesScreen(vm: AppViewModel, modifier: Modifier, onPick: () -> Unit) {
    var query by remember { mutableStateOf("") }
    var results by remember { mutableStateOf<List<Place>>(emptyList()) }
    var searching by remember { mutableStateOf(false) }
    var searchError by remember { mutableStateOf<String?>(null) }
    val askLocation = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        vm.useMyLocation(granted, onDone = onPick)
    }

    LaunchedEffect(query) {
        val q = query.trim()
        if (q.length < 2) { results = emptyList(); searchError = null; return@LaunchedEffect }
        delay(300)
        searching = true
        try {
            results = Geocoding.search(q)
            searchError = null
        } catch (e: Exception) {
            if (e is kotlinx.coroutines.CancellationException) throw e
            searchError = "Search isn't reachable right now."
        } finally {
            searching = false
        }
    }

    Column(modifier.fillMaxSize().padding(horizontal = 16.dp)) {
        Header("Places", "Scores are for tonight")
        OutlinedTextField(
            value = query,
            onValueChange = { query = it },
            modifier = Modifier.fillMaxWidth().padding(vertical = 8.dp),
            placeholder = { Text("Search any city") },
            leadingIcon = { Icon(Icons.Filled.Search, null) },
            trailingIcon = { if (query.isNotEmpty()) IconButton(onClick = { query = "" }) { Icon(Icons.Filled.Close, "Clear search") } },
            singleLine = true,
            shape = RoundedCornerShape(14.dp),
            colors = OutlinedTextFieldDefaults.colors(unfocusedBorderColor = Palette.line, focusedBorderColor = Palette.aurora.copy(alpha = 0.6f)),
        )
        LazyColumn(Modifier.fillMaxSize(), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            if (query.trim().isNotEmpty()) {
                if (searching && results.isEmpty()) item { Box(Modifier.fillMaxWidth().padding(16.dp), contentAlignment = Alignment.Center) { CircularProgressIndicator(Modifier.size(24.dp)) } }
                searchError?.let { e -> item { Text(e, color = Palette.ink2, modifier = Modifier.padding(12.dp)) } }
                if (!searching && results.isEmpty() && searchError == null && query.trim().length >= 2) {
                    item { Text("No places match “${query.trim()}”.", color = Palette.ink2, modifier = Modifier.padding(12.dp)) }
                }
                items(results, key = { it.id }) { p ->
                    Column(
                        Modifier.fillMaxWidth().clickable { vm.add(p); query = ""; onPick() }.padding(vertical = 12.dp, horizontal = 4.dp),
                    ) {
                        Text(p.name, fontSize = 16.sp)
                        if (p.region.isNotEmpty()) Text(p.region, fontSize = 12.sp, color = Palette.ink3)
                    }
                }
            } else {
                if (vm.currentPlace == null) {
                    item {
                        Row(
                            Modifier.fillMaxWidth().clickable {
                                if (vm.locator.hasPermission()) vm.useMyLocation(true, onDone = onPick)
                                else askLocation.launch(Manifest.permission.ACCESS_COARSE_LOCATION)
                            }.padding(vertical = 14.dp, horizontal = 4.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Icon(Icons.Filled.MyLocation, null, tint = Palette.aurora)
                            Spacer(Modifier.width(12.dp))
                            Text("Use my location", color = Palette.aurora, modifier = Modifier.weight(1f))
                            if (vm.locating) CircularProgressIndicator(Modifier.size(20.dp), strokeWidth = 2.dp)
                        }
                    }
                    vm.locateError?.let { e -> item { Text(e, fontSize = 13.sp, color = Palette.amber, modifier = Modifier.padding(horizontal = 4.dp, vertical = 4.dp)) } }
                }
                // A saved city at the current location is shown once, as the current location.
                val here = vm.currentPlace?.key
                val sorted = vm.places.filter { it.current || it.key != here }.sortedWith(
                    compareByDescending<Place> { it.current }.thenByDescending { vm.summary(it)?.score ?: -1 },
                )
                items(sorted, key = { it.id }) { p ->
                    PlaceRow(p, vm.summary(p), selected = vm.selected?.id == p.id, onClick = { vm.select(p); onPick() }, onRemove = { vm.remove(p) })
                }
            }
        }
    }
}

@Composable
private fun PlaceRow(p: Place, s: PlaceSummary?, selected: Boolean, onClick: () -> Unit, onRemove: () -> Unit) {
    Row(
        Modifier.fillMaxWidth()
            .background(if (selected) Color.White.copy(alpha = 0.05f) else Color.Transparent, RoundedCornerShape(12.dp))
            .clickable(role = Role.Button, onClick = onClick)
            .semantics { this.selected = selected }
            .padding(vertical = 10.dp, horizontal = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(Modifier.width(3.dp).height(34.dp).background(if (selected) Palette.aurora else Color.Transparent, RoundedCornerShape(2.dp)))
        Spacer(Modifier.width(10.dp))
        Column(Modifier.weight(1f)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                if (p.current) {
                    Icon(Icons.Filled.NearMe, "Current location", tint = Palette.aurora, modifier = Modifier.size(14.dp))
                    Spacer(Modifier.width(4.dp))
                }
                Text(p.name, fontSize = 16.sp, fontWeight = FontWeight.Medium, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            Text(subtitle(p, s), fontSize = 12.sp, color = Palette.ink3, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        if (s != null) {
            Text(
                "${s.score}", fontWeight = FontWeight.Bold, color = Palette.level(s.level), textAlign = TextAlign.Center,
                modifier = Modifier.widthIn(min = 40.dp).background(Palette.level(s.level).copy(alpha = 0.2f), CircleShape).padding(vertical = 4.dp, horizontal = 6.dp),
            )
        } else {
            Text("—", color = Palette.ink3)
        }
        IconButton(onClick = onRemove) { Icon(Icons.Filled.Close, "Remove ${p.name}", tint = Palette.ink3, modifier = Modifier.size(18.dp)) }
    }
}

private fun subtitle(p: Place, s: PlaceSummary?): String {
    if (s == null) return p.region.ifEmpty { if (p.current) "My location" else "" }
    val parts = mutableListOf<String>()
    val best = s.bestStart
    if (best != null && (s.level == "go" || s.level == "maybe")) parts += "Best ${Fmt.time(best.instant(), s.timezone)}" else parts += Fmt.level(s.level)
    s.cloudCover?.let { parts += "$it% cloud" }
    if (p.region.isNotEmpty()) parts += p.region
    return parts.joinToString(" · ")
}
