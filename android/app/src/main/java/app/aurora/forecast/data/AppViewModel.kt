package app.aurora.forecast.data

import android.app.Application
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.async
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull

class AppViewModel(app: Application) : AndroidViewModel(app) {
    private val store = PlaceStore(app)
    val locator = Locator(app)

    var places by mutableStateOf(store.load())
        private set
    var selectedId by mutableStateOf(store.selectedId)
        private set

    var forecast by mutableStateOf<ForecastV1?>(null)
        private set
    var forecastFor by mutableStateOf<String?>(null)
        private set
    var forecastError by mutableStateOf<String?>(null)
        private set
    var loading by mutableStateOf(false)
        private set
    private var loadedAt = 0L

    val summaries = mutableStateMapOf<String, PlaceSummary>()

    var ovation by mutableStateOf<ByteArray?>(null)
        private set
    var ovationTime by mutableStateOf<String?>(null)
        private set
    var clouds by mutableStateOf<ByteArray?>(null)
        private set
    var cloudsTime by mutableStateOf<String?>(null)
        private set
    private var gridsAt = 0L

    var showClouds by mutableStateOf(store.showClouds)
        private set

    var locating by mutableStateOf(false)
        private set
    var locateError by mutableStateOf<String?>(null)

    private var userPicked = false
    private var started = false
    private var booting = true
    private val permissionAnswer = CompletableDeferred<Boolean>()

    val selected: Place? get() = places.firstOrNull { it.id == selectedId } ?: places.firstOrNull()
    val currentPlace: Place? get() = places.firstOrNull { it.current }

    /** First launch asks for location once; the UI shows the system prompt. */
    val shouldAskLocation: Boolean get() = !store.locationAsked && currentPlace == null

    fun onPermissionAnswer(granted: Boolean) {
        permissionAnswer.complete(granted)
    }

    fun start() {
        if (started) return
        started = true
        viewModelScope.launch {
            if (shouldAskLocation) {
                locating = true
                // Wait briefly for the position so the first forecast is for where the
                // user is, but never more than a few seconds past the prompt.
                val job = async {
                    val granted = permissionAnswer.await()
                    store.locationAsked = true
                    val p = if (granted) runCatching { locator.locate() }.getOrNull() else null
                    locating = false
                    p
                }
                val early = withTimeoutOrNull(4_000) { job.await() }
                if (early != null) adoptCurrent(early, select = true)
                else viewModelScope.launch {
                    job.await()?.let { adoptCurrent(it, select = !userPicked) }
                }
            } else if (currentPlace != null && locator.hasPermission()) {
                runCatching { locator.locate() }.getOrNull()?.let { adoptCurrent(it, select = false) }
            }
            booting = false
            reload()
        }
    }

    fun refreshIfStale() {
        if (!started || System.currentTimeMillis() - loadedAt < 120_000) return
        viewModelScope.launch { reload() }
    }

    suspend fun reload() {
        loadForecast()
        loadSummaries()
    }

    fun refresh() = viewModelScope.launch { reload() }

    suspend fun loadForecast() {
        val p = selected ?: return
        loading = true
        try {
            val f = Api.forecast(p.lat, p.lon)
            if (selected?.id != p.id) return
            forecast = f
            forecastFor = p.id
            forecastError = null
            loadedAt = System.currentTimeMillis()
        } catch (e: Exception) {
            if (selected?.id == p.id) forecastError = e.message ?: "The forecast couldn't be loaded."
        } finally {
            loading = false
        }
    }

    fun retry() = viewModelScope.launch { loadForecast() }

    suspend fun loadSummaries() {
        val list = runCatching { Api.places(places.map { it.lat to it.lon }) }.getOrNull() ?: return
        summaries.clear()
        list.forEach { summaries[Place.keyOf(it.lat, it.lon)] = it }
    }

    fun summary(p: Place): PlaceSummary? = summaries[p.key]

    fun loadGrids(force: Boolean = false) = viewModelScope.launch {
        if (!force && System.currentTimeMillis() - gridsAt < 600_000) return@launch
        val o = async { runCatching { Api.ovation() }.getOrNull() }
        val c = async { runCatching { Api.clouds() }.getOrNull() }
        o.await()?.let { g -> g.bytes()?.let { ovation = it; ovationTime = g.forecastTime } }
        c.await()?.let { g -> g.bytes()?.let { clouds = it; cloudsTime = g.validTime } }
        if (ovation != null) gridsAt = System.currentTimeMillis()
    }

    fun toggleClouds() {
        showClouds = !showClouds
        store.showClouds = showClouds
    }

    fun select(p: Place) {
        userPicked = true
        selectedId = p.id
        store.selectedId = p.id
        if (forecastFor != p.id) forecast = null
        viewModelScope.launch { loadForecast() }
    }

    fun add(p: Place) {
        places.firstOrNull { it.key == p.key }?.let { select(it); return }
        places = places + p
        store.save(places)
        select(p)
        viewModelScope.launch { loadSummaries() }
    }

    fun remove(p: Place) {
        places = places.filter { it.id != p.id }
        store.save(places)
        if (selectedId == p.id) {
            selectedId = places.firstOrNull()?.id
            store.selectedId = selectedId
            forecast = null
            viewModelScope.launch { loadForecast() }
        }
    }

    /** "Use my location", after the UI has the permission answer. */
    fun useMyLocation(granted: Boolean, onDone: () -> Unit = {}) {
        store.locationAsked = true
        if (!granted) {
            locateError = "Location is off for Aurora. Allow it in Settings, or search for a city."
            return
        }
        viewModelScope.launch {
            locating = true
            locateError = null
            try {
                adoptCurrent(locator.locate(), select = true)
                userPicked = true
                onDone()
            } catch (e: Exception) {
                locateError = e.message
            } finally {
                locating = false
            }
        }
    }

    private fun adoptCurrent(p: Place, select: Boolean) {
        places = listOf(p) + places.filter { !it.current }
        store.save(places)
        if (select) {
            selectedId = p.id
            store.selectedId = p.id
        }
        if (selectedId == p.id && !booting) {
            forecast = null
            viewModelScope.launch { reload() }
        }
    }
}
