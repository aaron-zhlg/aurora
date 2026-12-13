import SwiftUI

struct SkyScreen: View {
    @Environment(AppStore.self) private var store
    @AppStorage("aurora.globeClouds.v1") private var showClouds = true

    var body: some View {
        ScrollView {
            VStack(spacing: 14) {
                Card(title: "Aurora oval", trailing: store.ovationTime.map { "NOAA OVATION · \(Fmt.time($0, nil))" }) {
                    GlobeView(
                        aurora: store.ovation,
                        clouds: showClouds ? store.clouds : nil,
                        lat: store.selected?.lat ?? 65,
                        lon: store.selected?.lon ?? 0
                    )
                    .aspectRatio(1, contentMode: .fit)
                    .frame(maxWidth: .infinity)
                    HStack {
                        Legend()
                        Spacer()
                        Button(showClouds ? "Clouds on" : "Clouds off") { showClouds.toggle() }
                            .buttonStyle(.bordered).font(.caption)
                            .accessibilityHint("Shows or hides global cloud cover")
                    }
                    Text(caption).font(.caption).foregroundStyle(Theme.ink3)
                }
                if let f = store.forecast {
                    Card(title: "Tonight here", trailing: Fmt.kpNeededShort(f.location.kpNeeded)) {
                        Text(f.verdict.headline).font(.title3)
                        Text("Kp now \(f.live.kp.map { String(format: "%.1f", $0) } ?? "—"). Drag the globe to look around; the dot is \(store.selected?.name ?? "your place").")
                            .font(.footnote).foregroundStyle(Theme.ink2)
                    }
                }
            }
            .padding(.horizontal, 16)
            .padding(.bottom, 24)
        }
        .background(Theme.bg.ignoresSafeArea())
        .navigationTitle("Sky")
        .navigationBarTitleDisplayMode(.inline)
        .task { await store.loadGrids() }
        .refreshable { await store.loadGrids(force: true) }
    }

    private var caption: String {
        var s = "Where the aurora is likely right now, from NOAA's OVATION model. Drag to rotate."
        if showClouds, let t = store.cloudsTime {
            s += " Clouds: NOAA GFS for \(Fmt.time(t, nil)), a coarse global view (~100 km). Your forecast uses MET Norway's finer local data, so the two can differ."
        }
        return s
    }
}

private struct Legend: View {
    var body: some View {
        HStack(spacing: 6) {
            Text("Low").font(.caption2).foregroundStyle(Theme.ink3)
            LinearGradient(colors: [Theme.auroraDeep, Theme.aurora, Theme.violet, Color(red: 1, green: 0.48, blue: 0.72)], startPoint: .leading, endPoint: .trailing)
                .frame(width: 90, height: 6).clipShape(Capsule())
            Text("High").font(.caption2).foregroundStyle(Theme.ink3)
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Aurora probability, low to high")
    }
}

struct GlobeView: View {
    let aurora: [UInt8]?
    let clouds: [UInt8]?
    let lat: Double
    let lon: Double

    @State private var center: (lat: Double, lon: Double) = (60, 0)
    @State private var dragStart: (lat: Double, lon: Double)?
    @State private var image: CGImage?
    @State private var softAurora: [Float]?
    @State private var softClouds: [Float]?
    @State private var busy = false
    @State private var pendingRes: Int?

    var body: some View {
        GeometryReader { geo in
            let side = min(geo.size.width, geo.size.height)
            ZStack {
                Circle()
                    .fill(RadialGradient(colors: [Color(red: 0.43, green: 0.67, blue: 1).opacity(0.22), .clear], center: .center, startRadius: side * 0.49, endRadius: side * 0.545))
                if let image {
                    Image(decorative: image, scale: 1).resizable().interpolation(.high)
                        .frame(width: side, height: side)
                } else {
                    ProgressView()
                }
                if let p = GlobeScene.project(lat: lat, lon: lon, centerLat: center.lat, centerLon: center.lon) {
                    Circle().fill(.white).frame(width: 8, height: 8)
                        .overlay(Circle().stroke(Theme.bg, lineWidth: 2))
                        .shadow(color: .white.opacity(0.6), radius: 4)
                        .position(x: side / 2 + p.x * side / 2, y: side / 2 - p.y * side / 2)
                }
            }
            .frame(width: side, height: side)
            .contentShape(Circle())
            .gesture(
                DragGesture(minimumDistance: 2)
                    .onChanged { v in
                        let s = dragStart ?? center
                        if dragStart == nil { dragStart = center }
                        let k = 180 / side
                        center = (max(-89, min(89, s.lat + v.translation.height * k)), wrap(s.lon - v.translation.width * k))
                        schedule(res: 220)
                    }
                    .onEnded { _ in
                        dragStart = nil
                        schedule(res: renderSize(side))
                    }
            )
            .onAppear { schedule(res: renderSize(side)) }
            .onChange(of: side) { _, s in schedule(res: renderSize(s)) }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Globe showing the aurora oval")
        .onAppear(perform: aim)
        .onChange(of: lat) { _, _ in aim() }
        .onChange(of: lon) { _, _ in aim() }
        .task(id: aurora?.count ?? 0) { softAurora = await soften(aurora, passes: 2); schedule(res: 560) }
        .task(id: clouds == nil ? 0 : clouds!.count + 1) { softClouds = await soften(clouds, passes: 1); schedule(res: 560) }
    }

    private func renderSize(_ side: CGFloat) -> Int { min(720, max(240, Int(side * 2))) }

    private func wrap(_ l: Double) -> Double {
        var x = l.truncatingRemainder(dividingBy: 360)
        if x > 180 { x -= 360 }
        if x < -180 { x += 360 }
        return x
    }

    /// Look from above the nearer pole, so the place and its oval are both in view.
    private func aim() {
        let tilt = lat >= 0 ? min(75, max(lat + 15, 45)) : max(-75, min(lat - 15, -45))
        center = (tilt, lon)
        schedule(res: 560)
    }

    private func soften(_ raw: [UInt8]?, passes: Int) async -> [Float]? {
        guard let raw else { return nil }
        return await Task.detached(priority: .userInitiated) { GlobeScene.soften(raw, passes: passes) }.value
    }

    /// One render at a time; while one runs, only the latest request is kept.
    private func schedule(res: Int) {
        if busy { pendingRes = res; return }
        busy = true
        let scene = GlobeScene(aurora: softAurora, clouds: clouds == nil ? nil : softClouds, sun: GlobeScene.sunVector(Date()))
        let c = center
        Task {
            let img = await Task.detached(priority: .userInitiated) { scene.render(res: res, centerLat: c.lat, centerLon: c.lon) }.value
            if let img { image = img }
            busy = false
            if let next = pendingRes {
                pendingRes = nil
                schedule(res: next)
            }
        }
    }
}
