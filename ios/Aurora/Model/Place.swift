import Foundation

struct Place: Codable, Identifiable, Hashable {
    var id: String
    var name: String
    var region: String
    var lat: Double
    var lon: Double
    /// The device's own position ("current" id), refreshed on launch.
    var current: Bool = false

    static func key(_ lat: Double, _ lon: Double) -> String { "\(API.round2(lat)),\(API.round2(lon))" }
}

/// Saved places, in UserDefaults. The first launch starts with a few aurora towns
/// so the list is never empty, as on the web.
enum PlaceStore {
    private static let key = "aurora.places.v1"
    private static let selectedKey = "aurora.selected.v1"
    private static let askedKey = "aurora.locationAsked.v1"

    static let defaults: [Place] = [
        Place(id: "tromso", name: "Tromsø", region: "Norway", lat: 69.65, lon: 18.96),
        Place(id: "fairbanks", name: "Fairbanks", region: "Alaska, United States", lat: 64.84, lon: -147.72),
        Place(id: "reykjavik", name: "Reykjavík", region: "Iceland", lat: 64.15, lon: -21.94),
        Place(id: "yellowknife", name: "Yellowknife", region: "Canada", lat: 62.45, lon: -114.37),
        Place(id: "queenstown", name: "Queenstown", region: "New Zealand", lat: -45.03, lon: 168.66),
    ]

    static func load() -> [Place] {
        guard let data = UserDefaults.standard.data(forKey: key),
              let list = try? JSONDecoder().decode([Place].self, from: data) else { return defaults }
        return list
    }

    static func save(_ places: [Place]) {
        if let data = try? JSONEncoder().encode(places) { UserDefaults.standard.set(data, forKey: key) }
    }

    static var selectedId: String? {
        get { UserDefaults.standard.string(forKey: selectedKey) }
        set { UserDefaults.standard.set(newValue, forKey: selectedKey) }
    }

    static var locationAsked: Bool {
        get { UserDefaults.standard.bool(forKey: askedKey) }
        set { UserDefaults.standard.set(newValue, forKey: askedKey) }
    }
}

/// City search through Open-Meteo's free geocoder (worldwide, localised names).
enum Geocoder {
    struct Result: Decodable {
        let id: Int
        let name: String
        let latitude: Double
        let longitude: Double
        let country: String?
        let admin1: String?
    }

    static func search(_ text: String) async throws -> [Place] {
        let q = text.trimmingCharacters(in: .whitespaces)
        guard q.count >= 2 else { return [] }
        var c = URLComponents(string: "https://geocoding-api.open-meteo.com/v1/search")!
        let lang = Locale.preferredLanguages.first.map { String($0.prefix(2)) } ?? "en"
        c.queryItems = [.init(name: "name", value: q), .init(name: "count", value: "10"), .init(name: "language", value: lang), .init(name: "format", value: "json")]
        let (data, _) = try await URLSession.shared.data(from: c.url!)
        struct Wrap: Decodable { let results: [Result]? }
        let w = try JSONDecoder().decode(Wrap.self, from: data)
        return (w.results ?? []).map { r in
            let region = [r.admin1, r.country].compactMap { $0 }.filter { $0 != r.name }.joined(separator: ", ")
            return Place(id: "om-\(r.id)", name: r.name, region: region, lat: r.latitude, lon: r.longitude)
        }
    }
}
