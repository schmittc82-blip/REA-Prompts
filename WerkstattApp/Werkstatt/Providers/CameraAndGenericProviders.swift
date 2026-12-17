import Foundation
import UIKit

// MARK: - Blink (inoffizielle API, experimentell)

/// Blink bietet keine offizielle API. Diese Umsetzung folgt dem Ablauf, den auch Home-Assistant/blinkpy nutzen,
/// und kann bei Änderungen durch Amazon/Blink brechen.
actor BlinkProvider: IntegrationProvider {
    struct Session: Codable {
        var token: String
        var accountId: Int
        var clientId: Int
        var tier: String
        var verified: Bool
    }

    let integration: Integration
    init(integration: Integration) { self.integration = integration }

    private func baseURL(_ s: Session) -> String { "https://rest-\(s.tier).immedia-semi.com" }

    func fetch() async throws -> Snapshot {
        var session: Session
        if let saved = loadSession() { session = saved } else { session = try await login() }

        if !session.verified {
            let pin = integration.setting("pin")
            guard !pin.isEmpty else {
                return Snapshot(status: .warning("Blink hat einen Code per SMS/E-Mail geschickt – bitte in den Einstellungen als PIN eintragen."))
            }
            do {
                _ = try await HTTP.postJSON(URL(string: "\(baseURL(session))/api/v4/account/\(session.accountId)/client/\(session.clientId)/pin/verify")!,
                                            body: ["pin": pin], headers: ["TOKEN_AUTH": session.token])
            } catch {
                saveSession(nil)
                throw ProviderError.message("PIN wurde nicht akzeptiert – PIN-Feld leeren, speichern und neu anmelden.")
            }
            session.verified = true
            saveSession(session)
        }

        do {
            return try await homescreen(session)
        } catch ProviderError.unauthorized {
            saveSession(nil)
            throw ProviderError.message("Blink-Sitzung abgelaufen – beim nächsten Aktualisieren wird neu angemeldet.")
        }
    }

    private func login() async throws -> Session {
        let email = integration.setting("email")
        let password = integration.secret("password")
        guard !email.isEmpty else { throw ProviderError.missingSetting("E-Mail") }
        guard !password.isEmpty else { throw ProviderError.missingSetting("Passwort") }

        var uniqueId = Keychain.get(integrationID: integration.id, key: "uniqueId") ?? ""
        if uniqueId.isEmpty {
            uniqueId = UUID().uuidString
            Keychain.set(uniqueId, integrationID: integration.id, key: "uniqueId")
        }
        let body: [String: Any] = [
            "email": email, "password": password, "unique_id": uniqueId,
            "device_identifier": "Werkstatt iOS", "client_name": "Werkstatt", "reauth": true,
        ]
        let json = try JSON.parse(try await HTTP.postJSON(URL(string: "https://rest-prod.immedia-semi.com/api/v5/account/login")!, body: body))
        guard let token = JSON.string("auth.token", in: json),
              let accountId = JSON.double("account.account_id", in: json).map(Int.init),
              let clientId = JSON.double("account.client_id", in: json).map(Int.init),
              let tier = JSON.string("account.tier", in: json) else {
            throw ProviderError.message("Blink-Login fehlgeschlagen: \(JSON.string("message", in: json) ?? "unbekannte Antwort")")
        }
        let needsPin = (JSON.value("account.client_verification_required", in: json) as? Bool ?? false)
            || (JSON.value("account.account_verification_required", in: json) as? Bool ?? false)
        let session = Session(token: token, accountId: accountId, clientId: clientId, tier: tier, verified: !needsPin)
        saveSession(session)
        return session
    }

    private func homescreen(_ s: Session) async throws -> Snapshot {
        let headers = ["TOKEN_AUTH": s.token]
        let json = try JSON.parse(try await HTTP.get(URL(string: "\(baseURL(s))/api/v3/accounts/\(s.accountId)/homescreen")!, headers: headers))

        var snap = Snapshot()
        var networkNames: [Int: String] = [:]
        for net in (JSON.value("networks", in: json) as? [[String: Any]]) ?? [] {
            let name = net["name"] as? String ?? "System"
            if let id = JSON.double(net["id"]).map(Int.init) { networkNames[id] = name }
            snap.metrics.append(Metric(label: name, text: (net["armed"] as? Bool ?? false) ? "Scharf" : "Unscharf"))
        }

        let devices = ["cameras", "owls", "doorbells"].flatMap { (JSON.value($0, in: json) as? [[String: Any]]) ?? [] }
        let base = baseURL(s)
        let names = networkNames
        snap.cameras = await withTaskGroup(of: CameraItem.self) { group in
            for cam in devices {
                group.addTask {
                    let id = JSON.string("id", in: cam) ?? UUID().uuidString
                    let name = cam["name"] as? String ?? "Kamera"
                    var subtitle: [String] = []
                    if let net = JSON.double(cam["network_id"]).map(Int.init), let n = names[net] { subtitle.append(n) }
                    if let battery = cam["battery"] as? String { subtitle.append("Akku \(battery == "ok" ? "OK" : battery)") }
                    if let f = JSON.double("signals.temp", in: cam) { subtitle.append("\(Int(((f - 32) * 5 / 9).rounded())) °C") }
                    var image: Data?
                    if let thumb = cam["thumbnail"] as? String, !thumb.isEmpty,
                       let url = URL(string: base + thumb + (thumb.contains("?") ? "" : ".jpg")) {
                        image = try? await HTTP.get(url, headers: headers)
                    }
                    let online = (cam["status"] as? String).map { $0 != "offline" }
                    return CameraItem(id: id, name: name, subtitle: subtitle.joined(separator: " · "), isOnline: online,
                                      imageData: image, capturedAt: (JSON.string("updated_at", in: cam)).flatMap(Self.parseDate))
                }
            }
            var items: [CameraItem] = []
            for await item in group { items.append(item) }
            return items.sorted { $0.name < $1.name }
        }
        return snap
    }

    private static func parseDate(_ s: String) -> Date? { ISO8601DateFormatter().date(from: s) }

    private func loadSession() -> Session? {
        guard let raw = Keychain.get(integrationID: integration.id, key: "session") else { return nil }
        return try? JSONDecoder().decode(Session.self, from: Data(raw.utf8))
    }

    private func saveSession(_ s: Session?) {
        let raw = s.flatMap { try? JSONEncoder().encode($0) }.flatMap { String(data: $0, encoding: .utf8) }
        Keychain.set(raw, integrationID: integration.id, key: "session")
    }
}

// MARK: - IP-Kamera (beliebige Snapshot-URL)

actor IPCameraProvider: IntegrationProvider {
    let integration: Integration
    init(integration: Integration) { self.integration = integration }

    func fetch() async throws -> Snapshot {
        guard let url = URL(string: integration.setting("url")), url.scheme != nil else {
            throw ProviderError.missingSetting("Snapshot-URL")
        }
        let password = integration.secret("password")
        let credential = integration.setting("username").isEmpty ? nil
            : URLCredential(user: integration.setting("username"), password: password, persistence: .forSession)
        let data = try await HTTP.get(url, insecure: integration.setting("insecure") == "true", credential: credential)
        guard UIImage(data: data) != nil else { throw ProviderError.message("Die URL liefert kein Bild.") }
        return Snapshot(cameras: [CameraItem(id: integration.id.uuidString, name: integration.name, isOnline: true,
                                             imageData: data, capturedAt: Date())])
    }
}

// MARK: - Eigene JSON-Quelle

/// Für alles, was eine JSON-Schnittstelle hat (ESPHome, Tasmota, Home Assistant REST, OpenDTU …).
actor GenericJSONProvider: IntegrationProvider {
    let integration: Integration
    init(integration: Integration) { self.integration = integration }

    func fetch() async throws -> Snapshot {
        guard let url = URL(string: integration.setting("url")), url.scheme != nil else { throw ProviderError.missingSetting("URL") }
        var headers: [String: String] = [:]
        if !integration.setting("headerName").isEmpty { headers[integration.setting("headerName")] = integration.secret("headerValue") }
        let json = try JSON.parse(try await HTTP.get(url, headers: headers, insecure: integration.setting("insecure") == "true"))

        var metrics: [Metric] = []
        for line in integration.setting("mappings").split(separator: "\n") {
            let parts = line.split(separator: "|", omittingEmptySubsequences: false).map { $0.trimmingCharacters(in: .whitespaces) }
            guard parts.count >= 2, !parts[1].isEmpty else { continue }
            let unit = parts.count > 2 ? parts[2] : ""
            let role = parts.count > 3 ? MetricRole(rawValue: parts[3]) : nil
            let raw = JSON.value(parts[1], in: json)
            let number: Double? = switch raw {
            case let n as NSNumber where CFGetTypeID(n) != CFBooleanGetTypeID(): n.doubleValue
            case let str as String: Double(str.replacingOccurrences(of: ",", with: "."))
            default: nil
            }
            if let v = number {
                metrics.append(Metric(label: parts[0], value: v, unit: unit, role: role ?? .info, countsInTotal: role != nil))
            } else if let b = raw as? Bool {
                metrics.append(Metric(label: parts[0], text: b ? "An" : "Aus"))
            } else {
                metrics.append(Metric(label: parts[0], text: raw.map { "\($0)" } ?? "–"))
            }
        }
        if metrics.isEmpty { throw ProviderError.message("Keine Werte zugeordnet – Zeilen unter „Werte“ eintragen.") }
        return Snapshot(metrics: metrics)
    }
}
