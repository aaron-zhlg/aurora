import SwiftUI

struct PlacesScreen: View {
    @Environment(AppStore.self) private var store
    var onPick: () -> Void

    @State private var query = ""
    @State private var results: [Place] = []
    @State private var searching = false
    @State private var searchError: String?

    var body: some View {
        List {
            if !query.trimmingCharacters(in: .whitespaces).isEmpty {
                Section("Results") {
                    if searching && results.isEmpty { ProgressView() }
                    if let searchError { Text(searchError).foregroundStyle(Theme.ink2) }
                    if !searching && results.isEmpty && searchError == nil && query.count >= 2 {
                        Text("No places match “\(query)”.").foregroundStyle(Theme.ink2)
                    }
                    ForEach(results) { p in
                        Button {
                            store.add(p)
                            query = ""
                            onPick()
                        } label: {
                            VStack(alignment: .leading) {
                                Text(p.name)
                                if !p.region.isEmpty { Text(p.region).font(.caption).foregroundStyle(Theme.ink3) }
                            }
                        }
                        .foregroundStyle(.primary)
                    }
                }
            } else {
                Section {
                    if store.currentPlace == nil {
                        Button {
                            Task {
                                await store.useMyLocation()
                                if store.locateError == nil { onPick() }
                            }
                        } label: {
                            HStack {
                                Label("Use my location", systemImage: "location.fill")
                                Spacer()
                                if store.locating { ProgressView() }
                            }
                        }
                        if let e = store.locateError { Text(e).font(.footnote).foregroundStyle(Theme.amber) }
                    }
                    ForEach(sorted) { p in row(p) }
                        .onDelete { idx in
                            let list = sorted
                            for i in idx { store.remove(list[i]) }
                        }
                } footer: {
                    Text("Scores are for tonight. Swipe left to remove a place.")
                }
            }
        }
        .scrollContentBackground(.hidden)
        .background(Theme.bg.ignoresSafeArea())
        .navigationTitle("Places")
        .searchable(text: $query, placement: .navigationBarDrawer(displayMode: .always), prompt: "Search any city")
        .task(id: query) {
            let q = query
            guard q.trimmingCharacters(in: .whitespaces).count >= 2 else { results = []; searchError = nil; return }
            try? await Task.sleep(for: .milliseconds(300))
            if Task.isCancelled { return }
            searching = true
            defer { searching = false }
            do {
                let r = try await Geocoder.search(q)
                if !Task.isCancelled { results = r; searchError = nil }
            } catch {
                if !Task.isCancelled { searchError = "Search isn't reachable right now." }
            }
        }
        .refreshable { await store.loadSummaries() }
    }

    /// The current location first, then by tonight's score.
    private var sorted: [Place] {
        // A saved city at the current location is shown once, as the current location.
        let here = store.currentPlace.map { Place.key($0.lat, $0.lon) }
        return store.places.filter { $0.current || Place.key($0.lat, $0.lon) != here }.sorted { a, b in
            if a.current != b.current { return a.current }
            return (store.summary(for: a)?.score ?? -1) > (store.summary(for: b)?.score ?? -1)
        }
    }

    private func row(_ p: Place) -> some View {
        let s = store.summary(for: p)
        let isSel = store.selected?.id == p.id
        return Button {
            store.select(p)
            onPick()
        } label: {
            HStack(spacing: 12) {
                RoundedRectangle(cornerRadius: 2).fill(isSel ? Theme.aurora : .clear).frame(width: 3, height: 34)
                VStack(alignment: .leading, spacing: 2) {
                    HStack(spacing: 4) {
                        if p.current { Image(systemName: "location.fill").font(.caption2).foregroundStyle(Theme.aurora) }
                        Text(p.name).font(.body.weight(.medium))
                    }
                    Text(subtitle(p, s)).font(.caption).foregroundStyle(Theme.ink3)
                }
                Spacer()
                if let s {
                    Text("\(s.score)").font(.subheadline.weight(.bold))
                        .frame(minWidth: 38).padding(.vertical, 4)
                        .background(Theme.color(s.level).opacity(0.2), in: Capsule())
                        .foregroundStyle(Theme.color(s.level))
                } else {
                    Text("—").foregroundStyle(Theme.ink3)
                }
            }
        }
        .foregroundStyle(.primary)
        .accessibilityAddTraits(isSel ? .isSelected : [])
    }

    private func subtitle(_ p: Place, _ s: PlaceSummaryV1?) -> String {
        guard let s else { return p.region.isEmpty ? (p.current ? "My location" : "") : p.region }
        var parts: [String] = []
        if let t = s.bestStart, s.level == .go || s.level == .maybe { parts.append("Best \(Fmt.time(t, s.timezone))") }
        else { parts.append(Fmt.level(s.level)) }
        if let c = s.cloudCover { parts.append("\(c)% cloud") }
        if !p.region.isEmpty { parts.append(p.region) }
        return parts.joined(separator: " · ")
    }
}
