import SwiftUI

struct ForecastScreen: View {
    @Environment(AppStore.self) private var store

    var body: some View {
        ScrollView {
            VStack(spacing: 14) {
                if let f = store.forecast, store.forecastFor == store.selected?.id {
                    if let err = store.locateError { Banner(text: err) }
                    Hero(f: f)
                    FactorTiles(f: f)
                    HourTable(f: f)
                    NightsCard(f: f)
                    LiveCard(f: f)
                    KpChartCard(f: f)
                    Text(f.attribution.joined(separator: " · "))
                        .font(.caption2).foregroundStyle(Theme.ink3)
                        .frame(maxWidth: .infinity, alignment: .leading)
                } else if let err = store.forecastError {
                    ErrorState(text: err) { Task { await store.loadForecast() } }
                } else {
                    VStack(spacing: 12) {
                        ProgressView()
                        Text(store.locating ? "Finding your location…" : "Loading the forecast…")
                            .foregroundStyle(Theme.ink2)
                    }
                    .frame(maxWidth: .infinity, minHeight: 320)
                }
            }
            .padding(.horizontal, 16)
            .padding(.bottom, 24)
        }
        .background(Theme.bg.ignoresSafeArea())
        .refreshable { await store.reload() }
        .navigationTitle(store.selected?.name ?? "Aurora")
        .toolbar {
            ToolbarItem(placement: .principal) {
                VStack(spacing: 0) {
                    Text(store.selected?.name ?? "Aurora").font(.headline)
                    Text(subtitle).font(.caption2).foregroundStyle(Theme.ink3)
                }
            }
        }
        .navigationBarTitleDisplayMode(.inline)
    }

    private var subtitle: String {
        guard let f = store.forecast else { return store.loading ? "Updating…" : "" }
        var s = "Updated \(Fmt.ago(f.generatedAt))"
        let tz = Fmt.zone(f.location.timezone)
        if tz.secondsFromGMT() != TimeZone.current.secondsFromGMT() {
            s += " · \(Fmt.time(Date(), f.location.timezone)) there"
        }
        return s
    }
}

struct Banner: View {
    let text: String
    var body: some View {
        Text(text).font(.footnote)
            .padding(12)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Theme.amber.opacity(0.12), in: RoundedRectangle(cornerRadius: 14))
    }
}

struct ErrorState: View {
    let text: String
    let retry: () -> Void
    var body: some View {
        VStack(spacing: 12) {
            Image(systemName: "wifi.exclamationmark").font(.largeTitle).foregroundStyle(Theme.ink3)
            Text(text).multilineTextAlignment(.center).foregroundStyle(Theme.ink2)
            Button("Try again", action: retry).buttonStyle(.bordered)
        }
        .frame(maxWidth: .infinity, minHeight: 320)
    }
}

private struct Hero: View {
    let f: ForecastV1
    var body: some View {
        let v = f.verdict
        let color = Theme.color(v.level)
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 6) {
                Circle().fill(color).frame(width: 8, height: 8)
                Text(Fmt.level(v.level).uppercased()).font(.caption.weight(.semibold)).foregroundStyle(color)
            }
            Text(v.headline).font(.system(size: 34, weight: .regular, design: .serif))
            Text(v.detail).foregroundStyle(Theme.ink2)
            HStack(alignment: .center, spacing: 14) {
                HStack(alignment: .firstTextBaseline, spacing: 6) {
                    Text("\(v.score)").font(.system(size: 44, weight: .semibold, design: .rounded))
                    Text("out of\n100").font(.caption2).foregroundStyle(Theme.ink3)
                }
                .accessibilityElement(children: .ignore)
                .accessibilityLabel("Score \(v.score) out of 100")
                if let s = v.bestStart, let e = v.bestEnd {
                    Label("\(Fmt.time(s, f.location.timezone)) – \(Fmt.time(e, f.location.timezone))", systemImage: "moon.stars")
                        .font(.subheadline.weight(.medium))
                        .padding(.horizontal, 12).padding(.vertical, 8)
                        .background(.white.opacity(0.08), in: Capsule())
                }
            }
        }
        .padding(20)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(
            ZStack {
                LinearGradient(colors: [Theme.bg, Color(red: 0.06, green: 0.08, blue: 0.16)], startPoint: .top, endPoint: .bottom)
                RadialGradient(colors: [color.opacity(0.10 + 0.35 * Double(v.score) / 100), .clear], center: .init(x: 0.7, y: 0), startRadius: 10, endRadius: 320)
            }
        )
        .clipShape(RoundedRectangle(cornerRadius: 24, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 24, style: .continuous).stroke(Theme.line))
    }
}

private struct FactorTiles: View {
    let f: ForecastV1
    var body: some View {
        let a = f.factors.activity
        let need = f.location.kpNeeded
        let outOfReach = a.level == .quiet && (need > 9 || need - (a.kp ?? 0) >= 2)
        let weak = f.verdict.limitingFactor
        let dark = f.factors.darkness
        let darkText: String = {
            guard let from = dark.darkFrom else { return Fmt.sky(dark.sky) }
            return from <= Date() ? "Dark now" : "From \(Fmt.time(from, f.location.timezone))"
        }()
        var kpLine = a.kp.map { "Kp \(Int($0.rounded())) tonight" } ?? "Kp —"
        if need > (a.kp ?? 0) + 0.5 { kpLine += " · needs \(need > 9 ? "9+" : String(Int(need.rounded(.up))))" }
        return HStack(spacing: 10) {
            Tile(icon: "waveform.path.ecg", key: "Activity", value: outOfReach ? "Out of reach" : Fmt.activity(a.level), sub: kpLine, weak: weak == .activity)
            Tile(icon: "cloud", key: "Sky", value: Fmt.cloud(f.factors.clouds.cloudCover), sub: f.factors.clouds.cloudCover.map { "\($0)% cloud" } ?? "No cloud data", weak: weak == .clouds)
            Tile(icon: "moon", key: "Darkness", value: darkText, sub: "Moon \(Int((dark.moonIllumination * 100).rounded()))%", weak: weak == .darkness)
        }
    }

    struct Tile: View {
        let icon: String, key: String, value: String, sub: String, weak: Bool
        var body: some View {
            VStack(alignment: .leading, spacing: 4) {
                Image(systemName: icon).foregroundStyle(weak ? Theme.amber : Theme.aurora)
                Text(key).font(.caption2).foregroundStyle(Theme.ink3)
                Text(value).font(.subheadline.weight(.semibold)).lineLimit(2).minimumScaleFactor(0.8)
                Text(sub).font(.caption2).foregroundStyle(Theme.ink2).lineLimit(2)
            }
            .padding(12)
            .frame(maxWidth: .infinity, minHeight: 118, alignment: .topLeading)
            .background(Theme.card, in: RoundedRectangle(cornerRadius: 16))
            .overlay(RoundedRectangle(cornerRadius: 16).stroke(weak ? Theme.amber.opacity(0.5) : Theme.line))
        }
    }
}

private struct NightsCard: View {
    let f: ForecastV1
    var body: some View {
        Card(title: "Next three nights") {
            if f.nights.isEmpty {
                Text("No dark hours in the next three days at this location.").foregroundStyle(Theme.ink2)
            }
            ForEach(Array(f.nights.enumerated()), id: \.element.id) { i, n in
                let lbl = Fmt.nightLabel(n, f.location.timezone, i)
                HStack(spacing: 12) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(lbl.title).font(.subheadline.weight(.semibold))
                        Text(lbl.sub).font(.caption2).foregroundStyle(Theme.ink3)
                    }
                    .frame(width: 92, alignment: .leading)
                    VStack(alignment: .leading, spacing: 6) {
                        GeometryReader { g in
                            ZStack(alignment: .leading) {
                                Capsule().fill(.white.opacity(0.08))
                                Capsule().fill(Theme.scoreColor(n.score)).frame(width: g.size.width * max(0.03, Double(n.score) / 100))
                            }
                        }
                        .frame(height: 6)
                        HStack(spacing: 10) {
                            Text(n.bestTime.map { "Best \(Fmt.time($0, f.location.timezone))" } ?? "No good window")
                            Text("Kp \(n.kpMax.map { String(Int($0.rounded())) } ?? "—")")
                            Label(n.cloudCover.map { "\($0)%" } ?? "—", systemImage: "cloud").labelStyle(.titleAndIcon)
                        }
                        .font(.caption2).foregroundStyle(Theme.ink2)
                    }
                    Text("\(n.score)").font(.subheadline.weight(.bold))
                        .frame(minWidth: 34).padding(.vertical, 4)
                        .background(Theme.color(n.level).opacity(0.18), in: Capsule())
                }
            }
        }
    }
}

private struct LiveCard: View {
    let f: ForecastV1
    var body: some View {
        let sw = f.live.solarWind
        let bz = sw?.bzAvg30m ?? sw?.bz
        let south = (bz ?? 0) < 0
        let note: String = {
            guard let sw else { return "Solar wind data is unavailable right now." }
            if let bz, bz <= -5 { return "Bz is pointing south — activity is likely to rise in about \(Int(sw.arrivalMinutes ?? 45)) minutes." }
            if let bz, bz < 0 { return "Bz is slightly south — conditions are mildly favourable." }
            return "Bz is pointing north — the solar wind isn't coupling well right now."
        }()
        Card(title: "Right now", trailing: Fmt.kpNeededShort(f.location.kpNeeded)) {
            HStack {
                Metric(label: "Kp index", value: f.live.kp.map { String(format: "%.1f", $0) } ?? "—", sub: "Global activity")
                Metric(label: "Bz", value: bz.map { String(format: "%.1f", $0) } ?? "—", sub: "nT · \(south ? "south" : "north")", color: south ? Theme.aurora : nil)
                Metric(label: "Wind", value: sw?.speed.map { String(Int($0.rounded())) } ?? "—", sub: "km/s")
            }
            Text(note).font(.footnote).foregroundStyle(Theme.ink2)
        }
    }

    struct Metric: View {
        let label: String, value: String, sub: String
        var color: Color? = nil
        var body: some View {
            VStack(alignment: .leading, spacing: 2) {
                Text(label).font(.caption2).foregroundStyle(Theme.ink3)
                Text(value).font(.title2.weight(.semibold)).foregroundStyle(color ?? .primary)
                Text(sub).font(.caption2).foregroundStyle(Theme.ink3)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }
}

private struct KpChartCard: View {
    let f: ForecastV1
    var body: some View {
        let pts = f.live.kpTimeline
        if let firstPt = pts.first, let lastPt = pts.last {
            let first = firstPt.time
            let last = lastPt.time.addingTimeInterval(3 * 3600)
            let span = last.timeIntervalSince(first)
            let need = f.location.kpNeeded
            Card(title: "Kp forecast", trailing: "NOAA, 3-hourly") {
                Canvas { ctx, size in
                    let w = size.width, h = size.height
                    func x(_ d: Date) -> CGFloat { CGFloat(d.timeIntervalSince(first) / span) * w }
                    func y(_ kp: Double) -> CGFloat { h - CGFloat(min(9, max(0, kp)) / 9) * h }
                    for g in [3.0, 6.0, 9.0] {
                        var p = Path(); p.move(to: .init(x: 0, y: y(g))); p.addLine(to: .init(x: w, y: y(g)))
                        ctx.stroke(p, with: .color(.white.opacity(0.07)))
                    }
                    for pt in pts {
                        let x0 = x(pt.time) + 1, x1 = x(pt.time.addingTimeInterval(3 * 3600)) - 1
                        let c: Color = pt.kp >= 7 ? Theme.violet : pt.kp >= 5 ? Theme.aurora : pt.kp >= 4 ? Theme.auroraDeep : Theme.slate.opacity(0.5)
                        let rect = CGRect(x: x0, y: y(max(0.15, pt.kp)), width: max(1, x1 - x0), height: h - y(max(0.15, pt.kp)))
                        ctx.fill(Path(roundedRect: rect, cornerRadius: 2), with: .color(pt.kind == "predicted" ? c.opacity(0.65) : c))
                    }
                    if need <= 9 {
                        var p = Path(); p.move(to: .init(x: 0, y: y(max(0, need)))); p.addLine(to: .init(x: w, y: y(max(0, need))))
                        ctx.stroke(p, with: .color(Theme.amber), style: StrokeStyle(lineWidth: 1, dash: [4, 4]))
                    }
                    let nx = x(Date())
                    var p = Path(); p.move(to: .init(x: nx, y: 0)); p.addLine(to: .init(x: nx, y: h))
                    ctx.stroke(p, with: .color(.white.opacity(0.6)), lineWidth: 1)
                    ctx.draw(Text("now").font(.caption2).foregroundStyle(.white.opacity(0.8)), at: .init(x: nx + 3, y: 6), anchor: .leading)
                }
                .frame(height: 130)
                .accessibilityLabel("Kp forecast chart")
                Text("Kp measures global aurora activity from 0 to 9. \(Fmt.kpNeededLabel(need)) (dashed line).")
                    .font(.caption).foregroundStyle(Theme.ink3)
            }
        }
    }
}
