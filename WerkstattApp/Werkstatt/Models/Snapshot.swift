import Foundation

/// Momentaufnahme einer Integration nach einer Abfrage.
struct Snapshot: Sendable {
    var status: HealthStatus = .ok
    var metrics: [Metric] = []
    var cameras: [CameraItem] = []
    var progress: ProgressInfo? = nil
    var updatedAt = Date()
}

enum HealthStatus: Sendable, Equatable {
    case ok
    case active(String)    // z. B. „Druckt“
    case warning(String)
    case error(String)

    var message: String? {
        switch self {
        case .ok: nil
        case .active(let m), .warning(let m), .error(let m): m
        }
    }
}

enum MetricRole: String, Sendable {
    case production   // PV-Erzeugung
    case consumption  // Verbrauch
    case grid         // Netz: + Bezug / − Einspeisung
    case humidity
    case temperature
    case energy
    case info
}

struct Metric: Identifiable, Sendable, Hashable {
    var id: String { label }
    var label: String
    var value: Double? = nil
    var text: String? = nil
    var unit: String = ""
    var role: MetricRole = .info
    /// Fließt in die Summen-Kacheln oben im Dashboard ein.
    var countsInTotal = false

    var display: String {
        if let text { return text }
        if let value { return Fmt.value(value, unit: unit) }
        return "–"
    }
}

struct CameraItem: Identifiable, Sendable, Hashable {
    var id: String
    var name: String
    var subtitle: String? = nil
    var isOnline: Bool? = nil
    var imageData: Data? = nil
    var capturedAt: Date? = nil
}

struct ProgressInfo: Sendable, Hashable {
    var fraction: Double
    var label: String
}
