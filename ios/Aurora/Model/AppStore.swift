import Foundation
import Observation

@MainActor
@Observable
final class AppStore {
    var places: [Place] = PlaceStore.load()
    var selectedId: String? = PlaceStore.selectedId

    var forecast: ForecastV1?
    var forecastFor: String?
    var forecastError: String?
    var loading = false
    var loadedAt: Date?

    var summaries: [String: PlaceSummaryV1] = [:]

    var ovation: [UInt8]?
    var ovationTime: Date?
    var clouds: [UInt8]?
    var cloudsTime: Date?
    var gridsLoadedAt: Date?

    var locating = false
    var locateError: String?

    private let locator = Locator()
    private var userPicked = false
    private var started = false
    private var booting = true

    var selected: Place? {
        places.first { $0.id == selectedId } ?? places.first
    }

    var currentPlace: Place? { places.first { $0.current } }

    // MARK: Start-up

    func start() async {
        guard !started else { return }
        started = true
        let ask = !PlaceStore.locationAsked && currentPlace == nil
        if ask {
            // First launch: wait briefly for the position so the first forecast is
            // for where the user is, but never more than 4 s.
            locating = true
            let task = Task { try await locator.locate() }
            let early = await Self.first(task, within: 4)
            if let p = early {
                adoptCurrent(p, select: true)
                locating = false
                PlaceStore.locationAsked = true
            } else {
                Task {
                    let late = try? await task.value
                    PlaceStore.locationAsked = true
                    locating = false
                    if let late { adoptCurrent(late, select: !userPicked) }
                }
            }
        } else if currentPlace != nil, locator.authorized {
            if let p = try? await locator.locate() { adoptCurrent(p, select: false) }
        }
        booting = false
        await reload()
    }

    /// The task's result if it arrives within `seconds`, else nil (the task keeps running).
    private static func first(_ task: Task<Place, Error>, within seconds: Double) async -> Place? {
        final class Once { var done = false }
        let once = Once()
        return await withCheckedContinuation { (cont: CheckedContinuation<Place?, Never>) in
            Task { @MainActor in
                let v = try? await task.value
                if !once.done { once.done = true; cont.resume(returning: v) }
            }
            Task { @MainActor in
                try? await Task.sleep(for: .seconds(seconds))
                if !once.done { once.done = true; cont.resume(returning: nil) }
            }
        }
    }

    func refreshIfStale() async {
        guard started else { return }
        if let t = loadedAt, Date().timeIntervalSince(t) < 120 { return }
        await reload()
    }

    func reload() async {
        await loadForecast()
        await loadSummaries()
    }

    // MARK: Forecast

    func loadForecast() async {
        guard let p = selected else { return }
        loading = true
        defer { loading = false }
        do {
            let f = try await API.forecast(lat: p.lat, lon: p.lon)
            guard selected?.id == p.id else { return }
            forecast = f
            forecastFor = p.id
            forecastError = nil
            loadedAt = Date()
        } catch {
            if selected?.id == p.id { forecastError = error.localizedDescription }
        }
    }

    func loadSummaries() async {
        let coords = places.map { ($0.lat, $0.lon) }
        guard let list = try? await API.places(coords) else { return }
        var out: [String: PlaceSummaryV1] = [:]
        for s in list { out[Place.key(s.lat, s.lon)] = s }
        summaries = out
    }

    func summary(for p: Place) -> PlaceSummaryV1? { summaries[Place.key(p.lat, p.lon)] }

    func loadGrids(force: Bool = false) async {
        if !force, let t = gridsLoadedAt, Date().timeIntervalSince(t) < 600 { return }
        async let o = try? API.ovation()
        async let c = try? API.clouds()
        let (ov, cl) = await (o, c)
        if let ov, let b = ov.bytes { ovation = b; ovationTime = ov.forecastTime }
        if let cl, let b = cl.bytes { clouds = b; cloudsTime = cl.validTime }
        if ovation != nil { gridsLoadedAt = Date() }
    }

    // MARK: Places

    func select(_ p: Place) {
        userPicked = true
        selectedId = p.id
        PlaceStore.selectedId = p.id
        if forecastFor != p.id { forecast = nil }
        Task { await loadForecast() }
    }

    func add(_ p: Place) {
        if let existing = places.first(where: { Place.key($0.lat, $0.lon) == Place.key(p.lat, p.lon) }) {
            select(existing)
            return
        }
        places.append(p)
        PlaceStore.save(places)
        select(p)
        Task { await loadSummaries() }
    }

    func remove(_ p: Place) {
        places.removeAll { $0.id == p.id }
        PlaceStore.save(places)
        if selectedId == p.id {
            selectedId = places.first?.id
            PlaceStore.selectedId = selectedId
            forecast = nil
            Task { await loadForecast() }
        }
    }

    func useMyLocation() async {
        locating = true
        locateError = nil
        defer { locating = false }
        do {
            let p = try await locator.locate()
            PlaceStore.locationAsked = true
            adoptCurrent(p, select: true)
            userPicked = true
        } catch {
            locateError = error.localizedDescription
        }
    }

    private func adoptCurrent(_ p: Place, select: Bool) {
        places.removeAll { $0.current }
        places.insert(p, at: 0)
        PlaceStore.save(places)
        if select {
            selectedId = p.id
            PlaceStore.selectedId = p.id
        }
        if selectedId == p.id, !booting {
            forecast = nil
            Task { await reload() }
        }
    }
}
