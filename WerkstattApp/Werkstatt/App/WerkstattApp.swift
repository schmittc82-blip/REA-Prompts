import SwiftUI

@main
struct WerkstattApp: App {
    @State private var store = AppStore()

    var body: some Scene {
        WindowGroup {
            RootView()
                .environment(store)
        }
    }
}

struct RootView: View {
    @State private var tab = 0
    @State private var showSettings = false

    var body: some View {
        TabView(selection: $tab) {
            DashboardView(showSettings: $showSettings)
                .tabItem { Label("Übersicht", systemImage: "square.grid.2x2.fill") }
                .tag(0)
            CamerasView()
                .tabItem { Label("Kameras", systemImage: "video.fill") }
                .tag(1)
            SettingsView()
                .tabItem { Label("Geräte", systemImage: "gearshape.fill") }
                .tag(2)
        }
        .onChange(of: showSettings) { _, show in
            if show { tab = 2; showSettings = false }
        }
    }
}
