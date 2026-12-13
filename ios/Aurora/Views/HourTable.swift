import SwiftUI

/// Hour by hour: the chance and the three things it's made of. Runs of full
/// daylight fold into one narrow column so "Now" and the night fit on screen.
struct HourTable: View {
    let f: ForecastV1
    @State private var picked: Date?

    private enum Col: Identifiable {
        case hour(Hour)
        case gap([Hour])
        var id: Date {
            switch self {
            case .hour(let h): h.time
            case .gap(let hs): hs[0].time
            }
        }
    }

    static func skyWord(_ h: Hour) -> String {
        h.sunAltitude > 0 ? "Day" : h.sunAltitude > -12 ? "Dusk" : "Dark"
    }

    private var hours: [Hour] {
        guard let night = f.nights.first else { return Array(f.hourly.prefix(24)) }
        let now = Date()
        let nowHour = Date(timeIntervalSince1970: (now.timeIntervalSince1970 / 3600).rounded(.down) * 3600)
        let beforeDark = night.start.addingTimeInterval(-2 * 3600)
        let s = beforeDark.timeIntervalSince(nowHour) <= 12 * 3600 ? min(nowHour, beforeDark) : beforeDark
        let e = night.end.addingTimeInterval(3600)
        return f.hourly.filter { $0.time >= s && $0.time < e }
    }

    private var cols: [Col] {
        var out: [Col] = []
        var run: [Hour] = []
        func flush() {
            if run.count >= 2 { out.append(.gap(run)) } else { out += run.map { .hour($0) } }
            run = []
        }
        for h in hours {
            if Self.skyWord(h) == "Day" && !Fmt.isNow(h.time) { run.append(h) } else { flush(); out.append(.hour(h)) }
        }
        flush()
        return out
    }

    private var selected: Hour? {
        let hs = hours
        let t = picked ?? f.nights.first?.bestTime ?? hs.first(where: { Fmt.isNow($0.time) })?.time
        return hs.first { $0.time == t } ?? hs.first
    }

    var body: some View {
        let tz = f.location.timezone
        let night = f.nights.first
        let trailing: String? = night.map { n in
            n.start <= Date() ? "Dark until \(Fmt.time(n.end, tz))" : "Dark \(Fmt.time(n.start, tz)) – \(Fmt.time(n.end, tz))"
        }
        let sel = selected
        Card(title: "Hour by hour", trailing: trailing) {
            HStack(alignment: .top, spacing: 0) {
                VStack(alignment: .leading, spacing: 0) {
                    label("", "").frame(height: 40)
                    label("Chance", "0–100", bold: true)
                    label("Activity", "Kp")
                    label("Clouds", "% of sky")
                    label("Sky", "sun & moon")
                }
                .frame(width: 72)
                ScrollViewReader { proxy in
                    ScrollView(.horizontal, showsIndicators: false) {
                        HStack(spacing: 0) {
                            ForEach(cols) { c in column(c, sel: sel, tz: tz).id(c.id) }
                        }
                    }
                    .onAppear {
                        // Scroll only when the selected hour would be out of view.
                        if let t = sel?.time, let i = cols.firstIndex(where: { $0.id == t }), i > 5 {
                            proxy.scrollTo(t, anchor: .leading)
                        }
                    }
                }
            }
            if let sel {
                let e = explain(sel)
                (Text(e.title).bold() + Text("  " + e.text))
                    .font(.footnote)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(12)
                    .background(.white.opacity(0.05), in: RoundedRectangle(cornerRadius: 12))
            }
            Text("Chance needs all three: activity, a clear sky and darkness. Tap an hour for details.")
                .font(.caption).foregroundStyle(Theme.ink3)
        }
    }

    private func label(_ title: String, _ sub: String, bold: Bool = false) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            Text(title).font(.caption.weight(bold ? .bold : .regular))
            Text(sub).font(.system(size: 9)).foregroundStyle(Theme.ink3)
        }
        .frame(height: 40, alignment: .leading)
    }

    @ViewBuilder
    private func column(_ c: Col, sel: Hour?, tz: String?) -> some View {
        switch c {
        case .hour(let h):
            let isSel = sel?.time == h.time
            VStack(spacing: 0) {
                VStack(spacing: 0) {
                    Text(dayMark(h.time, tz)).font(.system(size: 9)).foregroundStyle(Theme.ink3)
                    Text(Fmt.isNow(h.time) ? "Now" : Fmt.hour(h.time, tz))
                        .font(.caption.weight(h.time == f.nights.first?.bestTime ? .bold : .medium))
                        .foregroundStyle(h.time == f.nights.first?.bestTime ? Theme.aurora : .primary)
                }
                .frame(height: 40)
                cell(Text("\(h.score)").bold().foregroundStyle(h.score >= 25 ? Theme.bg : Theme.ink3),
                     h.score >= 50 ? Theme.aurora.opacity(0.3 + Double(h.score) / 200) : h.score >= 25 ? Theme.amber.opacity(0.3 + Double(h.score) / 100) : .clear)
                cell(Text(h.kp.map { String(format: "%.1f", $0) } ?? "—"), Theme.auroraDeep.opacity(0.06 + h.activity * 0.4))
                cell(Text(h.cloudCover.map { "\($0)%" } ?? "—"),
                     h.cloudCover.map { Color(red: 0.78, green: 0.83, blue: 0.92).opacity(0.03 + Double($0) / 100 * 0.26) } ?? .clear)
                let w = Self.skyWord(h)
                cell(Text(w), w == "Day" ? Theme.amber.opacity(0.22) : w == "Dusk" ? Color(red: 0.55, green: 0.63, blue: 0.9).opacity(0.16) : Color(red: 0.27, green: 0.35, blue: 0.67).opacity(0.06 + (1 - h.darkness) * 0.2))
            }
            .frame(width: 46)
            .background(isSel ? Color.white.opacity(0.08) : .clear, in: RoundedRectangle(cornerRadius: 8))
            .overlay(RoundedRectangle(cornerRadius: 8).stroke(isSel ? Theme.aurora.opacity(0.6) : .clear))
            .contentShape(Rectangle())
            .onTapGesture { picked = h.time }
            .accessibilityElement(children: .ignore)
            .accessibilityLabel("\(Fmt.time(h.time, tz)): chance \(h.score) out of 100")
            .accessibilityAddTraits(.isButton)
        case .gap(let hs):
            let isSel = hs.contains { $0.time == sel?.time }
            VStack(spacing: 0) {
                VStack(spacing: 0) {
                    Text(dayMark(hs[0].time, tz)).font(.system(size: 9)).foregroundStyle(Theme.ink3)
                    Text("\(Fmt.hour(hs[0].time, tz))–\(Fmt.hour(hs[hs.count - 1].time, tz))").font(.system(size: 10, weight: .medium))
                }
                .frame(height: 40)
                cell(Text("0").foregroundStyle(Theme.ink3), .clear)
                cell(Text(""), .clear)
                cell(Text(""), .clear)
                cell(Text("Day").foregroundStyle(Theme.ink3), Theme.amber.opacity(0.22))
            }
            .frame(width: 46)
            .background(isSel ? Color.white.opacity(0.08) : .clear, in: RoundedRectangle(cornerRadius: 8))
            .contentShape(Rectangle())
            .onTapGesture { picked = hs[0].time }
            .accessibilityElement(children: .ignore)
            .accessibilityLabel("Daylight \(Fmt.time(hs[0].time, tz)) to \(Fmt.time(hs[hs.count - 1].time, tz))")
        }
    }

    private func cell(_ t: Text, _ bg: Color) -> some View {
        t.font(.caption2)
            .frame(width: 44, height: 38)
            .background(bg, in: RoundedRectangle(cornerRadius: 6))
            .padding(.vertical, 1)
    }

    private func dayMark(_ d: Date, _ tz: String?) -> String {
        Fmt.hour(d, tz) == "00" ? Fmt.weekday(d, tz) : ""
    }

    private func explain(_ h: Hour) -> (title: String, text: String) {
        let look = f.location.lat >= 0 ? "north" : "south"
        let title = Fmt.isNow(h.time) ? "Now" : Fmt.time(h.time, f.location.timezone)
        if h.darkness < 0.1 { return (title, "Still daylight. Too bright to see aurora.") }
        var reasons: [String] = []
        if let c = h.cloudCover, c >= 70 { reasons.append("\(c)% cloud covers the sky") }
        if h.activity < 0.15 {
            let need = f.location.kpNeeded
            let needText = need > 9 ? "only an extreme storm reaches here" : "this place needs about Kp \(Int(max(0, need).rounded()))"
            reasons.append("activity is too weak to reach here (Kp \(h.kp.map { String(format: "%.1f", $0) } ?? "—"); \(needText))")
        }
        if h.darkness < 0.5 { reasons.append(Self.skyWord(h) == "Dusk" ? "it's still twilight" : "moonlight brightens the sky") }
        let why = reasons.joined(separator: ", and ")
        let cap = why.prefix(1).uppercased() + why.dropFirst()
        if h.score >= 50 { return (title, "Good chance: dark, clear enough and active. Look \(look), low on the horizon.") }
        if h.score >= 25 { return (title, "Possible. \(why.isEmpty ? "Borderline conditions." : cap + ".") Look \(look).") }
        return (title, why.isEmpty ? "Unlikely: conditions are weak." : "Unlikely: \(why).")
    }
}
