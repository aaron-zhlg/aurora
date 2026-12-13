package app.aurora.forecast

import android.Manifest
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.activity.viewModels
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.AutoAwesome
import androidx.compose.material.icons.filled.Place
import androidx.compose.material.icons.filled.Public
import androidx.compose.material3.Icon
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.NavigationBarItemDefaults
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.lifecycle.compose.LifecycleResumeEffect
import app.aurora.forecast.data.AppViewModel
import app.aurora.forecast.ui.AuroraTheme
import app.aurora.forecast.ui.ForecastScreen
import app.aurora.forecast.ui.Palette
import app.aurora.forecast.ui.PlacesScreen
import app.aurora.forecast.ui.SkyScreen

class MainActivity : ComponentActivity() {
    private val vm: AppViewModel by viewModels()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        setContent {
            AuroraTheme {
                // `--es tab sky` on launch opens a tab (used by the CI screenshots).
                var tab by rememberSaveable {
                    mutableStateOf(when (intent.getStringExtra("tab")) { "sky" -> 1; "places" -> 2; else -> 0 })
                }
                val firstAsk = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { vm.onPermissionAnswer(it) }
                LaunchedEffect(Unit) {
                    val ask = vm.shouldAskLocation
                    vm.start()
                    if (ask) {
                        if (vm.locator.hasPermission()) vm.onPermissionAnswer(true)
                        else firstAsk.launch(Manifest.permission.ACCESS_COARSE_LOCATION)
                    }
                }
                LifecycleResumeEffect(Unit) {
                    vm.refreshIfStale()
                    onPauseOrDispose {}
                }
                Scaffold(
                    containerColor = Palette.bg,
                    bottomBar = {
                        NavigationBar(containerColor = Palette.bg) {
                            val colors = NavigationBarItemDefaults.colors(indicatorColor = Palette.aurora.copy(alpha = 0.16f), selectedIconColor = Palette.aurora, selectedTextColor = Palette.aurora)
                            NavigationBarItem(tab == 0, { tab = 0 }, { Icon(Icons.Filled.AutoAwesome, null) }, label = { Text("Forecast") }, colors = colors)
                            NavigationBarItem(tab == 1, { tab = 1 }, { Icon(Icons.Filled.Public, null) }, label = { Text("Sky") }, colors = colors)
                            NavigationBarItem(tab == 2, { tab = 2 }, { Icon(Icons.Filled.Place, null) }, label = { Text("Places") }, colors = colors)
                        }
                    },
                ) { pad ->
                    val m = Modifier.padding(pad)
                    when (tab) {
                        0 -> ForecastScreen(vm, m)
                        1 -> SkyScreen(vm, m)
                        else -> PlacesScreen(vm, m, onPick = { tab = 0 })
                    }
                }
            }
        }
    }
}
