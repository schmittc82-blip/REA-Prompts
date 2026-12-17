import SwiftUI

struct DashboardView: View {
    @Environment(AppStore.self) private var store
    @Environment(\.scenePhase) private var scenePhase
    @Binding var showSettings: Bool
    @State private var fullscreenCamera: CameraItem?

    var body: some View {
        NavigationStack {
            ScrollView {
                if store.integrations.isEmpty {
                    ContentUnavailableView {
                        Label("Noch keine Geräte", systemImage: "wrench.and.screwdriver")
                    } description: {
                        Text("Füge Drucker, PV-Anlage, Shellys, Luftentfeuchter und Kameras hinzu.")
                    } actions: {
                        Button("Gerät hinzufügen") { showSettings = true }
                            .buttonStyle(.borderedProminent)
                    }
                    .padding(.top, 80)
                } else {
                    VStack(alignment: .leading, spacing: 20) {
                        SummaryGrid()

                        if !store.printers.isEmpty {
                            SectionTitle("Drucker")
                            ForEach(store.printers.map { $0.0 }) { integration in
                                IntegrationCard(integration: integration)
                            }
                        }

                        if !store.cameras.isEmpty {
                            SectionTitle("Kameras")
                            ScrollView(.horizontal, showsIndicators: false) {
                                HStack(spacing: 12) {
                                    ForEach(store.cameras) { camera in
                                        CameraTile(camera: camera)
                                            .frame(width: 220)
                                            .onTapGesture { fullscreenCamera = camera }
                                    }
                                }
                            }
                        }

                        let others = store.integrations.filter { $0.isEnabled && $0.kind != .bambu && !$0.kind.isCameraOnly }
                        if !others.isEmpty {
                            SectionTitle("Energie & Klima")
                            ForEach(others) { IntegrationCard(integration: $0) }
                        }

                        let cameraSources = store.integrations.filter { $0.isEnabled && $0.kind.isCameraOnly && store.errors[$0.id] != nil }
                        ForEach(cameraSources) { IntegrationCard(integration: $0) }
                    }
                    .padding()
                }
            }
            .background(Color(.systemGroupedBackground))
            .navigationTitle("Werkstatt")
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    if store.isRefreshing {
                        ProgressView()
                    } else {
                        Button { Task { await store.refreshAll() } } label: { Image(systemName: "arrow.clockwise") }
                    }
                }
                ToolbarItem(placement: .topBarLeading) {
                    if let last = store.lastRefresh {
                        Text(last, style: .time).font(.caption).foregroundStyle(.secondary)
                    }
                }
            }
            .refreshable { await store.refreshAll() }
            .task(id: scenePhase) {
                guard scenePhase == .active else { return }
                while !Task.isCancelled {
                    await store.refreshAll()
                    try? await Task.sleep(for: .seconds(store.refreshInterval))
                }
            }
            .fullScreenCover(item: $fullscreenCamera) { CameraFullscreen(camera: $0) }
        }
    }
}

extension IntegrationKind {
    var isCameraOnly: Bool { self == .blink || self == .ipCamera }
}

private struct SectionTitle: View {
    let text: String
    init(_ text: String) { self.text = text }
    var body: some View {
        Text(text).font(.title3.bold()).padding(.top, 4)
    }
}

// MARK: - Summen-Kacheln

private struct SummaryGrid: View {
    @Environment(AppStore.self) private var store

    var body: some View {
        LazyVGrid(columns: [GridItem(.adaptive(minimum: 150), spacing: 12)], spacing: 12) {
            if let pv = store.total(.production) {
                SummaryTile(title: "PV-Erzeugung", value: Fmt.value(pv, unit: "W"), icon: "sun.max.fill", tint: .orange)
            }
            if let use = store.total(.consumption) {
                SummaryTile(title: "Verbrauch", value: Fmt.value(use, unit: "W"), icon: "bolt.fill", tint: .blue)
            }
            if let grid = store.total(.grid) {
                SummaryTile(title: grid >= 0 ? "Netzbezug" : "Einspeisung", value: Fmt.value(abs(grid), unit: "W"),
                            icon: grid >= 0 ? "arrow.down.to.line" : "arrow.up.to.line", tint: grid >= 0 ? .red : .green)
            }
            if let hum = store.average(.humidity) {
                SummaryTile(title: "Luftfeuchte", value: Fmt.value(hum, unit: "%"), icon: "humidity.fill",
                            tint: hum > 60 ? .red : hum > 50 ? .orange : .teal)
            }
            if !store.printers.isEmpty {
                let active = store.printers.filter { if case .active = $0.1.status { true } else { false } }.count
                SummaryTile(title: "Drucker aktiv", value: "\(active) / \(store.printers.count)", icon: "printer.fill", tint: .purple)
            }
            SummaryTile(title: "Hinweise", value: "\(store.problemCount)",
                        icon: store.problemCount == 0 ? "checkmark.seal.fill" : "exclamationmark.triangle.fill",
                        tint: store.problemCount == 0 ? .green : .yellow)
        }
    }
}

private struct SummaryTile: View {
    let title: String
    let value: String
    let icon: String
    let tint: Color

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Label(title, systemImage: icon)
                .font(.caption.weight(.semibold))
                .foregroundStyle(tint)
            Text(value)
                .font(.title2.bold().monospacedDigit())
                .contentTransition(.numericText())
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding()
        .background(.background, in: RoundedRectangle(cornerRadius: 16))
    }
}

// MARK: - Karte pro Integration

struct IntegrationCard: View {
    @Environment(AppStore.self) private var store
    let integration: Integration

    var body: some View {
        let snapshot = store.snapshots[integration.id]
        let error = store.errors[integration.id]

        VStack(alignment: .leading, spacing: 12) {
            HStack {
                Image(systemName: integration.kind.systemImage)
                    .foregroundStyle(.tint)
                    .frame(width: 28)
                Text(integration.name).font(.headline)
                Spacer()
                if store.loading.contains(integration.id) { ProgressView().controlSize(.small) }
                StatusBadge(status: error.map { HealthStatus.error($0) } ?? snapshot?.status)
            }

            if let message = error ?? snapshot?.status.message {
                Text(message)
                    .font(.footnote)
                    .foregroundStyle(error != nil ? .red : .secondary)
            }

            if let progress = snapshot?.progress {
                VStack(alignment: .leading, spacing: 4) {
                    ProgressView(value: progress.fraction).tint(.purple)
                    Text(progress.label).font(.caption).foregroundStyle(.secondary)
                }
            }

            if let metrics = snapshot?.metrics, !metrics.isEmpty {
                LazyVGrid(columns: [GridItem(.flexible(), alignment: .leading), GridItem(.flexible(), alignment: .leading)],
                          alignment: .leading, spacing: 10) {
                    ForEach(metrics) { metric in
                        VStack(alignment: .leading, spacing: 2) {
                            Text(metric.label).font(.caption).foregroundStyle(.secondary).lineLimit(1)
                            Text(metric.display).font(.callout.weight(.medium).monospacedDigit()).lineLimit(2)
                        }
                    }
                }
            } else if snapshot == nil && error == nil {
                Text("Wird geladen …").font(.footnote).foregroundStyle(.secondary)
            }
        }
        .padding()
        .background(.background, in: RoundedRectangle(cornerRadius: 16))
    }
}

struct StatusBadge: View {
    let status: HealthStatus?

    var body: some View {
        let (color, text): (Color, String) = switch status {
        case .ok?: (.green, "OK")
        case .active?: (.purple, "Aktiv")
        case .warning?: (.orange, "Hinweis")
        case .error?: (.red, "Fehler")
        case nil: (.gray, "–")
        }
        Text(text)
            .font(.caption2.bold())
            .padding(.horizontal, 8)
            .padding(.vertical, 3)
            .background(color.opacity(0.15), in: Capsule())
            .foregroundStyle(color)
    }
}
