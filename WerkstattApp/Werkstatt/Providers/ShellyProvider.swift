import Foundation

/// Shelly Gen1 (/status), Gen2+/Plus/Pro (/rpc/Shelly.GetStatus) lokal oder über die Shelly Cloud.
actor ShellyProvider: IntegrationProvider {
    let integration: Integration
    init(integration: Integration) { self.integration = integration }

    func fetch() async throws -> Snapshot {
        if integration.setting("mode") == "cloud" {
            return try await fetchCloud()
        }
        return try await fetchLocal()
    }

    // MARK: Lokal

    private func fetchLocal() async throws -> Snapshot {
        let base = try HTTP.baseURL(integration.setting("host"), defaultScheme: "http")
        let password = integration.secret("password")
        let user = integration.setting("username").isEmpty ? "admin" : integration.setting("username")
        let credential = password.isEmpty ? nil : URLCredential(user: user, password: password, persistence: .forSession)

        let status: Any
        do {
            status = try JSON.parse(try await HTTP.get(base.appending(path: "rpc/Shelly.GetStatus"), credential: credential))
        } catch ProviderError.http(404, _) {
            // Gen1-Gerät
            status = try JSON.parse(try await HTTP.get(base.appending(path: "status"), credential: credential))
        }
        return Snapshot(metrics: ShellyParser.metrics(from: status, device: nil, roleOverride: roleOverride))
    }

    // MARK: Cloud

    private func fetchCloud() async throws -> Snapshot {
        let server = try HTTP.baseURL(integration.setting("cloudServer"), defaultScheme: "https", fieldName: "Server-URL")
        let key = integration.secret("authKey")
        guard !key.isEmpty else { throw ProviderError.missingSetting("Auth-Key") }
        let deviceId = integration.setting("deviceId")

        if !deviceId.isEmpty {
            let json = try JSON.parse(try await HTTP.postForm(server.appending(path: "device/status"),
                                                              fields: ["id": deviceId, "auth_key": key]))
            try checkCloud(json)
            let status = JSON.value("data.device_status", in: json)
            var snap = Snapshot(metrics: ShellyParser.metrics(from: status as Any, device: nil, roleOverride: roleOverride))
            if (JSON.value("data.online", in: json) as? Bool) == false { snap.status = .warning("Gerät offline") }
            return snap
        }

        let json = try JSON.parse(try await HTTP.postForm(server.appending(path: "device/all_status"), fields: ["auth_key": key]))
        try checkCloud(json)
        guard let devices = JSON.value("data.devices_status", in: json) as? [String: Any] else { throw ProviderError.invalidResponse }
        var metrics: [Metric] = []
        for (id, status) in devices.sorted(by: { $0.key < $1.key }) {
            let name = JSON.string("_dev_info.code", in: status) ?? JSON.string("getinfo.fw_info.device", in: status) ?? id
            metrics += ShellyParser.metrics(from: status, device: name, roleOverride: roleOverride)
        }
        return Snapshot(metrics: metrics)
    }

    private func checkCloud(_ json: Any) throws {
        if (JSON.value("isok", in: json) as? Bool) == false {
            let errors = (JSON.value("errors", in: json) as? [String: Any])?.map { "\($0): \($1)" }.joined(separator: ", ")
            throw ProviderError.message("Shelly Cloud: \(errors ?? "Fehler")")
        }
    }

    private var roleOverride: MetricRole? {
        MetricRole(rawValue: integration.setting("role"))
    }
}

enum ShellyParser {
    static func metrics(from status: Any, device: String?, roleOverride: MetricRole?) -> [Metric] {
        guard let dict = status as? [String: Any] else { return [] }
        var out: [Metric] = []
        func label(_ s: String) -> String { device.map { "\($0) · \(s)" } ?? s }
        func power(_ name: String, _ v: Double?, defaultRole: MetricRole) {
            guard let v else { return }
            out.append(Metric(label: label(name), value: v, unit: "W", role: roleOverride ?? defaultRole, countsInTotal: true))
        }
        func add(_ name: String, _ v: Double?, _ unit: String, _ role: MetricRole = .info, total: Bool = false) {
            guard let v else { return }
            out.append(Metric(label: label(name), value: v, unit: unit, role: role, countsInTotal: total))
        }
        func state(_ name: String, _ on: Bool?) {
            guard let on else { return }
            out.append(Metric(label: label(name), text: on ? "An" : "Aus"))
        }

        let isGen1 = dict["relays"] != nil || dict["meters"] != nil || dict["emeters"] != nil
        if isGen1 {
            for (i, r) in ((dict["relays"] as? [[String: Any]]) ?? []).enumerated() {
                state("Relais \(i + 1)", r["ison"] as? Bool)
            }
            for (i, m) in ((dict["meters"] as? [[String: Any]]) ?? []).enumerated() {
                power("Leistung \(i + 1)", JSON.double(m["power"]), defaultRole: .consumption)
                add("Energie \(i + 1)", JSON.double(m["total"]).map { $0 / 60 }, "Wh", .energy) // Gen1: Wattminuten
            }
            for (i, m) in ((dict["emeters"] as? [[String: Any]]) ?? []).enumerated() {
                power("Phase \(i + 1)", JSON.double(m["power"]), defaultRole: .grid)
                add("Bezug \(i + 1)", JSON.double(m["total"]), "Wh", .energy)
                add("Einspeisung \(i + 1)", JSON.double(m["total_returned"]), "Wh", .energy)
            }
            add("Temperatur", JSON.double("tmp.tC", in: dict) ?? JSON.double(dict["temperature"]), "°C", .temperature)
            add("Luftfeuchte", JSON.double("hum.value", in: dict), "%", .humidity, total: true)
            return out
        }

        for key in dict.keys.sorted() {
            guard let comp = dict[key] as? [String: Any] else { continue }
            let parts = key.split(separator: ":")
            let type = String(parts.first ?? "")
            let n = (Int(parts.last ?? "") ?? 0) + 1
            switch type {
            case "switch", "pm1", "cover", "light":
                let name = type == "cover" ? "Rollladen \(n)" : "Kanal \(n)"
                state(name, comp["output"] as? Bool)
                if type == "cover", let s = comp["state"] as? String { out.append(Metric(label: label(name), text: s)) }
                power("\(name) Leistung", JSON.double(comp["apower"]), defaultRole: .consumption)
                add("\(name) Energie", JSON.double("aenergy.total", in: comp), "Wh", .energy)
                add("\(name) Temperatur", JSON.double("temperature.tC", in: comp), "°C", .temperature)
            case "em":
                power("Leistung gesamt", JSON.double(comp["total_act_power"]), defaultRole: .grid)
                for (p, name) in [("a", "L1"), ("b", "L2"), ("c", "L3")] {
                    add("\(name)", JSON.double(comp["\(p)_act_power"]), "W")
                }
            case "em1":
                power("Leistung \(n)", JSON.double(comp["act_power"]), defaultRole: .grid)
            case "emdata":
                add("Bezug gesamt", JSON.double(comp["total_act"]), "Wh", .energy)
                add("Einspeisung gesamt", JSON.double(comp["total_act_ret"]), "Wh", .energy)
            case "em1data":
                add("Bezug \(n)", JSON.double(comp["total_act_energy"]), "Wh", .energy)
                add("Einspeisung \(n)", JSON.double(comp["total_act_ret_energy"]), "Wh", .energy)
            case "temperature":
                add("Temperatur \(n)", JSON.double(comp["tC"]), "°C", .temperature)
            case "humidity":
                add("Luftfeuchte \(n)", JSON.double(comp["rh"]), "%", .humidity, total: true)
            case "devicepower":
                add("Batterie", JSON.double("battery.percent", in: comp), "%")
            case "input":
                if let s = comp["state"] as? Bool { state("Eingang \(n)", s) }
            default:
                break
            }
        }
        return out
    }
}
