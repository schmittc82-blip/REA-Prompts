import Foundation
import Observation

/// Zentrale Datenhaltung: konfigurierte Integrationen, letzte Messwerte, Aktualisierung.
@Observable
@MainActor
final class AppStore {
    private static let integrationsKey = "integrations.v1"
    private static let intervalKey = "refreshInterval"

    var integrations: [Integration] = [] {
        didSet { persist() }
    }
    var refreshInterval: Double = 15 {
        didSet { UserDefaults.standard.set(refreshInterval, forKey: Self.intervalKey) }
    }
    private(set) var snapshots: [UUID: Snapshot] = [:]
    private(set) var errors: [UUID: String] = [:]
    private(set) var loading: Set<UUID> = []
    private(set) var lastRefresh: Date?
    private(set) var isRefreshing = false

    @ObservationIgnored private var providers: [UUID: any IntegrationProvider] = [:]

    init() {
        if let data = UserDefaults.standard.data(forKey: Self.integrationsKey),
           let saved = try? JSONDecoder().decode([Integration].self, from: data) {
            integrations = saved
        }
        let interval = UserDefaults.standard.double(forKey: Self.intervalKey)
        if interval >= 5 { refreshInterval = interval }
    }

    private func persist() {
        if let data = try? JSONEncoder().encode(integrations) {
            UserDefaults.standard.set(data, forKey: Self.integrationsKey)
        }
    }

    // MARK: Aktualisieren

    func refreshAll() async {
        guard !isRefreshing else { return }
        isRefreshing = true
        defer { isRefreshing = false; lastRefresh = Date() }
        await withTaskGroup(of: Void.self) { group in
            for integration in integrations where integration.isEnabled {
                group.addTask { await self.refresh(integration) }
            }
        }
    }

    func refresh(_ integration: Integration) async {
        let provider = provider(for: integration)
        loading.insert(integration.id)
        defer { loading.remove(integration.id) }
        do {
            let snapshot = try await provider.fetch()
            snapshots[integration.id] = snapshot
            errors[integration.id] = nil
        } catch is CancellationError {
            // Ansicht wurde verlassen – nichts tun
        } catch {
            errors[integration.id] = error.localizedDescription
        }
    }

    /// Einmaliger Verbindungstest mit (noch nicht gespeicherter) Konfiguration.
    func test(_ integration: Integration) async -> Result<Snapshot, Error> {
        let provider = ProviderFactory.make(for: integration)
        defer { Task { await provider.shutdown() } }
        do { return .success(try await provider.fetch()) } catch { return .failure(error) }
    }

    private func provider(for integration: Integration) -> any IntegrationProvider {
        if let p = providers[integration.id] { return p }
        let p = ProviderFactory.make(for: integration)
        providers[integration.id] = p
        return p
    }

    private func dropProvider(_ id: UUID) {
        if let p = providers.removeValue(forKey: id) { Task { await p.shutdown() } }
    }

    // MARK: Bearbeiten

    func save(_ integration: Integration) {
        if let i = integrations.firstIndex(where: { $0.id == integration.id }) {
            integrations[i] = integration
        } else {
            integrations.append(integration)
        }
        dropProvider(integration.id)
        Task { await refresh(integration) }
    }

    func setEnabled(_ id: UUID, _ enabled: Bool) {
        guard let i = integrations.firstIndex(where: { $0.id == id }) else { return }
        integrations[i].isEnabled = enabled
        if !enabled {
            dropProvider(id)
            snapshots[id] = nil
            errors[id] = nil
        } else {
            Task { await refresh(integrations[i]) }
        }
    }

    func delete(_ id: UUID) {
        guard let integration = integrations.first(where: { $0.id == id }) else { return }
        dropProvider(id)
        Keychain.deleteAll(integrationID: id, keys: integration.kind.fields.filter(\.isSecret).map(\.key) + ["session", "uniqueId"])
        integrations.removeAll { $0.id == id }
        snapshots[id] = nil
        errors[id] = nil
    }

    func move(from source: IndexSet, to destination: Int) {
        integrations.move(fromOffsets: source, toOffset: destination)
    }

    // MARK: Auswertungen fürs Dashboard

    private var activeSnapshots: [Snapshot] {
        integrations.filter(\.isEnabled).compactMap { snapshots[$0.id] }
    }

    func total(_ role: MetricRole) -> Double? {
        let values = activeSnapshots.flatMap(\.metrics).filter { $0.countsInTotal && $0.role == role }.compactMap(\.value)
        return values.isEmpty ? nil : values.reduce(0, +)
    }

    func average(_ role: MetricRole) -> Double? {
        let values = activeSnapshots.flatMap(\.metrics).filter { $0.countsInTotal && $0.role == role }.compactMap(\.value)
        return values.isEmpty ? nil : values.reduce(0, +) / Double(values.count)
    }

    var printers: [(Integration, Snapshot)] {
        integrations.filter { $0.isEnabled && $0.kind == .bambu }.compactMap { i in snapshots[i.id].map { (i, $0) } }
    }

    var cameras: [CameraItem] {
        integrations.filter(\.isEnabled).flatMap { snapshots[$0.id]?.cameras ?? [] }
    }

    var problemCount: Int {
        integrations.filter(\.isEnabled).filter { i in
            if errors[i.id] != nil { return true }
            switch snapshots[i.id]?.status {
            case .warning?, .error?: return true
            default: return false
            }
        }.count
    }
}
