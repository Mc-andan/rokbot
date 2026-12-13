import PhotosUI
import RokBotCore
import SwiftUI
import UIKit

// MARK: - Unified Monochrome RokBot Capsule Toggle Style (Zero Teal, Haptics-Gated)

struct RokBotMonochromeToggleStyle: ToggleStyle {
    @Environment(\.colorScheme) private var scheme
    @Environment(\.isEnabled) private var isEnabled

    func makeBody(configuration: Configuration) -> some View {
        let p = RokBotPalette.forScheme(scheme)
        let isOn = configuration.isOn
        // Strictly monochrome: #141414 in light mode, #F5F5F7 in dark mode — zero teal!
        let trackOn = scheme == .dark ? Color(rokHex: "#F5F5F7") : Color(rokHex: "#141414")
        let thumbOn = scheme == .dark ? Color(rokHex: "#141414") : Color(rokHex: "#FFFFFF")
        let trackColor = isOn ? trackOn : p.switchTrackOff
        let thumbColor = isOn ? thumbOn : p.switchThumbOff

        HStack {
            configuration.label
            Button {
                RokBotHaptics.switchToggle()
                withAnimation(.spring(response: 0.24, dampingFraction: 0.78)) {
                    configuration.isOn.toggle()
                }
            } label: {
                ZStack(alignment: isOn ? .trailing : .leading) {
                    Capsule(style: .continuous)
                        .fill(trackColor)
                        .frame(width: 50, height: 28)
                        .overlay(
                            Capsule(style: .continuous)
                                .stroke(isOn ? Color.clear : p.border, lineWidth: 1)
                        )

                    Circle()
                        .fill(thumbColor)
                        .frame(width: 22, height: 22)
                        .shadow(color: Color.black.opacity(scheme == .dark ? 0.35 : 0.14), radius: 2, y: 1)
                        .padding(3)
                }
                .opacity(isEnabled ? 1.0 : 0.5)
                .contentShape(Rectangle().size(width: 56, height: 38))
            }
            .buttonStyle(.plain)
            .accessibilityAddTraits(.isButton)
            .accessibilityValue(isOn ? L10n.t("已开启", "On") : L10n.t("已关闭", "Off"))
        }
    }
}

struct RokBotToggleStyle: ToggleStyle {
    func makeBody(configuration: Configuration) -> some View {
        RokBotMonochromeToggleStyle().makeBody(configuration: configuration)
    }
}

// MARK: - BotHueTokens SwiftUI Environment Scopes

private struct BotTintEnvironmentKey: EnvironmentKey {
    static let defaultValue: BotTint = .disabled
}

private struct AuthorTintEnvironmentKey: EnvironmentKey {
    static let defaultValue: BotTint? = nil
}

extension EnvironmentValues {
    var botTint: BotTint {
        get { self[BotTintEnvironmentKey.self] }
        set { self[BotTintEnvironmentKey.self] = newValue }
    }

    var authorTint: BotTint? {
        get { self[AuthorTintEnvironmentKey.self] }
        set { self[AuthorTintEnvironmentKey.self] = newValue }
    }
}

private struct BotTintScopeModifier: ViewModifier {
    let agent: AgentSummary?
    let enabled: Bool
    @Environment(\.colorScheme) private var scheme

    func body(content: Content) -> some View {
        let isDark = scheme == .dark
        let effectiveEnabled = enabled && agent != nil && agent?.isGroup != true
        let pair = BotHueTokens.forAgent(agent, isDark: isDark)
        let tint = BotTint(
            hueId: pair.id,
            strong: pair.strong,
            onSolid: pair.onSolid,
            pale: pair.pale,
            enabled: effectiveEnabled
        )
        return content.environment(\.botTint, tint)
    }
}

private struct AuthorTintScopeModifier: ViewModifier {
    let speaker: AgentSummary?
    let enabled: Bool
    @Environment(\.colorScheme) private var scheme

    func body(content: Content) -> some View {
        let tint: BotTint?
        if enabled, let speaker {
            let pair = BotHueTokens.forAgent(speaker, isDark: scheme == .dark)
            tint = BotTint(
                hueId: pair.id,
                strong: pair.strong,
                onSolid: pair.onSolid,
                pale: pair.pale,
                enabled: true
            )
        } else {
            tint = nil
        }
        return content.environment(\.authorTint, tint)
    }
}

extension View {
    /// Applies 10-hue `BotHueTokens` for 1:1 chat screens (automatically disabled on Group chats).
    func botTintScope(agent: AgentSummary?, enabled: Bool) -> some View {
        modifier(BotTintScopeModifier(agent: agent, enabled: enabled))
    }

    /// Applies per-speaker `AuthorTint` inside Group chats.
    func authorTintScope(speaker: AgentSummary?, enabled: Bool = true) -> some View {
        modifier(AuthorTintScopeModifier(speaker: speaker, enabled: enabled))
    }
}

// MARK: - Palette Access

extension View {
    func rokPalette(_ scheme: ColorScheme) -> RokBotPalette {
        RokBotPalette.forScheme(scheme)
    }
}

// MARK: - Circle Icon Button (UX_SPEC §1.3 & §10)

struct CircleIconButton: View {
    let systemName: String
    let accessibilityLabel: String
    var tint: Color? = nil
    let action: () -> Void
    @Environment(\.colorScheme) private var scheme

    var body: some View {
        let p = RokBotPalette.forScheme(scheme)
        Button {
            RokBotHaptics.lightClick()
            action()
        } label: {
            Image(systemName: systemName)
                .font(.system(size: 17, weight: .medium))
                .foregroundStyle(tint ?? p.textPrimary)
                .frame(width: RokBotSize.circleButton, height: RokBotSize.circleButton)
                .background(p.bgCard)
                .clipShape(Circle())
                .overlay(Circle().stroke(p.border, lineWidth: RokBotSize.border))
                .shadow(color: p.shadowAmbient, radius: 4, y: 2)
                .contentShape(Rectangle().size(width: RokBotSize.minTouchTarget, height: RokBotSize.minTouchTarget))
        }
        .buttonStyle(.plain)
        .frame(minWidth: RokBotSize.minTouchTarget, minHeight: RokBotSize.minTouchTarget)
        .accessibilityLabel(accessibilityLabel)
    }
}

// MARK: - Card Group Container

struct RokBotCardGroup<Content: View>: View {
    @ViewBuilder let content: () -> Content
    @Environment(\.colorScheme) private var scheme

    var body: some View {
        let p = RokBotPalette.forScheme(scheme)
        VStack(spacing: 0) {
            content()
        }
        .background(p.bgCard)
        .clipShape(RoundedRectangle(cornerRadius: RokBotRadius.card, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: RokBotRadius.card, style: .continuous)
                .stroke(p.border, lineWidth: RokBotSize.border)
        )
    }
}

struct RokBotDivider: View {
    @Environment(\.colorScheme) private var scheme

    var body: some View {
        let p = RokBotPalette.forScheme(scheme)
        Rectangle()
            .fill(p.border)
            .frame(height: RokBotSize.divider)
            .padding(.leading, RokBotPad.dividerInset)
    }
}

struct ChevronGlyph: View {
    @Environment(\.colorScheme) private var scheme

    var body: some View {
        let p = RokBotPalette.forScheme(scheme)
        Image(systemName: "chevron.right")
            .font(.system(size: 13, weight: .semibold))
            .foregroundStyle(p.textMuted)
            .frame(width: RokBotSize.chevronBox, height: RokBotSize.chevronBox)
    }
}

// MARK: - Agent & Group Avatar (Reactive Living Brand)

actor AvatarImageCache {
    static let shared = AvatarImageCache()
    private var cache: [String: UIImage] = [:]

    func image(for key: String) -> UIImage? { cache[key] }
    func store(_ img: UIImage, for key: String) { cache[key] = img }
    func clear(for agentId: String) {
        let keys = cache.keys.filter { $0.contains(agentId) }
        for k in keys { cache.removeValue(forKey: k) }
    }
}

struct AgentAvatarView: View {
    let agent: AgentSummary
    var members: [AgentSummary] = []
    var size: CGFloat = RokBotSize.listAvatar
    var showRunningDot: Bool = false
    var dimmed: Bool = false
    var styleOverride: BotAvatarStyle? = nil
    var globalStyle: BotAvatarStyle = .orb
    var http: RokBotHTTPClient? = nil

    @State private var loadedImage: UIImage?
    @Environment(\.colorScheme) private var scheme

    private var effectiveStyle: BotAvatarStyle {
        styleOverride ?? agent.explicitAvatarStyle ?? globalStyle
    }

    private var dataUrlImage: UIImage? {
        guard let dataUrl = agent.avatarDataUrl?.trimmingCharacters(in: .whitespacesAndNewlines),
              !dataUrl.isEmpty else { return nil }
        return DataURLImageDecoder.decode(dataUrl)
    }

    private var hasCustomAvatarSource: Bool {
        let hasDataUrl = (agent.avatarDataUrl?.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty == false)
        let hasUrl = (agent.avatarUrl?.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty == false)
        return hasDataUrl || hasUrl
    }

    private var avatarTaskId: String {
        "\(agent.id)-\(agent.avatarVersion ?? 0)-\(agent.avatarUrl ?? "")-\(agent.avatarDataUrl?.count ?? 0)"
    }

    var body: some View {
        let p = RokBotPalette.forScheme(scheme)
        let clipShape = BotAvatarClipShape(kind: BotAvatarShapeKind.from(agent.avatarShape))
        let customImage = hasCustomAvatarSource ? (dataUrlImage ?? loadedImage) : nil

        ZStack(alignment: .bottomTrailing) {
            Group {
                // CRITICAL: Always honor custom avatarDataUrl / avatarUrl FIRST, even on Group chats!
                if let img = customImage {
                    if agent.isGroup {
                        Image(uiImage: img)
                            .resizable()
                            .scaledToFill()
                            .frame(width: size, height: size)
                            .clipShape(Circle())
                    } else {
                        Image(uiImage: img)
                            .resizable()
                            .scaledToFill()
                            .frame(width: size, height: size)
                            .clipShape(clipShape)
                    }
                } else if agent.isGroup && !members.isEmpty {
                    GroupLivingMosaicView(
                        members: members,
                        globalStyle: globalStyle,
                        size: size
                    )
                } else {
                    RokBotLivingAvatar(
                        style: effectiveStyle,
                        seed: agent.id,
                        name: agent.name,
                        shape: agent.avatarShape ?? "blob",
                        accentHex: agent.avatarColor,
                        size: size,
                        isActive: showRunningDot || agent.isRunning || agent.isComposingMessage
                    )
                }
            }
            .opacity(dimmed ? 0.6 : 1.0)

            if showRunningDot {
                Circle()
                    .fill(p.success)
                    .frame(width: RokBotSize.statusDot, height: RokBotSize.statusDot)
                    .overlay(Circle().stroke(p.bgPaper, lineWidth: RokBotSize.statusDotRing))
                    .offset(x: 1, y: 1)
            }
        }
        .task(id: avatarTaskId) {
            if agent.avatarDataUrl?.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty == false {
                loadedImage = nil
                return
            }
            guard let rawUrl = agent.avatarUrl?.trimmingCharacters(in: .whitespacesAndNewlines),
                  !rawUrl.isEmpty,
                  let http else {
                loadedImage = nil
                return
            }
            let version = agent.avatarVersion ?? 0
            let fetchPath: String
            if version > 0 && !rawUrl.contains("v=") {
                let sep = rawUrl.contains("?") ? "&" : "?"
                fetchPath = "\(rawUrl)\(sep)v=\(Int(version))"
            } else {
                fetchPath = rawUrl
            }
            let key = "\(agent.id)|\(fetchPath)#\(version)"
            if let cached = await AvatarImageCache.shared.image(for: key) {
                loadedImage = cached
                return
            }
            if let data = try? await http.fetchAuthenticatedBytes(pathOrUrl: fetchPath),
               let img = UIImage(data: data) {
                await AvatarImageCache.shared.store(img, for: key)
                loadedImage = img
            } else {
                loadedImage = nil
            }
        }
    }
}

struct UserProfileAvatarView: View {
    let name: String
    let dataUrl: String?
    var size: CGFloat = RokBotSize.circleButton

    var body: some View {
        Group {
            if let dataUrl, let img = DataURLImageDecoder.decode(dataUrl) {
                Image(uiImage: img)
                    .resizable()
                    .scaledToFill()
            } else {
                ZStack {
                    LinearGradient(
                        colors: [Color(rokHex: "#4F46E5"), Color(rokHex: "#2563EB")],
                        startPoint: .topLeading,
                        endPoint: .bottomTrailing
                    )
                    Text(Hashing.avatarInitials(for: name))
                        .font(.system(size: size * 0.42, weight: .bold, design: .rounded))
                        .foregroundStyle(.white)
                }
            }
        }
        .frame(width: size, height: size)
        .clipShape(Circle())
    }
}

enum DataURLImageDecoder {
    static func decode(_ dataUrl: String) -> UIImage? {
        guard let comma = dataUrl.firstIndex(of: ",") else { return nil }
        let b64 = String(dataUrl[dataUrl.index(after: comma)...])
        guard let data = Data(base64Encoded: b64) else { return nil }
        return UIImage(data: data)
    }
}

// MARK: - Formatting Helpers (UX_SPEC §3.3, §4.2, §10)

enum RokBotDateFormatter {
    static func listTime(_ ms: Double, timeZone: TimeZone = .current) -> String {
        guard ms > 0 else { return "" }
        let date = Date(timeIntervalSince1970: ms / 1000)
        var cal = Calendar.current
        cal.timeZone = timeZone

        if cal.isDateInToday(date) {
            let f = DateFormatter()
            f.timeZone = timeZone
            f.dateFormat = "HH:mm"
            return f.string(from: date)
        }
        if cal.isDateInYesterday(date) {
            return L10n.t("昨天", "Yesterday")
        }
        let now = Date()
        if let days = cal.dateComponents([.day], from: date, to: now).day, days >= 0 && days < 7 {
            let f = DateFormatter()
            f.timeZone = timeZone
            f.dateFormat = "EEEE"
            return f.string(from: date)
        }
        let f = DateFormatter()
        f.timeZone = timeZone
        f.dateFormat = cal.component(.year, from: date) == cal.component(.year, from: now) ? "M/d" : "yyyy/M/d"
        return f.string(from: date)
    }

    static func chatSeparator(_ ms: Double, timeZone: TimeZone = .current) -> String {
        let date = Date(timeIntervalSince1970: ms / 1000)
        var cal = Calendar.current
        cal.timeZone = timeZone
        let tf = DateFormatter()
        tf.timeZone = timeZone
        tf.dateFormat = "HH:mm"
        let timeStr = tf.string(from: date)

        if cal.isDateInToday(date) {
            return "\(L10n.t("今天", "Today")) \(timeStr)"
        }
        if cal.isDateInYesterday(date) {
            return "\(L10n.t("昨天", "Yesterday")) \(timeStr)"
        }
        let df = DateFormatter()
        df.timeZone = timeZone
        df.dateFormat = "M/d HH:mm"
        return df.string(from: date)
    }

    static func exactHourMinute(_ ms: Double, timeZone: TimeZone = .current) -> String {
        let f = DateFormatter()
        f.timeZone = timeZone
        f.dateFormat = "HH:mm"
        return f.string(from: Date(timeIntervalSince1970: ms / 1000))
    }
}

// MARK: - Interactive AdjustPhotoSheet (Circular Crop + Pan/Pinch/Slider 1.0x-5.0x -> 256x256 PNG)

struct AdjustPhotoSheet: View {
    var title: String = L10n.t("调整头像", "Adjust Photo")
    var initialImage: UIImage? = nil
    var onConfirm: (_ pngBase64: String, _ croppedImage: UIImage) -> Void
    var onCancel: (() -> Void)? = nil

    @Environment(\.dismiss) private var dismiss
    @Environment(\.colorScheme) private var scheme

    @State private var sourceImage: UIImage?
    @State private var pickerItem: PhotosPickerItem?
    @State private var zoom: CGFloat = 1.0
    @State private var lastMagnification: CGFloat = 1.0
    @State private var offset: CGSize = .zero
    @State private var lastOffset: CGSize = .zero
    @State private var isExporting: Bool = false
    @State private var errorMessage: String?

    private let viewportSize: CGFloat = 272

    init(
        title: String = L10n.t("调整头像", "Adjust Photo"),
        initialImage: UIImage? = nil,
        onConfirm: @escaping (_ pngBase64: String, _ croppedImage: UIImage) -> Void,
        onCancel: (() -> Void)? = nil
    ) {
        self.title = title
        self.initialImage = initialImage
        self.onConfirm = onConfirm
        self.onCancel = onCancel
        _sourceImage = State(initialValue: initialImage)
    }

    var body: some View {
        let p = RokBotPalette.forScheme(scheme)
        NavigationStack {
            VStack(spacing: 20) {
                Spacer(minLength: 8)

                if let image = sourceImage {
                    cropViewport(image: image, palette: p)
                    zoomControls(image: image, palette: p)
                } else {
                    emptyPickerPlaceholder(palette: p)
                }

                if let errorMessage {
                    Text(errorMessage)
                        .font(.footnote)
                        .foregroundStyle(p.danger)
                        .multilineTextAlignment(.center)
                        .padding(.horizontal, 24)
                }

                Spacer(minLength: 8)

                actionBar(palette: p)
            }
            .padding(.horizontal, 20)
            .padding(.bottom, 20)
            .background(p.bgPaper.ignoresSafeArea())
            .navigationTitle(title)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(L10n.t("取消", "Cancel")) {
                        onCancel?()
                        dismiss()
                    }
                }
                if sourceImage != nil {
                    ToolbarItem(placement: .topBarTrailing) {
                        Button(L10n.t("重置", "Reset")) {
                            RokBotHaptics.tick()
                            withAnimation(.spring(response: 0.25, dampingFraction: 0.8)) {
                                zoom = 1.0
                                offset = .zero
                                lastOffset = .zero
                            }
                        }
                    }
                }
            }
            .onChange(of: pickerItem) { _, newItem in
                guard let newItem else { return }
                Task { await loadPickedPhoto(newItem) }
            }
        }
    }

    private func cropViewport(image: UIImage, palette p: RokBotPalette) -> some View {
        let normalized = image.normalizedUpOrientation()
        let imgW = max(1, Int(normalized.size.width * normalized.scale))
        let imgH = max(1, Int(normalized.size.height * normalized.scale))
        let minEdge = CGFloat(min(imgW, imgH))
        let baseScale = viewportSize / minEdge
        let displayW = CGFloat(imgW) * baseScale
        let displayH = CGFloat(imgH) * baseScale

        return ZStack {
            Color.black.opacity(0.9)

            Image(uiImage: normalized)
                .resizable()
                .frame(width: displayW, height: displayH)
                .scaleEffect(zoom)
                .offset(offset)

            // Dimmed outer mask with crisp circular cutout
            Canvas { ctx, size in
                let rect = CGRect(origin: .zero, size: size)
                var maskPath = Path(rect)
                let circleRect = CGRect(
                    x: (size.width - viewportSize) / 2,
                    y: (size.height - viewportSize) / 2,
                    width: viewportSize,
                    height: viewportSize
                )
                maskPath.addEllipse(in: circleRect)
                ctx.fill(maskPath, with: .color(Color.black.opacity(0.55)), style: FillStyle(eoFill: true))
                ctx.stroke(Path(ellipseIn: circleRect), with: .color(Color.white.opacity(0.9)), lineWidth: 2)
            }
            .allowsHitTesting(false)
        }
        .frame(width: viewportSize + 36, height: viewportSize + 36)
        .clipShape(RoundedRectangle(cornerRadius: RokBotRadius.card, style: .continuous))
        .contentShape(Rectangle())
        .gesture(
            DragGesture()
                .onChanged { value in
                    let candidateX = lastOffset.width + value.translation.width
                    let candidateY = lastOffset.height + value.translation.height
                    let clamped = AvatarCropMath.clampPose(
                        imageWidth: imgW,
                        imageHeight: imgH,
                        zoom: zoom,
                        offsetX: candidateX,
                        offsetY: candidateY,
                        viewportSize: viewportSize
                    )
                    offset = CGSize(width: clamped.offsetX, height: clamped.offsetY)
                }
                .onEnded { _ in
                    lastOffset = offset
                }
        )
        .simultaneousGesture(
            MagnificationGesture()
                .onChanged { scale in
                    let delta = scale / lastMagnification
                    lastMagnification = scale
                    let nextZoom = AvatarCropMath.clampZoom(zoom * delta)
                    let clamped = AvatarCropMath.clampPose(
                        imageWidth: imgW,
                        imageHeight: imgH,
                        zoom: nextZoom,
                        offsetX: offset.width,
                        offsetY: offset.height,
                        viewportSize: viewportSize
                    )
                    zoom = clamped.zoom
                    offset = CGSize(width: clamped.offsetX, height: clamped.offsetY)
                }
                .onEnded { _ in
                    lastMagnification = 1.0
                    lastOffset = offset
                }
        )
    }

    private func zoomControls(image: UIImage, palette p: RokBotPalette) -> some View {
        let normalized = image.normalizedUpOrientation()
        let imgW = max(1, Int(normalized.size.width * normalized.scale))
        let imgH = max(1, Int(normalized.size.height * normalized.scale))

        return VStack(spacing: 8) {
            HStack(spacing: 12) {
                Button {
                    applyZoom(zoom - 0.25, imgW: imgW, imgH: imgH)
                } label: {
                    Image(systemName: "minus.magnifyingglass")
                        .foregroundStyle(p.textSecondary)
                }
                .buttonStyle(.plain)

                Slider(
                    value: Binding(
                        get: { Double(zoom) },
                        set: { applyZoom(CGFloat($0), imgW: imgW, imgH: imgH) }
                    ),
                    in: Double(AvatarCropMath.minZoom)...Double(AvatarCropMath.maxZoom)
                )
                .tint(p.accent)

                Button {
                    applyZoom(zoom + 0.25, imgW: imgW, imgH: imgH)
                } label: {
                    Image(systemName: "plus.magnifyingglass")
                        .foregroundStyle(p.textSecondary)
                }
                .buttonStyle(.plain)
            }
            Text(String(format: "%.1fx", zoom))
                .font(.caption.monospacedDigit())
                .foregroundStyle(p.textMuted)
        }
        .padding(.horizontal, 8)
    }

    private func emptyPickerPlaceholder(palette p: RokBotPalette) -> some View {
        PhotosPicker(selection: $pickerItem, matching: .images) {
            VStack(spacing: 12) {
                Image(systemName: "photo.on.rectangle.angled")
                    .font(.system(size: 38, weight: .light))
                    .foregroundStyle(p.textSecondary)
                Text(L10n.t("从相册选择照片", "Choose a Photo"))
                    .font(.headline)
                    .foregroundStyle(p.textPrimary)
                Text(L10n.t("支持拖动与双指缩放（1.0x–5.0x）", "Pan and pinch to zoom (1.0x–5.0x)"))
                    .font(.caption)
                    .foregroundStyle(p.textMuted)
            }
            .frame(width: viewportSize, height: viewportSize)
            .background(p.bgSurface2)
            .clipShape(Circle())
            .overlay(Circle().stroke(p.border, style: StrokeStyle(lineWidth: 1.5, dash: [6, 4])))
        }
        .buttonStyle(.plain)
    }

    private func actionBar(palette p: RokBotPalette) -> some View {
        HStack(spacing: 12) {
            PhotosPicker(selection: $pickerItem, matching: .images) {
                Text(sourceImage == nil ? L10n.t("选择图片", "Choose Photo") : L10n.t("换一张", "Change"))
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(p.textPrimary)
                    .frame(maxWidth: .infinity)
                    .frame(height: 46)
                    .background(p.bgCard)
                    .clipShape(RoundedRectangle(cornerRadius: RokBotRadius.pill, style: .continuous))
                    .overlay(
                        RoundedRectangle(cornerRadius: RokBotRadius.pill, style: .continuous)
                            .stroke(p.border, lineWidth: 1)
                    )
            }
            .buttonStyle(.plain)

            Button {
                exportAndConfirm()
            } label: {
                Group {
                    if isExporting {
                        ProgressView().tint(p.accentText)
                    } else {
                        Text(L10n.t("完成", "Use Photo"))
                            .font(.subheadline.weight(.bold))
                            .foregroundStyle(p.accentText)
                    }
                }
                .frame(maxWidth: .infinity)
                .frame(height: 46)
                .background(sourceImage != nil ? p.accent : p.border)
                .clipShape(RoundedRectangle(cornerRadius: RokBotRadius.pill, style: .continuous))
            }
            .buttonStyle(.plain)
            .disabled(sourceImage == nil || isExporting)
        }
    }

    private func applyZoom(_ raw: CGFloat, imgW: Int, imgH: Int) {
        let clamped = AvatarCropMath.clampPose(
            imageWidth: imgW,
            imageHeight: imgH,
            zoom: raw,
            offsetX: offset.width,
            offsetY: offset.height,
            viewportSize: viewportSize
        )
        zoom = clamped.zoom
        offset = CGSize(width: clamped.offsetX, height: clamped.offsetY)
        lastOffset = offset
    }

    private func loadPickedPhoto(_ item: PhotosPickerItem) async {
        errorMessage = nil
        guard let data = try? await item.loadTransferable(type: Data.self) else {
            errorMessage = L10n.t("无法打开此图片，请重新选择", "Couldn't open this photo. Choose another.")
            return
        }
        if data.count > AvatarCropMath.maxSourceBytes {
            errorMessage = L10n.t("请选择小于 25 MB 的图片", "Choose a photo under 25 MB.")
            return
        }
        guard let decoded = UIImage(data: data) else {
            errorMessage = L10n.t("无法解析此图片，请重新选择", "Couldn't open this photo. Choose another.")
            return
        }
        sourceImage = decoded.normalizedUpOrientation()
        zoom = 1.0
        offset = .zero
        lastOffset = .zero
    }

    private func exportAndConfirm() {
        guard let image = sourceImage else { return }
        isExporting = true
        errorMessage = nil
        let currentZoom = zoom
        let currentOffset = offset
        let vp = viewportSize

        Task {
            let result = Self.renderSquareAvatarPNG(
                source: image,
                zoom: currentZoom,
                offset: currentOffset,
                viewportSize: vp,
                outputSize: AvatarCropMath.outputSizePx
            )
            isExporting = false
            switch result {
            case .success(let (b64, preview)):
                RokBotHaptics.confirm()
                onConfirm(b64, preview)
                dismiss()
            case .failure(let err):
                RokBotHaptics.reject()
                errorMessage = err.localizedDescription
            }
        }
    }

    static func renderSquareAvatarPNG(
        source: UIImage,
        zoom: CGFloat,
        offset: CGSize,
        viewportSize: CGFloat,
        outputSize: Int = AvatarCropMath.outputSizePx
    ) -> Result<(String, UIImage), Error> {
        let oriented = source.normalizedUpOrientation()
        guard let cgImage = oriented.cgImage else {
            return .failure(RokBotError.validation(L10n.t("图片处理失败", "Failed to process image")))
        }
        let bounds = AvatarCropMath.computeSourceCropBounds(
            imageWidth: cgImage.width,
            imageHeight: cgImage.height,
            zoom: zoom,
            offsetX: offset.width,
            offsetY: offset.height,
            viewportSize: viewportSize
        )
        guard let cropped = cgImage.cropping(to: bounds.cgRect) else {
            return .failure(RokBotError.validation(L10n.t("图片裁剪失败", "Failed to crop image")))
        }
        let targetSize = CGSize(width: outputSize, height: outputSize)
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1.0
        format.opaque = false
        let renderer = UIGraphicsImageRenderer(size: targetSize, format: format)
        let finalImg = renderer.image { _ in
            UIImage(cgImage: cropped).draw(in: CGRect(origin: .zero, size: targetSize))
        }
        guard let pngData = finalImg.pngData() else {
            return .failure(RokBotError.validation(L10n.t("PNG 编码失败", "Failed to encode PNG")))
        }
        if pngData.count > AvatarCropMath.maxUploadBytes {
            return .failure(RokBotError.fileTooLarge(L10n.t("裁剪后的图片超过 5 MB 限制", "Cropped image exceeds the 5 MB upload limit.")))
        }
        return .success((pngData.base64EncodedString(), finalImg))
    }
}

private extension UIImage {
    func normalizedUpOrientation() -> UIImage {
        if imageOrientation == .up { return self }
        let format = UIGraphicsImageRendererFormat()
        format.scale = scale
        let renderer = UIGraphicsImageRenderer(size: size, format: format)
        return renderer.image { _ in
            draw(in: CGRect(origin: .zero, size: size))
        }
    }
}
