import Foundation

/// Jede Integration liefert bei `fetch()` eine aktuelle Momentaufnahme.
/// Provider sind Actors, damit sie Sitzungen (Tokens, MQTT-Verbindungen) zwischen Abfragen halten können.
protocol IntegrationProvider: Actor {
    func fetch() async throws -> Snapshot
    func shutdown() async
}

extension IntegrationProvider {
    func shutdown() async {}
}

enum ProviderFactory {
    static func make(for integration: Integration) -> any IntegrationProvider {
        switch integration.kind {
        case .bambu: BambuProvider(integration: integration)
        case .sma: SMAProvider(integration: integration)
        case .shelly: ShellyProvider(integration: integration)
        case .tuya: TuyaProvider(integration: integration)
        case .blink: BlinkProvider(integration: integration)
        case .ipCamera: IPCameraProvider(integration: integration)
        case .genericJSON: GenericJSONProvider(integration: integration)
        }
    }
}
