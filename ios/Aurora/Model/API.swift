import Foundation

// Mirrors packages/core/src/contract.ts (API v1). Fields are additive only, so
// unknown keys are ignored and every newer field is optional here.

enum VerdictLevel: String, Codable { case go, maybe, unlikely, no_darkness }
enum Factor: String, Codable { case activity, clouds, darkness }
enum SkyPhase: String, Codable { case day, civil, nautical, astronomical, night }
enum ActivityLevel: String, Codable { case quiet, low, moderate, strong, storm }

struct ForecastV1: Codable {
    struct Location: Codable {
        let lat: Double
        let lon: Double
        let geomagneticLat: Double
        let timezone: String?
        let kpNeeded: Double
    }
    struct Factors: Codable {
        struct Activity: Codable { let level: ActivityLevel; let kp: Double?; let auroraProbability: Double? }
        struct Clouds: Codable { let cloudCover: Int? }
        struct Darkness: Codable { let sky: SkyPhase; let darkFrom: Date?; let darkUntil: Date?; let moonIllumination: Double }
        let activity: Activity
        let clouds: Clouds
        let darkness: Darkness
    }
    struct Moon: Codable { let illumination: Double; let phase: Double }

    let generatedAt: Date
    let location: Location
    let verdict: Verdict
    let factors: Factors
    let hourly: [Hour]
    let nights: [Night]
    let live: Live
    let moon: Moon
    let attribution: [String]
}

struct Verdict: Codable {
    let level: VerdictLevel
    let score: Int
    let bestStart: Date?
    let bestEnd: Date?
    let limitingFactor: Factor?
    let headline: String
    let detail: String
}

struct Hour: Codable, Identifiable, Hashable {
    let time: Date
    let score: Int
    let activity: Double
    let clarity: Double?
    let darkness: Double
    let kp: Double?
    let cloudCover: Int?
    let sunAltitude: Double
    let moonAltitude: Double
    var id: Date { time }
}

struct Night: Codable, Identifiable {
    let start: Date
    let end: Date
    let score: Int
    let level: VerdictLevel
    let bestTime: Date?
    let kpMax: Double?
    let cloudCover: Int?
    let moonIllumination: Double
    let limitingFactor: Factor?
    var id: Date { start }
}

struct Live: Codable {
    struct KpPoint: Codable, Identifiable { let time: Date; let kp: Double; let kind: String; var id: Date { time } }
    struct SolarWind: Codable {
        let time: Date
        let bz: Double?
        let bt: Double?
        let speed: Double?
        let density: Double?
        let bzAvg30m: Double?
        let arrivalMinutes: Double?
    }
    struct WindPoint: Codable { let time: Date; let bz: Double?; let speed: Double? }
    let kp: Double?
    let kpTime: Date?
    let kpTimeline: [KpPoint]
    let solarWind: SolarWind?
    let solarWindSeries: [WindPoint]
}

struct PlaceSummaryV1: Codable {
    let lat: Double
    let lon: Double
    let level: VerdictLevel
    let score: Int
    let bestStart: Date?
    let cloudCover: Int?
    let timezone: String?
}

/// OVATION and GFS clouds share one layout: 360 × 181, index = (lat + 90) * 360 + lon.
struct GridV1: Codable {
    let width: Int
    let height: Int
    let grid: String?
    let forecastTime: Date?
    let validTime: Date?

    var bytes: [UInt8]? {
        guard let grid, let data = Data(base64Encoded: grid), data.count == width * height else { return nil }
        return [UInt8](data)
    }
}

struct APIError: LocalizedError {
    let message: String
    var errorDescription: String? { message }
}

private struct PlacesWrap: Decodable { let places: [PlaceSummaryV1] }

private struct ErrorBody: Decodable {
    struct E: Decodable { let message: String }
    let error: E
}

enum API {
    static let base = URL(string: "https://d2lob939zv3hnx.cloudfront.net")!

    static let decoder: JSONDecoder = {
        let d = JSONDecoder()
        let frac = ISO8601DateFormatter()
        frac.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        let plain = ISO8601DateFormatter()
        d.dateDecodingStrategy = .custom { dec in
            let s = try dec.singleValueContainer().decode(String.self)
            if let t = frac.date(from: s) ?? plain.date(from: s) { return t }
            throw DecodingError.dataCorrupted(.init(codingPath: dec.codingPath, debugDescription: "Bad date \(s)"))
        }
        return d
    }()

    private static func get<T: Decodable>(_ path: String, _ query: [URLQueryItem] = []) async throws -> T {
        var c = URLComponents(url: base.appendingPathComponent(path), resolvingAgainstBaseURL: false)!
        if !query.isEmpty {
            // Encode ";" and "," too: some servers split queries on ";".
            var allowed = CharacterSet.urlQueryAllowed
            allowed.remove(charactersIn: ";,&=+")
            c.percentEncodedQuery = query.map { "\($0.name)=\(($0.value ?? "").addingPercentEncoding(withAllowedCharacters: allowed) ?? "")" }.joined(separator: "&")
        }
        var req = URLRequest(url: c.url!)
        req.timeoutInterval = 20
        let (data, resp) = try await URLSession.shared.data(for: req)
        let status = (resp as? HTTPURLResponse)?.statusCode ?? 0
        guard status == 200 else {
            let msg = (try? decoder.decode(ErrorBody.self, from: data))?.error.message
            throw APIError(message: msg ?? (status == 503 ? "The forecast is warming up. Try again in a minute." : "The forecast service answered \(status)."))
        }
        return try decoder.decode(T.self, from: data)
    }

    static func round2(_ v: Double) -> String { String(format: "%.2f", (v * 100).rounded() / 100) }

    static func forecast(lat: Double, lon: Double) async throws -> ForecastV1 {
        try await get("v1/forecast", [.init(name: "lat", value: round2(lat)), .init(name: "lon", value: round2(lon))])
    }

    static func places(_ coords: [(Double, Double)]) async throws -> [PlaceSummaryV1] {
        guard !coords.isEmpty else { return [] }
        let at = coords.prefix(12).map { "\(round2($0.0)),\(round2($0.1))" }.joined(separator: ";")
        let w: PlacesWrap = try await get("v1/places", [.init(name: "at", value: at)])
        return w.places
    }

    static func ovation() async throws -> GridV1 { try await get("v1/ovation") }
    static func clouds() async throws -> GridV1 { try await get("v1/clouds") }
}
