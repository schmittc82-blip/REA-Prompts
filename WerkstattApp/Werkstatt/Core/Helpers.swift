import Foundation
import Security

// MARK: - Fehler

enum ProviderError: LocalizedError {
    case missingSetting(String)
    case http(Int, String?)
    case unauthorized
    case invalidResponse
    case message(String)

    var errorDescription: String? {
        switch self {
        case .missingSetting(let s): "Bitte „\(s)“ in den Einstellungen ausfüllen."
        case .http(let code, let body): "HTTP \(code)" + (body.map { ": \($0)" } ?? "")
        case .unauthorized: "Anmeldung fehlgeschlagen – Zugangsdaten prüfen."
        case .invalidResponse: "Unerwartete Antwort vom Gerät."
        case .message(let m): m
        }
    }
}

// MARK: - HTTP

/// Kümmert sich um selbstsignierte Zertifikate (lokale Geräte) und Basic/Digest-Auth.
final class ChallengeHandler: NSObject, URLSessionTaskDelegate, @unchecked Sendable {
    let allowInsecure: Bool
    let credential: URLCredential?

    init(allowInsecure: Bool, credential: URLCredential?) {
        self.allowInsecure = allowInsecure
        self.credential = credential
    }

    func urlSession(_ session: URLSession, task: URLSessionTask, didReceive challenge: URLAuthenticationChallenge,
                    completionHandler: @escaping (URLSession.AuthChallengeDisposition, URLCredential?) -> Void) {
        switch challenge.protectionSpace.authenticationMethod {
        case NSURLAuthenticationMethodServerTrust:
            if allowInsecure, let trust = challenge.protectionSpace.serverTrust {
                completionHandler(.useCredential, URLCredential(trust: trust))
            } else {
                completionHandler(.performDefaultHandling, nil)
            }
        case NSURLAuthenticationMethodHTTPBasic, NSURLAuthenticationMethodHTTPDigest:
            if let credential, challenge.previousFailureCount == 0 {
                completionHandler(.useCredential, credential)
            } else {
                completionHandler(.rejectProtectionSpace, nil)
            }
        default:
            completionHandler(.performDefaultHandling, nil)
        }
    }
}

enum HTTP {
    static let session: URLSession = {
        let config = URLSessionConfiguration.ephemeral
        config.timeoutIntervalForRequest = 10
        config.timeoutIntervalForResource = 20
        return URLSession(configuration: config)
    }()

    static func send(_ request: URLRequest, insecure: Bool = false, credential: URLCredential? = nil) async throws -> Data {
        let handler = ChallengeHandler(allowInsecure: insecure, credential: credential)
        let (data, response) = try await session.data(for: request, delegate: handler)
        guard let http = response as? HTTPURLResponse else { throw ProviderError.invalidResponse }
        switch http.statusCode {
        case 200..<300: return data
        case 401, 403: throw ProviderError.unauthorized
        default:
            let body = String(data: data.prefix(160), encoding: .utf8)
            throw ProviderError.http(http.statusCode, body)
        }
    }

    static func get(_ url: URL, headers: [String: String] = [:], insecure: Bool = false,
                    credential: URLCredential? = nil) async throws -> Data {
        var req = URLRequest(url: url)
        headers.forEach { req.setValue($1, forHTTPHeaderField: $0) }
        return try await send(req, insecure: insecure, credential: credential)
    }

    static func postJSON(_ url: URL, body: Any, headers: [String: String] = [:], insecure: Bool = false) async throws -> Data {
        var req = URLRequest(url: url)
        req.httpMethod = "POST"
        req.httpBody = try JSONSerialization.data(withJSONObject: body)
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        headers.forEach { req.setValue($1, forHTTPHeaderField: $0) }
        return try await send(req, insecure: insecure)
    }

    static func postForm(_ url: URL, fields: [String: String], insecure: Bool = false) async throws -> Data {
        var req = URLRequest(url: url)
        req.httpMethod = "POST"
        var allowed = CharacterSet.alphanumerics
        allowed.insert(charactersIn: "-._~")
        req.httpBody = fields
            .map { "\($0)=\($1.addingPercentEncoding(withAllowedCharacters: allowed) ?? $1)" }
            .joined(separator: "&")
            .data(using: .utf8)
        req.setValue("application/x-www-form-urlencoded", forHTTPHeaderField: "Content-Type")
        return try await send(req, insecure: insecure)
    }

    /// Macht aus „192.168.1.5“ oder „http://…“ eine Basis-URL.
    static func baseURL(_ raw: String, defaultScheme: String, fieldName: String = "IP-Adresse") throws -> URL {
        var s = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !s.isEmpty else { throw ProviderError.missingSetting(fieldName) }
        if !s.contains("://") { s = "\(defaultScheme)://\(s)" }
        while s.hasSuffix("/") { s.removeLast() }
        guard let url = URL(string: s) else { throw ProviderError.message("Ungültige Adresse: \(raw)") }
        return url
    }
}

// MARK: - JSON

enum JSON {
    static func parse(_ data: Data) throws -> Any {
        do {
            return try JSONSerialization.jsonObject(with: data, options: [.fragmentsAllowed])
        } catch {
            throw ProviderError.invalidResponse
        }
    }

    /// Liest einen Wert über einen Pfad wie „data.items.0.power“ (Doppelpunkte im Key sind erlaubt).
    static func value(_ path: String, in root: Any?) -> Any? {
        var current = root
        for part in path.split(separator: ".").map(String.init) where !part.isEmpty {
            if let dict = current as? [String: Any] {
                current = dict[part]
            } else if let array = current as? [Any], let i = Int(part), array.indices.contains(i) {
                current = array[i]
            } else {
                return nil
            }
        }
        return current
    }

    static func double(_ v: Any?) -> Double? {
        switch v {
        case let n as NSNumber: n.doubleValue
        case let s as String: Double(s.replacingOccurrences(of: ",", with: ".").filter { "0123456789.-".contains($0) })
        default: nil
        }
    }

    static func double(_ path: String, in root: Any?) -> Double? { double(value(path, in: root)) }
    static func string(_ path: String, in root: Any?) -> String? {
        switch value(path, in: root) {
        case let s as String: s
        case let n as NSNumber: n.stringValue
        default: nil
        }
    }
}

// MARK: - Keychain

enum Keychain {
    private static let service = "Werkstatt"

    private static func account(_ id: UUID, _ key: String) -> String { "\(id.uuidString).\(key)" }

    static func get(integrationID: UUID, key: String) -> String? {
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account(integrationID, key),
            kSecReturnData as String: true,
            kSecMatchLimit as String: kSecMatchLimitOne,
        ]
        var item: CFTypeRef?
        guard SecItemCopyMatching(query as CFDictionary, &item) == errSecSuccess, let data = item as? Data else { return nil }
        return String(data: data, encoding: .utf8)
    }

    static func set(_ value: String?, integrationID: UUID, key: String) {
        let base: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account(integrationID, key),
        ]
        SecItemDelete(base as CFDictionary)
        guard let value, !value.isEmpty else { return }
        var add = base
        add[kSecValueData as String] = Data(value.utf8)
        add[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlock
        SecItemAdd(add as CFDictionary, nil)
    }

    static func deleteAll(integrationID: UUID, keys: [String]) {
        for key in keys { set(nil, integrationID: integrationID, key: key) }
    }
}

// MARK: - Formatierung

enum Fmt {
    static func number(_ v: Double, digits: Int) -> String {
        v.formatted(.number.precision(.fractionLength(digits)))
    }

    static func value(_ v: Double, unit: String) -> String {
        switch unit {
        case "W":
            abs(v) >= 1000 ? "\(number(v / 1000, digits: 2)) kW" : "\(number(v, digits: 0)) W"
        case "Wh":
            abs(v) >= 1_000_000 ? "\(number(v / 1_000_000, digits: 2)) MWh"
                : abs(v) >= 1000 ? "\(number(v / 1000, digits: 1)) kWh" : "\(number(v, digits: 0)) Wh"
        case "°C": "\(number(v, digits: 1)) °C"
        case "%": "\(number(v, digits: 0)) %"
        case "": number(v, digits: v.rounded() == v ? 0 : 2)
        default: "\(number(v, digits: v.rounded() == v ? 0 : 1)) \(unit)"
        }
    }

    static func duration(minutes: Int) -> String {
        let h = minutes / 60, m = minutes % 60
        return h > 0 ? "\(h) h \(m) min" : "\(m) min"
    }
}
