import Foundation

/// Times are shown in the place's own time zone, as on the web.
enum Fmt {
    static func zone(_ id: String?) -> TimeZone { id.flatMap(TimeZone.init(identifier:)) ?? .current }

    private static var cache: [String: DateFormatter] = [:]
    private static func formatter(_ pattern: String, _ tz: String?) -> DateFormatter {
        let k = "\(pattern)|\(tz ?? "")"
        if let f = cache[k] { return f }
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_GB")
        f.dateFormat = pattern
        f.timeZone = zone(tz)
        cache[k] = f
        return f
    }

    static func time(_ d: Date?, _ tz: String?) -> String { d.map { formatter("HH:mm", tz).string(from: $0) } ?? "—" }
    static func hour(_ d: Date, _ tz: String?) -> String { formatter("HH", tz).string(from: d) }
    static func weekday(_ d: Date, _ tz: String?) -> String { formatter("EEE", tz).string(from: d) }
    static func dayMonth(_ d: Date, _ tz: String?) -> String { formatter("EEE d MMM", tz).string(from: d) }
    static func dayKey(_ d: Date, _ tz: String?) -> String { formatter("yyyy-MM-dd", tz).string(from: d) }

    static func isNow(_ d: Date, now: Date = Date()) -> Bool { now >= d && now < d.addingTimeInterval(3600) }

    static func ago(_ d: Date?) -> String {
        guard let d else { return "never" }
        let m = Int((Date().timeIntervalSince(d) / 60).rounded())
        if m < 1 { return "just now" }
        if m < 60 { return "\(m) min ago" }
        let h = Int((Double(m) / 60).rounded())
        return h < 24 ? "\(h) h ago" : "\(h / 24) d ago"
    }

    static func level(_ l: VerdictLevel) -> String {
        switch l {
        case .go: "Good chance"
        case .maybe: "Possible"
        case .unlikely: "Unlikely"
        case .no_darkness: "No darkness"
        }
    }

    static func activity(_ a: ActivityLevel) -> String {
        switch a {
        case .quiet: "Quiet"
        case .low: "Low"
        case .moderate: "Moderate"
        case .strong: "Strong"
        case .storm: "Storm"
        }
    }

    static func sky(_ s: SkyPhase) -> String {
        switch s {
        case .day: "Daylight"
        case .civil: "Twilight"
        case .nautical: "Dusk"
        case .astronomical: "Nearly dark"
        case .night: "Dark"
        }
    }

    static func cloud(_ c: Int?) -> String {
        guard let c else { return "Unknown" }
        return c < 20 ? "Clear" : c < 50 ? "Partly cloudy" : c < 80 ? "Mostly cloudy" : "Overcast"
    }

    static func moonName(_ phase: Double) -> String {
        let names = ["New moon", "Waxing crescent", "First quarter", "Waxing gibbous", "Full moon", "Waning gibbous", "Last quarter", "Waning crescent"]
        return names[Int((phase * 8).rounded()) % 8]
    }

    static func kpNeededShort(_ kp: Double) -> String {
        if kp <= 1 { return "Most nights here" }
        if kp > 9 { return "Here: extreme storms only" }
        return "Here: needs Kp \(Int(kp.rounded(.up)))+"
    }

    static func kpNeededLabel(_ kp: Double) -> String {
        if kp <= 1 { return "Here, aurora shows on most clear, dark nights" }
        if kp > 9 { return "Here, aurora shows only in an extreme storm" }
        return "Here, aurora needs about Kp \(Int(kp.rounded(.up))) to reach the horizon"
    }

    /// "Tonight", "Tomorrow" or a weekday, dated by the evening the night begins.
    static func nightLabel(_ n: Night, _ tz: String?, _ index: Int) -> (title: String, sub: String) {
        let d = n.end.addingTimeInterval(-12 * 3600)
        let sub = dayMonth(d, tz)
        if index == 0 { return ("Tonight", sub) }
        let key = dayKey(d, tz)
        if index == 1 && (key == dayKey(Date().addingTimeInterval(86400), tz) || key == dayKey(Date(), tz)) { return ("Tomorrow", sub) }
        return (weekday(d, tz), sub)
    }
}
