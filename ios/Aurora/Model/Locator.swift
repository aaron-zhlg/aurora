import CoreLocation
import Foundation

/// One-shot device location plus a reverse-geocoded name. Coordinates are rounded
/// to 2 decimals (~1 km) before they leave this type.
@MainActor
final class Locator: NSObject, CLLocationManagerDelegate {
    private let manager = CLLocationManager()
    private var waiting: [CheckedContinuation<CLLocation, Error>] = []

    override init() {
        super.init()
        manager.delegate = self
        manager.desiredAccuracy = kCLLocationAccuracyKilometer
    }

    var denied: Bool {
        let s = manager.authorizationStatus
        return s == .denied || s == .restricted
    }

    var authorized: Bool {
        let s = manager.authorizationStatus
        return s == .authorizedWhenInUse || s == .authorizedAlways
    }

    func locate() async throws -> Place {
        let loc = try await position()
        let lat = (loc.coordinate.latitude * 100).rounded() / 100
        let lon = (loc.coordinate.longitude * 100).rounded() / 100
        var name = String(localized: "My location")
        var region = ""
        if let mark = try? await CLGeocoder().reverseGeocodeLocation(CLLocation(latitude: lat, longitude: lon)).first {
            name = mark.locality ?? mark.subAdministrativeArea ?? mark.administrativeArea ?? name
            region = [mark.administrativeArea, mark.country].compactMap { $0 }.filter { $0 != name }.joined(separator: ", ")
        }
        return Place(id: "current", name: name, region: region, lat: lat, lon: lon, current: true)
    }

    private func position() async throws -> CLLocation {
        if denied { throw LocateError.denied }
        return try await withCheckedThrowingContinuation { cont in
            waiting.append(cont)
            if waiting.count > 1 { return }
            if manager.authorizationStatus == .notDetermined {
                manager.requestWhenInUseAuthorization()
            } else {
                manager.requestLocation()
            }
        }
    }

    private func finish(_ result: Result<CLLocation, Error>) {
        let list = waiting
        waiting = []
        for c in list { c.resume(with: result) }
    }

    nonisolated func locationManagerDidChangeAuthorization(_ m: CLLocationManager) {
        Task { @MainActor in
            guard !waiting.isEmpty else { return }
            switch manager.authorizationStatus {
            case .authorizedWhenInUse, .authorizedAlways: manager.requestLocation()
            case .denied, .restricted: finish(.failure(LocateError.denied))
            default: break
            }
        }
    }

    nonisolated func locationManager(_ m: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        guard let loc = locations.last else { return }
        Task { @MainActor in finish(.success(loc)) }
    }

    nonisolated func locationManager(_ m: CLLocationManager, didFailWithError error: Error) {
        Task { @MainActor in finish(.failure(LocateError.unavailable)) }
    }
}

enum LocateError: LocalizedError {
    case denied, unavailable, timeout
    var errorDescription: String? {
        switch self {
        case .denied: "Location is off for Aurora. Turn it on in Settings, or search for a city."
        case .unavailable: "Your position couldn't be found. Search for a city instead."
        case .timeout: "Finding your position took too long. Search for a city instead."
        }
    }
}
