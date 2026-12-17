import Foundation

/// Eine konfigurierte Datenquelle (z. B. ein Shelly, der SMA-Wechselrichter, ein Drucker).
struct Integration: Identifiable, Codable, Hashable, Sendable {
    var id = UUID()
    var kind: IntegrationKind
    var name: String
    var settings: [String: String] = [:]
    var isEnabled = true

    func setting(_ key: String) -> String {
        (settings[key] ?? kind.fields.first { $0.key == key }?.defaultValue ?? "")
            .trimmingCharacters(in: .whitespacesAndNewlines)
    }

    func secret(_ key: String) -> String {
        Keychain.get(integrationID: id, key: key) ?? ""
    }
}

enum IntegrationKind: String, Codable, CaseIterable, Identifiable, Sendable {
    case bambu, sma, shelly, tuya, blink, ipCamera, genericJSON

    var id: String { rawValue }

    var title: String {
        switch self {
        case .bambu: "Bambu Lab Drucker"
        case .sma: "SMA (PV / Wechselrichter)"
        case .shelly: "Shelly"
        case .tuya: "Klarstein / Tuya (Luftentfeuchter …)"
        case .blink: "Blink Kameras"
        case .ipCamera: "IP-Kamera (Snapshot-URL)"
        case .genericJSON: "Eigene JSON-Quelle"
        }
    }

    var systemImage: String {
        switch self {
        case .bambu: "printer.fill"
        case .sma: "sun.max.fill"
        case .shelly: "powerplug.fill"
        case .tuya: "humidity.fill"
        case .blink: "video.fill"
        case .ipCamera: "web.camera.fill"
        case .genericJSON: "curlybraces"
        }
    }

    var fields: [FieldSpec] {
        switch self {
        case .bambu:
            [
                FieldSpec(key: "host", label: "IP-Adresse", placeholder: "192.168.1.50", keyboard: .url),
                FieldSpec(key: "serial", label: "Seriennummer", placeholder: "z. B. 0948AB…",
                          help: "Am Drucker unter Einstellungen → Gerät oder in Bambu Handy."),
                FieldSpec(key: "accessCode", label: "LAN-Zugangscode", kind: .secret,
                          help: "Am Drucker unter Einstellungen → Netzwerk/LAN. Je nach Firmware muss der Entwicklermodus (LAN-Modus) aktiv sein."),
                FieldSpec(key: "camera", label: "Kamera", kind: .choice([
                    .init(value: "none", label: "Keine"),
                    .init(value: "jpeg", label: "A-/P1-Serie (Port 6000)"),
                ]), defaultValue: "none",
                          help: "Die H2-/X1-Serie streamt per RTSPS – das kann die App (noch) nicht anzeigen."),
            ]
        case .sma:
            [
                FieldSpec(key: "mode", label: "Gerätetyp", kind: .choice([
                    .init(value: "webconnect", label: "Sunny Boy / Tripower (WebConnect)"),
                    .init(value: "ennexos", label: "ennexOS (Tripower X, Data Manager, Home Manager 2.0)"),
                ]), defaultValue: "webconnect"),
                FieldSpec(key: "host", label: "IP-Adresse", placeholder: "192.168.1.20", keyboard: .url),
                FieldSpec(key: "userGroup", label: "Benutzergruppe", kind: .choice([
                    .init(value: "usr", label: "Benutzer"),
                    .init(value: "istl", label: "Installateur"),
                ]), defaultValue: "usr", showIf: ("mode", "webconnect")),
                FieldSpec(key: "username", label: "Benutzername", showIf: ("mode", "ennexos")),
                FieldSpec(key: "password", label: "Passwort", kind: .secret),
            ]
        case .shelly:
            [
                FieldSpec(key: "mode", label: "Verbindung", kind: .choice([
                    .init(value: "local", label: "Lokal (IP im WLAN)"),
                    .init(value: "cloud", label: "Shelly Cloud"),
                ]), defaultValue: "local"),
                FieldSpec(key: "host", label: "IP-Adresse", placeholder: "192.168.1.30", keyboard: .url, showIf: ("mode", "local")),
                FieldSpec(key: "username", label: "Benutzer (falls Passwort gesetzt)", placeholder: "admin", showIf: ("mode", "local")),
                FieldSpec(key: "password", label: "Passwort", kind: .secret, showIf: ("mode", "local")),
                FieldSpec(key: "cloudServer", label: "Server-URL", placeholder: "https://shelly-xx-eu.shelly.cloud", keyboard: .url,
                          showIf: ("mode", "cloud"), help: "Shelly App → Benutzereinstellungen → Cloud-Autorisierungsschlüssel."),
                FieldSpec(key: "authKey", label: "Auth-Key", kind: .secret, showIf: ("mode", "cloud")),
                FieldSpec(key: "deviceId", label: "Geräte-ID (leer = alle)", showIf: ("mode", "cloud")),
                FieldSpec(key: "role", label: "Leistung zählt als", kind: .choice([
                    .init(value: "auto", label: "Automatisch"),
                    .init(value: "consumption", label: "Verbrauch"),
                    .init(value: "grid", label: "Netz (Bezug/Einspeisung)"),
                    .init(value: "production", label: "Erzeugung (z. B. Balkonkraftwerk)"),
                ]), defaultValue: "auto"),
            ]
        case .tuya:
            [
                FieldSpec(key: "region", label: "Rechenzentrum", kind: .choice([
                    .init(value: "openapi.tuyaeu.com", label: "Europa"),
                    .init(value: "openapi.tuyaus.com", label: "USA"),
                    .init(value: "openapi.tuyacn.com", label: "China"),
                    .init(value: "openapi.tuyain.com", label: "Indien"),
                ]), defaultValue: "openapi.tuyaeu.com"),
                FieldSpec(key: "accessId", label: "Access ID", help: "Aus deinem Cloud-Projekt auf platform.tuya.com (Anleitung im README)."),
                FieldSpec(key: "accessSecret", label: "Access Secret", kind: .secret),
                FieldSpec(key: "deviceId", label: "Geräte-ID"),
            ]
        case .blink:
            [
                FieldSpec(key: "email", label: "E-Mail", keyboard: .email),
                FieldSpec(key: "password", label: "Passwort", kind: .secret),
                FieldSpec(key: "pin", label: "Bestätigungs-PIN",
                          help: "Nur nötig, wenn Blink beim ersten Login einen Code per SMS/E-Mail schickt."),
            ]
        case .ipCamera:
            [
                FieldSpec(key: "url", label: "Snapshot-URL", placeholder: "http://192.168.1.40/snapshot.jpg", keyboard: .url),
                FieldSpec(key: "username", label: "Benutzer"),
                FieldSpec(key: "password", label: "Passwort", kind: .secret),
                FieldSpec(key: "insecure", label: "Selbstsignierte Zertifikate erlauben", kind: .toggle, defaultValue: "true"),
            ]
        case .genericJSON:
            [
                FieldSpec(key: "url", label: "URL", placeholder: "http://192.168.1.60/api/status", keyboard: .url),
                FieldSpec(key: "headerName", label: "Header-Name (optional)", placeholder: "Authorization"),
                FieldSpec(key: "headerValue", label: "Header-Wert", kind: .secret),
                FieldSpec(key: "mappings", label: "Werte", kind: .multiline,
                          placeholder: "Leistung | data.power | W | consumption\nTemperatur | sensors.0.temp | °C",
                          help: "Pro Zeile: Bezeichnung | Pfad | Einheit | Rolle (optional: production, consumption, grid, humidity)"),
                FieldSpec(key: "insecure", label: "Selbstsignierte Zertifikate erlauben", kind: .toggle, defaultValue: "true"),
            ]
        }
    }
}

struct FieldSpec: Identifiable {
    enum Kind {
        case text, secret, toggle, multiline
        case choice([Choice])
    }
    enum Keyboard { case normal, url, email }
    struct Choice: Hashable { let value: String; let label: String }

    let key: String
    let label: String
    var kind: Kind = .text
    var placeholder: String = ""
    var keyboard: Keyboard = .normal
    var defaultValue: String = ""
    var showIf: (key: String, value: String)? = nil
    var help: String? = nil

    var id: String { key }

    init(key: String, label: String, kind: Kind = .text, placeholder: String = "", keyboard: Keyboard = .normal,
         defaultValue: String = "", showIf: (String, String)? = nil, help: String? = nil) {
        self.key = key
        self.label = label
        self.kind = kind
        self.placeholder = placeholder
        self.keyboard = keyboard
        self.defaultValue = defaultValue
        self.showIf = showIf.map { (key: $0.0, value: $0.1) }
        self.help = help
    }

    var isSecret: Bool { if case .secret = kind { true } else { false } }
}
