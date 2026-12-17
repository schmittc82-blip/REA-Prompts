import SwiftUI

struct SettingsView: View {
    @Environment(AppStore.self) private var store
    @State private var newIntegration: Integration?

    var body: some View {
        @Bindable var store = store
        NavigationStack {
            List {
                Section("Geräte & Dienste") {
                    if store.integrations.isEmpty {
                        Text("Tippe auf +, um ein Gerät hinzuzufügen.").foregroundStyle(.secondary)
                    }
                    ForEach(store.integrations) { integration in
                        NavigationLink {
                            IntegrationEditorView(integration: integration, isNew: false)
                        } label: {
                            HStack {
                                Image(systemName: integration.kind.systemImage).frame(width: 28).foregroundStyle(.tint)
                                VStack(alignment: .leading) {
                                    Text(integration.name)
                                    Text(integration.kind.title).font(.caption).foregroundStyle(.secondary)
                                }
                                Spacer()
                                if !integration.isEnabled { Text("Aus").font(.caption).foregroundStyle(.secondary) }
                            }
                        }
                        .swipeActions(edge: .leading) {
                            Button(integration.isEnabled ? "Deaktivieren" : "Aktivieren") {
                                store.setEnabled(integration.id, !integration.isEnabled)
                            }
                            .tint(integration.isEnabled ? .gray : .green)
                        }
                    }
                    .onDelete { offsets in
                        offsets.map { store.integrations[$0].id }.forEach(store.delete)
                    }
                    .onMove(perform: store.move)
                }

                Section {
                    Stepper(value: $store.refreshInterval, in: 5...300, step: 5) {
                        LabeledContent("Aktualisieren alle", value: "\(Int(store.refreshInterval)) s")
                    }
                } header: {
                    Text("Aktualisierung")
                } footer: {
                    Text("Zugangsdaten werden nur im Schlüsselbund dieses iPhones gespeichert. Lokale Geräte (Drucker, Shelly, SMA) sind nur im Werkstatt-WLAN oder per VPN erreichbar.")
                }
            }
            .navigationTitle("Geräte")
            .toolbar {
                ToolbarItem(placement: .topBarLeading) { EditButton() }
                ToolbarItem(placement: .topBarTrailing) {
                    Menu {
                        ForEach(IntegrationKind.allCases) { kind in
                            Button {
                                newIntegration = Integration(kind: kind, name: kind.defaultName)
                            } label: {
                                Label(kind.title, systemImage: kind.systemImage)
                            }
                        }
                    } label: {
                        Image(systemName: "plus")
                    }
                }
            }
            .sheet(item: $newIntegration) { integration in
                NavigationStack {
                    IntegrationEditorView(integration: integration, isNew: true)
                }
            }
        }
    }
}

extension IntegrationKind {
    var defaultName: String {
        switch self {
        case .bambu: "Drucker"
        case .sma: "PV-Anlage"
        case .shelly: "Shelly"
        case .tuya: "Luftentfeuchter"
        case .blink: "Blink"
        case .ipCamera: "Kamera"
        case .genericJSON: "Sensor"
        }
    }
}

struct IntegrationEditorView: View {
    @Environment(AppStore.self) private var store
    @Environment(\.dismiss) private var dismiss

    let isNew: Bool
    @State private var draft: Integration
    @State private var secrets: [String: String] = [:]
    @State private var testState: TestState = .idle
    @State private var confirmDelete = false

    enum TestState {
        case idle, running
        case success(String)
        case failure(String)
    }

    init(integration: Integration, isNew: Bool) {
        self.isNew = isNew
        _draft = State(initialValue: integration)
    }

    var body: some View {
        Form {
            Section {
                TextField("Name", text: $draft.name)
                LabeledContent("Typ", value: draft.kind.title)
            }

            Section("Verbindung") {
                ForEach(visibleFields) { field in
                    fieldView(field)
                }
            }

            Section {
                Button {
                    runTest()
                } label: {
                    HStack {
                        Text("Verbindung testen")
                        Spacer()
                        if case .running = testState { ProgressView() }
                    }
                }
                switch testState {
                case .success(let text): Label(text, systemImage: "checkmark.circle.fill").foregroundStyle(.green)
                case .failure(let text): Label(text, systemImage: "xmark.octagon.fill").foregroundStyle(.red)
                default: EmptyView()
                }
            }

            if !isNew {
                Section {
                    Button("Gerät entfernen", role: .destructive) { confirmDelete = true }
                }
            }
        }
        .navigationTitle(draft.name.isEmpty ? draft.kind.title : draft.name)
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            if isNew {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Abbrechen") {
                        Keychain.deleteAll(integrationID: draft.id, keys: draft.kind.fields.filter(\.isSecret).map(\.key))
                        dismiss()
                    }
                }
            }
            ToolbarItem(placement: .confirmationAction) {
                Button("Sichern") {
                    writeSecrets()
                    store.save(draft)
                    dismiss()
                }
                .disabled(draft.name.trimmingCharacters(in: .whitespaces).isEmpty)
            }
        }
        .confirmationDialog("„\(draft.name)“ wirklich entfernen?", isPresented: $confirmDelete, titleVisibility: .visible) {
            Button("Entfernen", role: .destructive) {
                store.delete(draft.id)
                dismiss()
            }
        }
        .onAppear(perform: loadSecrets)
    }

    private var visibleFields: [FieldSpec] {
        draft.kind.fields.filter { field in
            guard let condition = field.showIf else { return true }
            let defaultValue = draft.kind.fields.first { $0.key == condition.key }?.defaultValue ?? ""
            return (draft.settings[condition.key] ?? defaultValue) == condition.value
        }
    }

    private func binding(_ field: FieldSpec) -> Binding<String> {
        if field.isSecret {
            return Binding(get: { secrets[field.key] ?? "" }, set: { secrets[field.key] = $0 })
        }
        return Binding(get: { draft.settings[field.key] ?? field.defaultValue },
                       set: { draft.settings[field.key] = $0 })
    }

    @ViewBuilder
    private func fieldView(_ field: FieldSpec) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            switch field.kind {
            case .text:
                TextField(field.label, text: binding(field), prompt: Text(field.placeholder.isEmpty ? field.label : field.placeholder))
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .keyboardType(field.keyboard == .url ? .URL : field.keyboard == .email ? .emailAddress : .default)
                    .labelsHidden()
                Text(field.label).font(.caption2).foregroundStyle(.secondary)
            case .secret:
                SecureField(field.label, text: binding(field))
                Text(field.label).font(.caption2).foregroundStyle(.secondary)
            case .toggle:
                Toggle(field.label, isOn: Binding(get: { binding(field).wrappedValue == "true" },
                                                  set: { binding(field).wrappedValue = $0 ? "true" : "false" }))
            case .multiline:
                Text(field.label).font(.caption).foregroundStyle(.secondary)
                TextField(field.placeholder, text: binding(field), axis: .vertical)
                    .font(.system(.footnote, design: .monospaced))
                    .lineLimit(3...10)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
            case .choice(let choices):
                Picker(field.label, selection: binding(field)) {
                    ForEach(choices, id: \.value) { Text($0.label).tag($0.value) }
                }
            }
            if let help = field.help {
                Text(help).font(.caption2).foregroundStyle(.secondary)
            }
        }
    }

    private func loadSecrets() {
        for field in draft.kind.fields where field.isSecret {
            if secrets[field.key] == nil { secrets[field.key] = draft.secret(field.key) }
        }
    }

    private func writeSecrets() {
        for field in draft.kind.fields where field.isSecret {
            Keychain.set(secrets[field.key], integrationID: draft.id, key: field.key)
        }
    }

    private func runTest() {
        writeSecrets()
        testState = .running
        let candidate = draft
        Task {
            switch await store.test(candidate) {
            case .success(let snap):
                let summary = snap.metrics.prefix(3).map { "\($0.label): \($0.display)" }.joined(separator: ", ")
                let cams = snap.cameras.isEmpty ? "" : " · \(snap.cameras.count) Kamera(s)"
                testState = .success((summary.isEmpty ? (snap.status.message ?? "Verbunden") : summary) + cams)
            case .failure(let error):
                testState = .failure(error.localizedDescription)
            }
        }
    }
}
