import SwiftUI

struct CamerasView: View {
    @Environment(AppStore.self) private var store
    @State private var fullscreen: CameraItem?

    var body: some View {
        NavigationStack {
            ScrollView {
                if store.cameras.isEmpty {
                    ContentUnavailableView("Keine Kameras", systemImage: "video.slash",
                                           description: Text("Füge Blink, eine IP-Kamera oder einen Bambu-Drucker mit Kamera hinzu."))
                        .padding(.top, 80)
                } else {
                    LazyVGrid(columns: [GridItem(.adaptive(minimum: 300), spacing: 12)], spacing: 12) {
                        ForEach(store.cameras) { camera in
                            CameraTile(camera: camera).onTapGesture { fullscreen = camera }
                        }
                    }
                    .padding()
                }
            }
            .background(Color(.systemGroupedBackground))
            .navigationTitle("Kameras")
            .refreshable { await store.refreshAll() }
            .fullScreenCover(item: $fullscreen) { CameraFullscreen(camera: $0) }
        }
    }
}

struct CameraTile: View {
    let camera: CameraItem

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            ZStack {
                Rectangle().fill(Color.black.opacity(0.85))
                if let data = camera.imageData, let image = UIImage(data: data) {
                    Image(uiImage: image).resizable().scaledToFill()
                } else {
                    Image(systemName: "video.slash").font(.largeTitle).foregroundStyle(.white.opacity(0.5))
                }
            }
            .aspectRatio(16 / 9, contentMode: .fit)
            .clipped()

            HStack {
                Circle()
                    .fill(camera.isOnline == false ? Color.red : camera.isOnline == true ? .green : .gray)
                    .frame(width: 8, height: 8)
                VStack(alignment: .leading, spacing: 1) {
                    Text(camera.name).font(.subheadline.weight(.semibold)).lineLimit(1)
                    if let subtitle = camera.subtitle, !subtitle.isEmpty {
                        Text(subtitle).font(.caption).foregroundStyle(.secondary).lineLimit(1)
                    }
                }
                Spacer()
                if let date = camera.capturedAt {
                    Text(date, style: .relative).font(.caption2).foregroundStyle(.secondary)
                }
            }
            .padding(10)
        }
        .background(.background)
        .clipShape(RoundedRectangle(cornerRadius: 16))
    }
}

struct CameraFullscreen: View {
    @Environment(\.dismiss) private var dismiss
    let camera: CameraItem
    @State private var scale: CGFloat = 1

    var body: some View {
        ZStack(alignment: .topTrailing) {
            Color.black.ignoresSafeArea()
            if let data = camera.imageData, let image = UIImage(data: data) {
                Image(uiImage: image)
                    .resizable()
                    .scaledToFit()
                    .scaleEffect(scale)
                    .gesture(MagnifyGesture().onChanged { scale = max(1, $0.magnification) }.onEnded { _ in
                        withAnimation { scale = 1 }
                    })
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            } else {
                Text("Kein Bild verfügbar").foregroundStyle(.white)
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            }
            Button { dismiss() } label: {
                Image(systemName: "xmark.circle.fill").font(.largeTitle).symbolRenderingMode(.hierarchical).foregroundStyle(.white)
            }
            .padding()
        }
        .overlay(alignment: .bottomLeading) {
            Text(camera.name).font(.headline).foregroundStyle(.white).padding()
        }
    }
}
