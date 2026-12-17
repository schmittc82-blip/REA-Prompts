import Foundation

/// Bambu-Lab-Drucker (z. B. H2C, A2L, A1, P1S, X1C) über die lokale MQTT-Schnittstelle (Port 8883).
/// Die Verbindung bleibt offen; der Drucker schickt laufend Teil-Updates, die hier zusammengeführt werden.
actor BambuProvider: IntegrationProvider {
    let integration: Integration
    private var mqtt: MiniMQTT?
    private var state: [String: Any] = [:]
    private var isConnected = false
    private var lastError: String?
    private var lastPushall = Date.distantPast
    private var cameraImage: Data?
    private var cameraError: String?

    init(integration: Integration) { self.integration = integration }

    private var serial: String { integration.setting("serial").uppercased() }

    func fetch() async throws -> Snapshot {
        let host = integration.setting("host")
        guard !host.isEmpty else { throw ProviderError.missingSetting("IP-Adresse") }
        guard !serial.isEmpty else { throw ProviderError.missingSetting("Seriennummer") }
        let code = integration.secret("accessCode")
        guard !code.isEmpty else { throw ProviderError.missingSetting("LAN-Zugangscode") }

        if mqtt == nil { connect(host: host, code: code) }

        // Beim ersten Abruf kurz auf den vollständigen Status warten.
        var waited = 0.0
        while state.isEmpty && lastError == nil && waited < 8 {
            try await Task.sleep(for: .milliseconds(250))
            waited += 0.25
        }
        if state.isEmpty {
            throw ProviderError.message(lastError ?? "Drucker antwortet nicht (IP, LAN-Modus/Entwicklermodus prüfen)")
        }
        // Vollständigen Status höchstens alle 5 Minuten anfordern (schont v. a. die A-/P-Serie).
        if isConnected && Date().timeIntervalSince(lastPushall) > 300 { requestPushall() }

        if integration.setting("camera") == "jpeg" {
            do {
                cameraImage = try await BambuCamera.fetchFrame(host: host, accessCode: code)
                cameraError = nil
            } catch {
                cameraError = error.localizedDescription
            }
        }

        var snap = makeSnapshot()
        if !isConnected, let lastError { snap.status = .warning("Verbindung unterbrochen: \(lastError)") }
        return snap
    }

    func shutdown() async {
        mqtt?.close()
        mqtt = nil
    }

    // MARK: MQTT

    private func connect(host: String, code: String) {
        lastError = nil
        let client = MiniMQTT(host: host, port: 8883) { [weak self] event in
            Task { await self?.handle(event) }
        }
        mqtt = client
        client.start(clientId: "werkstatt-\(UUID().uuidString.prefix(8))", username: "bblp", password: code)
    }

    private func handle(_ event: MiniMQTT.Event) {
        switch event {
        case .connected:
            isConnected = true
            lastError = nil
            mqtt?.subscribe("device/\(serial)/report")
            requestPushall()
        case .message(_, let payload):
            guard let json = try? JSONSerialization.jsonObject(with: payload) as? [String: Any],
                  let print = json["print"] as? [String: Any] else { return }
            state.merge(print) { _, new in new }
        case .closed(let reason):
            isConnected = false
            lastError = reason ?? "Verbindung geschlossen"
            mqtt = nil // beim nächsten Abruf neu verbinden
        }
    }

    private func requestPushall() {
        lastPushall = Date()
        let cmd: [String: Any] = ["pushing": ["sequence_id": "0", "command": "pushall", "version": 1, "push_target": 1]]
        guard let payload = try? JSONSerialization.data(withJSONObject: cmd) else { return }
        mqtt?.publish("device/\(serial)/request", payload: payload)
    }

    // MARK: Auswertung

    private func makeSnapshot() -> Snapshot {
        var snap = Snapshot()
        let gcodeState = (state["gcode_state"] as? String ?? "").uppercased()
        let percent = JSON.double(state["mc_percent"])
        let remaining = JSON.double(state["mc_remaining_time"]).map(Int.init)
        let job = (state["subtask_name"] as? String).flatMap { $0.isEmpty ? nil : $0 }

        let stateText: String = switch gcodeState {
        case "IDLE": "Bereit"
        case "PREPARE": "Vorbereitung"
        case "SLICING": "Slicen"
        case "RUNNING": "Druckt"
        case "PAUSE": "Pausiert"
        case "FINISH": "Fertig"
        case "FAILED": "Fehlgeschlagen"
        default: gcodeState.isEmpty ? "Unbekannt" : gcodeState.capitalized
        }
        snap.metrics.append(Metric(label: "Status", text: stateText))

        let printing = ["RUNNING", "PREPARE", "PAUSE", "SLICING"].contains(gcodeState)
        if printing {
            if let job { snap.metrics.append(Metric(label: "Auftrag", text: job)) }
            if let remaining { snap.metrics.append(Metric(label: "Restzeit", text: Fmt.duration(minutes: remaining))) }
            if let layer = JSON.double(state["layer_num"]), let total = JSON.double(state["total_layer_num"]), total > 0 {
                snap.metrics.append(Metric(label: "Schicht", text: "\(Int(layer)) / \(Int(total))"))
            }
            if let percent {
                var label = "\(Int(percent)) %"
                if let remaining {
                    let end = Date().addingTimeInterval(Double(remaining) * 60)
                    label += " · fertig ca. \(end.formatted(date: .omitted, time: .shortened))"
                }
                snap.progress = ProgressInfo(fraction: percent / 100, label: label)
            }
        } else if gcodeState == "FINISH", let job {
            snap.metrics.append(Metric(label: "Zuletzt", text: job))
        }

        // Temperaturen: klassische Felder (A1/P1/X1) oder neue Struktur der H2-Serie.
        if let nozzle = JSON.double(state["nozzle_temper"]) {
            snap.metrics.append(tempMetric("Düse", nozzle, JSON.double(state["nozzle_target_temper"])))
        } else if let extruders = JSON.value("device.extruder.info", in: state) as? [[String: Any]] {
            for (i, ex) in extruders.enumerated() {
                guard let packed = JSON.double(ex["temp"]).map(Int.init) else { continue }
                let name = extruders.count > 1 ? (i == 0 ? "Düse rechts" : "Düse links") : "Düse"
                snap.metrics.append(tempMetric(name, Double(packed & 0xFFFF), Double(packed >> 16)))
            }
        }
        if let bed = JSON.double(state["bed_temper"]) {
            snap.metrics.append(tempMetric("Bett", bed, JSON.double(state["bed_target_temper"])))
        } else if let packed = JSON.double("device.bed.info.temp", in: state).map(Int.init) {
            snap.metrics.append(tempMetric("Bett", Double(packed & 0xFFFF), Double(packed >> 16)))
        }
        if let chamber = JSON.double(state["chamber_temper"]), chamber > 0 {
            snap.metrics.append(Metric(label: "Kammer", value: chamber, unit: "°C", role: .temperature))
        } else if let packed = JSON.double("device.ctc.info.temp", in: state).map(Int.init), packed > 0 {
            snap.metrics.append(Metric(label: "Kammer", value: Double(packed & 0xFFFF), unit: "°C", role: .temperature))
        }

        if let filament = activeFilament() { snap.metrics.append(Metric(label: "Filament", text: filament)) }
        if let wifi = state["wifi_signal"] as? String { snap.metrics.append(Metric(label: "WLAN", text: wifi)) }

        // Status
        let errorCode = JSON.double(state["print_error"]).map(Int.init) ?? 0
        let hmsCount = (state["hms"] as? [Any])?.count ?? 0
        switch gcodeState {
        case "FAILED": snap.status = .error("Druck fehlgeschlagen")
        case "PAUSE": snap.status = .warning("Druck pausiert")
        case "RUNNING", "PREPARE", "SLICING": snap.status = .active("\(stateText) \(percent.map { "\(Int($0)) %" } ?? "")")
        default: snap.status = .ok
        }
        if errorCode != 0 {
            snap.status = .warning("Fehlercode \(String(format: "%08X", errorCode))")
        } else if hmsCount > 0, case .ok = snap.status {
            snap.status = .warning("\(hmsCount) Hinweis(e) am Drucker")
        }

        if integration.setting("camera") == "jpeg" {
            snap.cameras = [CameraItem(id: integration.id.uuidString, name: integration.name,
                                       subtitle: cameraError ?? stateText, isOnline: cameraImage != nil,
                                       imageData: cameraImage, capturedAt: cameraImage == nil ? nil : Date())]
        }
        return snap
    }

    private func tempMetric(_ name: String, _ current: Double, _ target: Double?) -> Metric {
        if let target, target > 0 {
            return Metric(label: name, text: "\(Fmt.number(current, digits: 0)) / \(Fmt.number(target, digits: 0)) °C", role: .temperature)
        }
        return Metric(label: name, value: current, unit: "°C", role: .temperature)
    }

    private func activeFilament() -> String? {
        guard let trayNow = JSON.string("ams.tray_now", in: state), let index = Int(trayNow), index < 254 else {
            if let ext = state["vt_tray"] as? [String: Any], let type = ext["tray_type"] as? String, !type.isEmpty {
                return "\(type) (externe Spule)"
            }
            return nil
        }
        let units = (JSON.value("ams.ams", in: state) as? [[String: Any]]) ?? []
        let unit = index / 4, slot = index % 4
        guard units.indices.contains(unit), let trays = units[unit]["tray"] as? [[String: Any]],
              let tray = trays.first(where: { JSON.string("id", in: $0) == String(slot) }) else { return nil }
        let type = tray["tray_type"] as? String ?? "?"
        let remain = JSON.double(tray["remain"]).flatMap { $0 >= 0 ? " · \(Int($0)) % übrig" : nil } ?? ""
        return "\(type) · AMS \(unit + 1) Slot \(slot + 1)\(remain)"
    }
}
