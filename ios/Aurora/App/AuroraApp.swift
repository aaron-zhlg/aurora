import SwiftUI

@main
struct AuroraApp: App {
    @State private var store = AppStore()

    var body: some Scene {
        WindowGroup {
            RootView()
                .environment(store)
                .preferredColorScheme(.dark)
                .tint(Theme.aurora)
        }
    }
}

struct RootView: View {
    @Environment(AppStore.self) private var store
    @Environment(\.scenePhase) private var phase
    @State private var tab: Tab = .forecast

    enum Tab: Hashable { case forecast, sky, places }

    var body: some View {
        TabView(selection: $tab) {
            NavigationStack { ForecastScreen() }
                .tabItem { Label("Forecast", systemImage: "sparkles") }
                .tag(Tab.forecast)
            NavigationStack { SkyScreen() }
                .tabItem { Label("Sky", systemImage: "globe.europe.africa") }
                .tag(Tab.sky)
            NavigationStack { PlacesScreen(onPick: { tab = .forecast }) }
                .tabItem { Label("Places", systemImage: "mappin.and.ellipse") }
                .tag(Tab.places)
        }
        .task { await store.start() }
        .onChange(of: phase) { _, now in
            if now == .active { Task { await store.refreshIfStale() } }
        }
    }
}
