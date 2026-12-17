import Foundation

/// SMA-Wechselrichter über die lokale Weboberfläche.
/// - WebConnect: Sunny Boy / Sunny Tripower (ältere Generation), /dyn/login.json + /dyn/getValues.json
/// - ennexOS: Sunny Tripower X, Data Manager, Home Manager 2.0, /api/v1/…
actor SMAProvider: IntegrationProvider {
    let integration: Integration
    private var sid: String?
    private var token: String?

    init(integration: Integration) { self.integration = integration }

    func fetch() async throws -> Snapshot {
        let base = try HTTP.baseURL(integration.setting("host"), defaultScheme: "https")
        guard !integration.secret("password").isEmpty else { throw ProviderError.missingSetting("Passwort") }
        if integration.setting("mode") == "ennexos" {
            return try await withRelogin { try await self.fetchEnnexOS(base) }
        }
        return try await withRelogin { try await self.fetchWebConnect(base) }
    }

    private func withRelogin(_ body: () async throws -> Snapshot) async throws -> Snapshot {
        do {
            return try await body()
        } catch ProviderError.unauthorized {
            sid = nil
            token = nil
            return try await body()
        }
    }

    // MARK: WebConnect

    private enum Key {
        static let acPower = "6100_40263F00"     // GridMs.TotW
        static let dcPower = "6380_40251E00"     // DcMs.Watt (je String)
        static let totalYield = "6400_00260100"  // Metering.TotWhOut
        static let dayYield = "6400_00262200"    // Metering.DyWhOut
        static let health = "6180_08214800"      // Operation.Health
    }

    private func fetchWebConnect(_ base: URL) async throws -> Snapshot {
        if sid == nil { sid = try await loginWebConnect(base) }
        let url = base.appending(path: "dyn/getValues.json").appending(queryItems: [URLQueryItem(name: "sid", value: sid)])
        let body: [String: Any] = ["destDev": [], "keys": [Key.acPower, Key.dcPower, Key.totalYield, Key.dayYield, Key.health]]
        let json = try JSON.parse(try await HTTP.postJSON(url, body: body, insecure: true))
        if JSON.double("err", in: json) == 401 { throw ProviderError.unauthorized }
        guard let result = JSON.value("result", in: json) as? [String: Any], let device = result.values.first else {
            throw ProviderError.invalidResponse
        }

        func values(_ key: String) -> [Any] {
            // Struktur: { "<key>": { "1": [ { "val": … }, … ] } }
            (JSON.value("\(key).1", in: device) as? [Any]) ?? []
        }
        func first(_ key: String) -> Double? { JSON.double("val", in: values(key).first) }

        var metrics: [Metric] = []
        // Nachts liefert SMA „null“ für die Leistung → 0 W
        metrics.append(Metric(label: "PV-Leistung (AC)", value: first(Key.acPower) ?? 0, unit: "W", role: .production, countsInTotal: true))
        let dc = values(Key.dcPower).compactMap { JSON.double("val", in: $0) }
        for (i, w) in dc.enumerated() where dc.count > 1 {
            metrics.append(Metric(label: "String \(i + 1)", value: w, unit: "W"))
        }
        if let d = first(Key.dayYield) { metrics.append(Metric(label: "Ertrag heute", value: d, unit: "Wh", role: .energy)) }
        if let t = first(Key.totalYield) { metrics.append(Metric(label: "Ertrag gesamt", value: t, unit: "Wh", role: .energy)) }

        var status = HealthStatus.ok
        if let tag = JSON.double("val.0.tag", in: values(Key.health).first).map(Int.init) {
            switch tag {
            case 307: break
            case 455: status = .warning("Wechselrichter meldet Warnung")
            case 35: status = .error("Wechselrichter meldet Fehler")
            case 303: status = .warning("Wechselrichter aus")
            default: break
            }
        }
        return Snapshot(status: status, metrics: metrics)
    }

    private func loginWebConnect(_ base: URL) async throws -> String {
        let body = ["right": integration.setting("userGroup"), "pass": integration.secret("password")]
        let json = try JSON.parse(try await HTTP.postJSON(base.appending(path: "dyn/login.json"), body: body, insecure: true))
        if let sid = JSON.string("result.sid", in: json) { return sid }
        switch JSON.double("err", in: json).map(Int.init) {
        case 503?: throw ProviderError.message("Zu viele offene Sitzungen am Wechselrichter – in ein paar Minuten erneut versuchen.")
        case 401?, 0?: throw ProviderError.unauthorized
        case let code?: throw ProviderError.message("SMA-Login fehlgeschlagen (Code \(code))")
        case nil: throw ProviderError.unauthorized
        }
    }

    // MARK: ennexOS

    private func fetchEnnexOS(_ base: URL) async throws -> Snapshot {
        if token == nil {
            let json = try JSON.parse(try await HTTP.postForm(base.appending(path: "api/v1/token"), fields: [
                "grant_type": "password",
                "username": integration.setting("username"),
                "password": integration.secret("password"),
            ], insecure: true))
            guard let t = JSON.string("access_token", in: json) else { throw ProviderError.unauthorized }
            token = t
        }
        let data = try await HTTP.postJSON(base.appending(path: "api/v1/measurements/live"),
                                           body: [["componentId": "IGULD:SELF"]],
                                           headers: ["Authorization": "Bearer \(token ?? "")"], insecure: true)
        guard let channels = try JSON.parse(data) as? [[String: Any]] else { throw ProviderError.invalidResponse }

        var values: [String: Double] = [:]
        for ch in channels {
            guard let id = ch["channelId"] as? String, let v = JSON.double("values.0.value", in: ch) else { continue }
            values[id] = v
        }

        let known: [(String, String, String, MetricRole, Bool)] = [
            ("Measurement.GridMs.TotW.Pv", "PV-Leistung", "W", .production, true),
            ("Measurement.Metering.GridMs.TotWIn", "Netzbezug", "W", .info, false),
            ("Measurement.Metering.GridMs.TotWOut", "Einspeisung", "W", .info, false),
            ("Measurement.GridMs.TotW.Cns", "Hausverbrauch", "W", .info, false),
            ("Measurement.Bat.ChaStt", "Batterie", "%", .info, false),
            ("Measurement.Metering.PvGen.PvWh", "PV-Ertrag gesamt", "Wh", .energy, false),
        ]
        var metrics: [Metric] = []
        for (id, label, unit, role, total) in known {
            if let v = values.removeValue(forKey: id) {
                metrics.append(Metric(label: label, value: v, unit: unit, role: role, countsInTotal: total))
            }
        }
        if let inW = metrics.first(where: { $0.label == "Netzbezug" })?.value,
           let outW = metrics.first(where: { $0.label == "Einspeisung" })?.value {
            metrics.append(Metric(label: "Netz (Saldo)", value: inW - outW, unit: "W", role: .grid, countsInTotal: true))
        }
        // Unbekannte Kanäle trotzdem anzeigen (gekürzt), damit man sie später zuordnen kann.
        for (id, v) in values.sorted(by: { $0.key < $1.key }).prefix(8) {
            let short = id.replacingOccurrences(of: "Measurement.", with: "")
            metrics.append(Metric(label: short, value: v, unit: id.hasSuffix("W") ? "W" : ""))
        }
        return Snapshot(metrics: metrics)
    }
}
