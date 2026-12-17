import Foundation
import CryptoKit

/// Tuya-Cloud (Smart Life / Klarstein-App). Klarstein-Luftentfeuchter laufen in der Regel über Tuya.
/// Benötigt ein kostenloses Cloud-Projekt auf platform.tuya.com mit verknüpftem App-Konto.
actor TuyaProvider: IntegrationProvider {
    let integration: Integration
    private var accessToken: String?
    private var tokenExpiry = Date.distantPast

    init(integration: Integration) { self.integration = integration }

    func fetch() async throws -> Snapshot {
        let deviceId = integration.setting("deviceId")
        guard !deviceId.isEmpty else { throw ProviderError.missingSetting("Geräte-ID") }
        let json = try await request(path: "/v1.0/devices/\(deviceId)")

        var snap = Snapshot(metrics: [])
        if (JSON.value("result.online", in: json) as? Bool) == false { snap.status = .warning("Gerät offline") }

        let status = (JSON.value("result.status", in: json) as? [[String: Any]]) ?? []
        var power: Bool?
        for item in status {
            guard let code = item["code"] as? String else { continue }
            let value = item["value"]
            switch code {
            case "switch":
                power = value as? Bool
                snap.metrics.append(Metric(label: "Betrieb", text: power == true ? "An" : "Aus"))
            case "humidity_indoor", "humidity_current", "cur_humidity", "humidity_value":
                snap.metrics.append(Metric(label: "Luftfeuchte", value: JSON.double(value), unit: "%", role: .humidity, countsInTotal: true))
            case "dehumidify_set_value", "dehumidify_set_enum", "humidity_set":
                snap.metrics.append(Metric(label: "Ziel-Luftfeuchte", value: JSON.double(value), text: JSON.double(value) == nil ? "\(value ?? "")" : nil, unit: "%"))
            case "temp_indoor", "temp_current", "cur_temp":
                snap.metrics.append(Metric(label: "Temperatur", value: JSON.double(value), unit: "°C", role: .temperature))
            case "mode":
                snap.metrics.append(Metric(label: "Modus", text: Self.translate(value)))
            case "fan_speed_enum", "fan_speed":
                snap.metrics.append(Metric(label: "Lüfter", text: Self.translate(value)))
            case "anion", "child_lock", "uv", "sleep":
                break
            case "fault":
                // Bitmaske; Bit 0 ist bei fast allen Entfeuchtern „Wassertank voll“.
                let bits = Int(JSON.double(value) ?? 0)
                if bits & 0b1 != 0 {
                    snap.status = .warning("Wassertank voll – bitte leeren")
                } else if bits != 0 {
                    snap.status = .warning("Störung (Code \(bits))")
                }
            case "tankfull", "tank_full":
                if value as? Bool == true { snap.status = .warning("Wassertank voll – bitte leeren") }
            default:
                // Unbekannte Datenpunkte anzeigen, damit wir sie später sinnvoll benennen können.
                if let b = value as? Bool {
                    snap.metrics.append(Metric(label: code, text: b ? "An" : "Aus"))
                } else if let d = JSON.double(value) {
                    snap.metrics.append(Metric(label: code, value: d))
                } else if let s = value as? String, s.count < 24 {
                    snap.metrics.append(Metric(label: code, text: s))
                }
            }
        }
        if case .ok = snap.status, power == true { snap.status = .active("Entfeuchtet") }
        return snap
    }

    private static func translate(_ v: Any?) -> String {
        let s = "\(v ?? "–")"
        let map = ["auto": "Automatik", "manual": "Manuell", "sleep": "Nacht", "dry": "Wäsche trocknen", "laundry": "Wäsche trocknen",
                   "continuous": "Dauerbetrieb", "low": "Niedrig", "mid": "Mittel", "middle": "Mittel", "high": "Hoch", "strong": "Stark"]
        return map[s.lowercased()] ?? s
    }

    // MARK: Signierte Anfragen (Tuya OpenAPI, HMAC-SHA256)

    private func request(path: String, retry: Bool = true) async throws -> Any {
        let token = try await validToken()
        let json = try await signedGET(path: path, token: token)
        if (JSON.value("success", in: json) as? Bool) != true {
            let code = JSON.double("code", in: json).map(Int.init)
            if retry, code == 1010 || code == 1011 { // Token abgelaufen/ungültig
                accessToken = nil
                return try await request(path: path, retry: false)
            }
            throw ProviderError.message("Tuya: \(JSON.string("msg", in: json) ?? "Fehler") (\(code ?? 0))")
        }
        return json
    }

    private func validToken() async throws -> String {
        if let accessToken, Date() < tokenExpiry { return accessToken }
        let json = try await signedGET(path: "/v1.0/token?grant_type=1", token: nil)
        guard (JSON.value("success", in: json) as? Bool) == true, let token = JSON.string("result.access_token", in: json) else {
            throw ProviderError.message("Tuya-Login fehlgeschlagen: \(JSON.string("msg", in: json) ?? "Access ID/Secret prüfen")")
        }
        accessToken = token
        tokenExpiry = Date().addingTimeInterval((JSON.double("result.expire_time", in: json) ?? 3600) - 120)
        return token
    }

    private func signedGET(path: String, token: String?) async throws -> Any {
        let clientId = integration.setting("accessId")
        let secret = integration.secret("accessSecret")
        guard !clientId.isEmpty else { throw ProviderError.missingSetting("Access ID") }
        guard !secret.isEmpty else { throw ProviderError.missingSetting("Access Secret") }
        guard let url = URL(string: "https://\(integration.setting("region"))\(path)") else { throw ProviderError.invalidResponse }

        let t = String(Int(Date().timeIntervalSince1970 * 1000))
        let nonce = UUID().uuidString
        let emptyBodyHash = SHA256.hash(data: Data()).map { String(format: "%02x", $0) }.joined()
        let stringToSign = ["GET", emptyBodyHash, "", path].joined(separator: "\n")
        let payload = clientId + (token ?? "") + t + nonce + stringToSign
        let mac = HMAC<SHA256>.authenticationCode(for: Data(payload.utf8), using: SymmetricKey(data: Data(secret.utf8)))
        let sign = mac.map { String(format: "%02X", $0) }.joined()

        var headers = ["client_id": clientId, "sign": sign, "t": t, "nonce": nonce, "sign_method": "HMAC-SHA256"]
        if let token { headers["access_token"] = token }
        return try JSON.parse(try await HTTP.get(url, headers: headers))
    }
}
