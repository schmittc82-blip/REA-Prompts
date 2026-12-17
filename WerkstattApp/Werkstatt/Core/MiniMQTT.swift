import Foundation
import Network

/// Minimaler MQTT-3.1.1-Client (QoS 0) über TLS – genug für die lokale Bambu-Lab-Schnittstelle,
/// ohne externe Bibliotheken. Drucker nutzen selbstsignierte Zertifikate, daher wird das Zertifikat akzeptiert.
final class MiniMQTT: @unchecked Sendable {
    enum Event {
        case connected
        case message(topic: String, payload: Data)
        case closed(String?)
    }

    private let connection: NWConnection
    private let queue: DispatchQueue
    private let onEvent: @Sendable (Event) -> Void
    private var buffer: [UInt8] = []
    private var packetId: UInt16 = 1
    private var pingTimer: DispatchSourceTimer?
    private var closed = false

    init(host: String, port: UInt16, onEvent: @escaping @Sendable (Event) -> Void) {
        let queue = DispatchQueue(label: "werkstatt.mqtt")
        let tls = NWProtocolTLS.Options()
        sec_protocol_options_set_verify_block(tls.securityProtocolOptions, { _, _, complete in complete(true) }, queue)
        let tcp = NWProtocolTCP.Options()
        tcp.connectionTimeout = 8
        connection = NWConnection(host: NWEndpoint.Host(host), port: NWEndpoint.Port(rawValue: port) ?? 8883,
                                  using: NWParameters(tls: tls, tcp: tcp))
        self.queue = queue
        self.onEvent = onEvent
    }

    func start(clientId: String, username: String, password: String) {
        connection.stateUpdateHandler = { [weak self] state in
            guard let self else { return }
            switch state {
            case .ready:
                self.send(Self.connectPacket(clientId: clientId, username: username, password: password))
                self.receive()
            case .failed(let error), .waiting(let error):
                self.finish("Verbindung fehlgeschlagen: \(error.localizedDescription)")
            case .cancelled:
                self.finish(nil)
            default:
                break
            }
        }
        connection.start(queue: queue)
    }

    func subscribe(_ topic: String) {
        queue.async {
            self.packetId &+= 1
            var body = Self.u16(self.packetId)
            body += Self.string(topic)
            body.append(0) // QoS 0
            self.send(Self.packet(type: 0x82, body: body))
        }
    }

    func publish(_ topic: String, payload: Data) {
        queue.async {
            self.send(Self.packet(type: 0x30, body: Self.string(topic) + [UInt8](payload)))
        }
    }

    func close() {
        queue.async {
            self.send([0xE0, 0x00])
            self.connection.cancel()
        }
    }

    // MARK: Intern (läuft auf `queue`)

    private func finish(_ reason: String?) {
        guard !closed else { return }
        closed = true
        pingTimer?.cancel()
        connection.cancel()
        onEvent(.closed(reason))
    }

    private func send(_ bytes: [UInt8]) {
        connection.send(content: Data(bytes), completion: .contentProcessed { [weak self] error in
            if let error { self?.finish("Senden fehlgeschlagen: \(error.localizedDescription)") }
        })
    }

    private func receive() {
        connection.receive(minimumIncompleteLength: 1, maximumLength: 256 * 1024) { [weak self] data, _, isComplete, error in
            guard let self else { return }
            if let data { self.buffer += [UInt8](data); self.parse() }
            if let error { self.finish(error.localizedDescription); return }
            if isComplete { self.finish("Verbindung vom Drucker beendet"); return }
            if !self.closed { self.receive() }
        }
    }

    private func parse() {
        while buffer.count >= 2 {
            // Variable Längenkodierung
            var multiplier = 1, length = 0, index = 1
            var complete = false
            while index < buffer.count && index <= 4 {
                let byte = Int(buffer[index])
                length += (byte & 0x7F) * multiplier
                multiplier *= 128
                index += 1
                if byte & 0x80 == 0 { complete = true; break }
            }
            guard complete, buffer.count >= index + length else { return }
            let header = buffer[0]
            let body = Array(buffer[index..<(index + length)])
            buffer.removeFirst(index + length)
            handle(type: header >> 4, flags: header & 0x0F, body: body)
        }
    }

    private func handle(type: UInt8, flags: UInt8, body: [UInt8]) {
        switch type {
        case 2: // CONNACK
            let code = body.count >= 2 ? body[1] : 255
            if code == 0 {
                startPing()
                onEvent(.connected)
            } else {
                finish(code == 4 || code == 5 ? "Zugangscode abgelehnt" : "MQTT-Verbindung abgelehnt (Code \(code))")
            }
        case 3: // PUBLISH
            guard body.count >= 2 else { return }
            let topicLength = Int(body[0]) << 8 | Int(body[1])
            guard body.count >= 2 + topicLength else { return }
            let topic = String(decoding: body[2..<(2 + topicLength)], as: UTF8.self)
            var offset = 2 + topicLength
            if (flags >> 1) & 0x03 > 0 { offset += 2 } // Paket-ID bei QoS > 0
            guard offset <= body.count else { return }
            onEvent(.message(topic: topic, payload: Data(body[offset...])))
        default:
            break // SUBACK, PINGRESP …
        }
    }

    private func startPing() {
        let timer = DispatchSource.makeTimerSource(queue: queue)
        timer.schedule(deadline: .now() + 30, repeating: 30)
        timer.setEventHandler { [weak self] in self?.send([0xC0, 0x00]) }
        timer.resume()
        pingTimer = timer
    }

    // MARK: Paketaufbau

    private static func connectPacket(clientId: String, username: String, password: String) -> [UInt8] {
        var body = string("MQTT")
        body += [0x04, 0xC2, 0x00, 0x3C] // Level 4, Flags: User+Passwort+Clean Session, Keepalive 60 s
        body += string(clientId) + string(username) + string(password)
        return packet(type: 0x10, body: body)
    }

    private static func packet(type: UInt8, body: [UInt8]) -> [UInt8] {
        var out: [UInt8] = [type]
        var length = body.count
        repeat {
            var byte = UInt8(length % 128)
            length /= 128
            if length > 0 { byte |= 0x80 }
            out.append(byte)
        } while length > 0
        return out + body
    }

    private static func string(_ s: String) -> [UInt8] {
        let bytes = [UInt8](s.utf8)
        return u16(UInt16(bytes.count)) + bytes
    }

    private static func u16(_ v: UInt16) -> [UInt8] { [UInt8(v >> 8), UInt8(v & 0xFF)] }
}

/// Holt ein einzelnes JPEG vom Kamera-Port 6000 (Bambu A1/P1-Serie).
enum BambuCamera {
    static func fetchFrame(host: String, accessCode: String, timeout: TimeInterval = 8) async throws -> Data {
        let tls = NWProtocolTLS.Options()
        let queue = DispatchQueue(label: "werkstatt.bambu.camera")
        sec_protocol_options_set_verify_block(tls.securityProtocolOptions, { _, _, complete in complete(true) }, queue)
        let connection = NWConnection(host: NWEndpoint.Host(host), port: 6000, using: NWParameters(tls: tls, tcp: .init()))

        return try await withCheckedThrowingContinuation { continuation in
            let state = FrameState(continuation: continuation, connection: connection)
            queue.asyncAfter(deadline: .now() + timeout) { state.fail("Kamera antwortet nicht") }

            connection.stateUpdateHandler = { s in
                switch s {
                case .ready:
                    var auth = le32(0x40) + le32(0x3000) + le32(0) + le32(0)
                    auth += padded("bblp", 32) + padded(accessCode, 32)
                    connection.send(content: Data(auth), completion: .contentProcessed { _ in })
                    state.read()
                case .failed(let e), .waiting(let e):
                    state.fail("Kamera: \(e.localizedDescription)")
                default: break
                }
            }
            connection.start(queue: queue)
        }
    }

    private final class FrameState: @unchecked Sendable {
        var continuation: CheckedContinuation<Data, Error>?
        let connection: NWConnection
        var buffer = Data()

        init(continuation: CheckedContinuation<Data, Error>, connection: NWConnection) {
            self.continuation = continuation
            self.connection = connection
        }

        func read() {
            connection.receive(minimumIncompleteLength: 1, maximumLength: 512 * 1024) { [self] data, _, done, error in
                if let data { buffer.append(data) }
                if buffer.count >= 16 {
                    let size = buffer.prefix(4).enumerated().reduce(0) { $0 | Int($1.element) << (8 * $1.offset) }
                    if buffer.count >= 16 + size {
                        let jpeg = buffer.subdata(in: (buffer.startIndex + 16)..<(buffer.startIndex + 16 + size))
                        jpeg.starts(with: [0xFF, 0xD8]) ? succeed(jpeg) : fail("Ungültiges Kamerabild")
                        return
                    }
                }
                if error != nil || done { fail("Kamera-Verbindung beendet (Zugangscode prüfen)"); return }
                read()
            }
        }

        func succeed(_ data: Data) {
            continuation?.resume(returning: data)
            continuation = nil
            connection.cancel()
        }

        func fail(_ message: String) {
            continuation?.resume(throwing: ProviderError.message(message))
            continuation = nil
            connection.cancel()
        }
    }

    private static func le32(_ v: UInt32) -> [UInt8] { (0..<4).map { UInt8((v >> (8 * $0)) & 0xFF) } }
    private static func padded(_ s: String, _ n: Int) -> [UInt8] {
        let b = Array(s.utf8.prefix(n))
        return b + [UInt8](repeating: 0, count: n - b.count)
    }
}
