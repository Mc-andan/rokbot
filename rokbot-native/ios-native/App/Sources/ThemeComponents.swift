import AVFoundation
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

// MARK: - Shared Tactile Motion Primitives & Button Styles

extension RokBotMotion {
    static let tactile = Animation.spring(response: 0.24, dampingFraction: 0.76)
    static let sheet = Animation.spring(response: 0.34, dampingFraction: 0.84)
    static let swipe = Animation.spring(response: 0.32, dampingFraction: 0.80)
}

/// Smooth hyperbolic rubber-band resistance past `limit` (preserves sign, zero hard clamping).
func rokBotRubberBand(_ delta: CGFloat, limit: CGFloat) -> CGFloat {
    guard limit > 0 else { return 0 }
    let absDelta = abs(delta)
    if absDelta <= limit { return delta }
    let excess = absDelta - limit
    let maxOvershoot = limit * 0.45
    let damped = limit + (maxOvershoot * excess) / (excess + maxOvershoot / 0.55)
    return delta >= 0 ? damped : -damped
}

struct RokBotTactileButtonStyle: ButtonStyle {
    var pressedScale: CGFloat = 0.95

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .scaleEffect(configuration.isPressed ? pressedScale : 1.0)
            .animation(RokBotMotion.tactile, value: configuration.isPressed)
    }
}

struct RokBotRowPressStyle: ButtonStyle {
    var pressedScale: CGFloat = 0.985

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .scaleEffect(configuration.isPressed ? pressedScale : 1.0)
            .animation(RokBotMotion.tactile, value: configuration.isPressed)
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
                .background(.ultraThinMaterial, in: Circle())
                .overlay(Circle().stroke(p.glassStroke, lineWidth: 0.75))
                .shadow(color: Color.black.opacity(scheme == .dark ? 0.06 : 0.04), radius: 6, y: 2)
                .contentShape(Rectangle().size(width: RokBotSize.minTouchTarget, height: RokBotSize.minTouchTarget))
        }
        .buttonStyle(RokBotTactileButtonStyle())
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
    var livingState: BotLivingState? = nil
    var pokeCount: Int = 0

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
                        isActive: showRunningDot || agent.isRunning || agent.isComposingMessage,
                        livingState: livingState,
                        pokeCount: pokeCount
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
                    .background(p.bgSurface2)
                    .clipShape(Capsule())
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
                            .foregroundStyle(sourceImage != nil ? p.accentText : p.textMuted)
                    }
                }
                .frame(maxWidth: .infinity)
                .frame(height: 46)
                .background(sourceImage != nil ? p.accent : p.bgSurface2)
                .clipShape(Capsule())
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

// MARK: - RokBotSwitch (Monochrome Toggle Wrapper)

struct RokBotSwitch: View {
    let label: String
    var subtitle: String? = nil
    @Binding var isOn: Bool

    @Environment(\.colorScheme) private var scheme

    var body: some View {
        let p = RokBotPalette.forScheme(scheme)
        Toggle(isOn: $isOn) {
            VStack(alignment: .leading, spacing: 2) {
                Text(label)
                    .font(.system(size: 14.5, weight: .medium))
                    .foregroundStyle(p.textPrimary)
                if let subtitle, !subtitle.isEmpty {
                    Text(subtitle)
                        .font(.system(size: 12))
                        .foregroundStyle(p.textSecondary)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .toggleStyle(RokBotMonochromeToggleStyle())
    }
}

// MARK: - RokBotSegmentedTabs (Matched-Geometry Spring Pill Indicator)

struct RokBotSegmentedTabOption<Value: Hashable>: Identifiable {
    let value: Value
    let label: String
    var id: Value { value }

    init(value: Value, label: String) {
        self.value = value
        self.label = label
    }
}

struct RokBotSegmentedTabs<Value: Hashable>: View {
    let options: [RokBotSegmentedTabOption<Value>]
    @Binding var selection: Value
    var accentColor: Color? = nil
    var isCompact: Bool = false

    @Namespace private var pillNamespace
    @Environment(\.colorScheme) private var scheme
    @Environment(\.botTint) private var botTint

    var body: some View {
        let p = RokBotPalette.forScheme(scheme)
        let activeFill = accentColor ?? (botTint.enabled ? botTint.strong : p.bgCard)
        let activeInk: Color = (accentColor != nil || botTint.enabled)
            ? (botTint.enabled && accentColor == nil ? botTint.onSolid : .white)
            : p.textPrimary

        HStack(spacing: 3) {
            ForEach(options) { option in
                let selected = selection == option.value
                Button {
                    guard selection != option.value else { return }
                    RokBotHaptics.tick()
                    withAnimation(.spring(response: 0.34, dampingFraction: 0.82)) {
                        selection = option.value
                    }
                } label: {
                    Text(option.label)
                        .font(.system(size: isCompact ? 12 : 13.5, weight: selected ? .semibold : .medium))
                        .foregroundStyle(selected ? activeInk : p.textSecondary)
                        .lineLimit(1)
                        .frame(maxWidth: .infinity)
                        .padding(.horizontal, isCompact ? 10 : 12)
                        .frame(height: isCompact ? 30 : 34)
                        .background {
                            if selected {
                                Capsule(style: .continuous)
                                    .fill(activeFill)
                                    .matchedGeometryEffect(id: "rokbot-segmented-pill", in: pillNamespace)
                                    .shadow(color: p.shadowAmbient, radius: 3, y: 1)
                            }
                        }
                        .contentShape(Capsule())
                }
                .buttonStyle(.plain)
            }
        }
        .padding(3)
        .background(p.bgSurface2)
        .clipShape(Capsule(style: .continuous))
        .overlay(
            Capsule(style: .continuous)
                .stroke(p.border.opacity(0.75), lineWidth: 0.8)
        )
    }
}

// MARK: - Shared Attachment Stream Helpers

func resolveAttachmentStreamRequest(
    att: AttachmentRef,
    agentId: String,
    http: RokBotHTTPClient,
    download: Bool = false
) async -> (url: URL, headers: [String: String])? {
    guard let path = att.path, !path.isEmpty else { return nil }
    let token = await http.currentToken()
    var headers: [String: String] = [:]
    if let token, !token.isEmpty {
        headers["Authorization"] = "Bearer \(token)"
    }
    if path.hasPrefix("http://") || path.hasPrefix("https://"), let direct = URL(string: path) {
        return (direct, headers)
    }
    guard let base = await http.currentBaseURL() else { return nil }
    var comps = URLComponents(url: base.appendingPathComponent("local/attachments/stream"), resolvingAgainstBaseURL: false)
    var items = [
        URLQueryItem(name: "agentId", value: agentId),
        URLQueryItem(name: "path", value: path),
    ]
    if download {
        items.append(URLQueryItem(name: "download", value: "1"))
    }
    comps?.queryItems = items
    guard let url = comps?.url else { return nil }
    return (url, headers)
}

func makeStreamingAVPlayer(url: URL, headers: [String: String]) -> AVPlayer {
    let options: [String: Any] = headers.isEmpty ? [:] : ["AVURLAssetHTTPHeaderFieldsKey": headers]
    let asset = AVURLAsset(url: url, options: options)
    return AVPlayer(playerItem: AVPlayerItem(asset: asset))
}

// MARK: - Scrubbable AudioWaveformBubble (AVPlayer + Multi-Bar Waveform + 1×/1.5×/2× Speed Pill + Tap-to-Transcript)

enum VoiceMemoTranscriptState: Equatable {
    case loading
    case ready(String)
    case failed(String)
    case gone
}

struct VoiceMemoTranscriptSheet: View {
    let att: AttachmentRef
    let agentId: String
    let http: RokBotHTTPClient
    var initialTranscript: String? = nil
    var onTranscriptResolved: ((String) -> Void)? = nil

    @Environment(\.dismiss) private var dismiss
    @Environment(\.colorScheme) private var scheme

    @State private var state: VoiceMemoTranscriptState = .loading
    @State private var copied = false
    @State private var loadAttempt = 0

    private var resolvedMimeType: String {
        if let mime = att.mimeType?.trimmingCharacters(in: .whitespacesAndNewlines), !mime.isEmpty {
            return mime
        }
        let ext = URL(fileURLWithPath: att.name).pathExtension.lowercased()
        switch ext {
        case "mp3": return "audio/mpeg"
        case "m4a": return "audio/mp4"
        case "ogg": return "audio/ogg"
        case "aac": return "audio/aac"
        default: return "audio/wav"
        }
    }

    var body: some View {
        let p = RokBotPalette.forScheme(scheme)
        NavigationStack {
            Group {
                switch state {
                case .loading:
                    VStack(spacing: 14) {
                        ProgressView()
                            .controlSize(.regular)
                        Text(L10n.t("正在转写语音…", "Transcribing voice memo…"))
                            .font(.system(size: 14, weight: .medium))
                            .foregroundStyle(p.textSecondary)
                    }
                    .frame(maxWidth: .infinity, maxHeight: .infinity)

                case .ready(let text):
                    VStack(spacing: 0) {
                        ScrollView {
                            Text(text)
                                .font(.system(size: 16))
                                .lineSpacing(5)
                                .foregroundStyle(p.textPrimary)
                                .textSelection(.enabled)
                                .frame(maxWidth: .infinity, alignment: .leading)
                                .padding(18)
                        }
                        Divider()
                            .overlay(p.borderSubtle)
                        HStack {
                            Spacer()
                            Button {
                                RokBotHaptics.confirm()
                                UIPasteboard.general.string = text
                                withAnimation(RokBotMotion.tactile) {
                                    copied = true
                                }
                                Task {
                                    try? await Task.sleep(nanoseconds: 1_500_000_000)
                                    await MainActor.run {
                                        withAnimation(RokBotMotion.tactile) {
                                            copied = false
                                        }
                                    }
                                }
                            } label: {
                                Label(
                                    copied ? L10n.t("已复制", "Copied") : L10n.t("复制", "Copy"),
                                    systemImage: copied ? "checkmark" : "doc.on.doc"
                                )
                                .font(.system(size: 14, weight: .semibold))
                                .foregroundStyle(p.accentText)
                                .padding(.horizontal, 18)
                                .frame(height: 40)
                                .background(p.accent)
                                .clipShape(Capsule())
                            }
                            .buttonStyle(RokBotTactileButtonStyle())
                            Spacer()
                        }
                        .padding(.vertical, 12)
                        .background(p.bgPaper)
                    }

                case .failed(let message):
                    VStack(spacing: 14) {
                        Image(systemName: "exclamationmark.triangle")
                            .font(.system(size: 32, weight: .light))
                            .foregroundStyle(p.danger)
                        Text(L10n.t("转写失败", "Transcription failed"))
                            .font(.system(size: 16, weight: .semibold))
                            .foregroundStyle(p.textPrimary)
                        Text(message)
                            .font(.system(size: 13))
                            .foregroundStyle(p.textSecondary)
                            .multilineTextAlignment(.center)
                            .padding(.horizontal, 28)
                        Button {
                            RokBotHaptics.lightClick()
                            loadAttempt += 1
                        } label: {
                            Label(L10n.t("重试", "Retry"), systemImage: "arrow.clockwise")
                                .font(.system(size: 14, weight: .semibold))
                                .foregroundStyle(p.accentText)
                                .padding(.horizontal, 20)
                                .frame(height: 40)
                                .background(p.accent)
                                .clipShape(Capsule())
                        }
                        .buttonStyle(RokBotTactileButtonStyle())
                    }
                    .frame(maxWidth: .infinity, maxHeight: .infinity)

                case .gone:
                    VStack(spacing: 12) {
                        Image(systemName: "waveform.slash")
                            .font(.system(size: 34, weight: .light))
                            .foregroundStyle(p.textMuted)
                        Text(L10n.t("语音文件已不可用", "Voice memo unavailable"))
                            .font(.system(size: 16, weight: .semibold))
                            .foregroundStyle(p.textPrimary)
                        Text(L10n.t("该语音文件已过期或已被清理，无法读取文字记录。", "This voice memo has expired or was removed and cannot be transcribed."))
                            .font(.system(size: 13))
                            .foregroundStyle(p.textSecondary)
                            .multilineTextAlignment(.center)
                            .padding(.horizontal, 32)
                    }
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                }
            }
            .background(p.bgPaper.ignoresSafeArea())
            .navigationTitle(L10n.t("语音转文字", "Voice Transcript"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(L10n.t("关闭", "Close")) { dismiss() }
                }
            }
            .task(id: loadAttempt) {
                await loadTranscript()
            }
        }
    }

    private func loadTranscript() async {
        if let preset = initialTranscript?.trimmingCharacters(in: .whitespacesAndNewlines), !preset.isEmpty {
            state = .ready(preset)
            return
        }
        state = .loading

        do {
            let audioData: Data
            if let dataUrl = att.dataUrl?.trimmingCharacters(in: .whitespacesAndNewlines),
               !dataUrl.isEmpty,
               let comma = dataUrl.firstIndex(of: ","),
               let decoded = Data(base64Encoded: String(dataUrl[dataUrl.index(after: comma)...])) {
                audioData = decoded
            } else {
                guard let spec = await resolveAttachmentStreamRequest(att: att, agentId: agentId, http: http) else {
                    state = .gone
                    return
                }
                var req = URLRequest(url: spec.url)
                spec.headers.forEach { req.setValue($1, forHTTPHeaderField: $0) }
                let (data, response) = try await URLSession.shared.data(for: req)
                if let httpResp = response as? HTTPURLResponse {
                    if httpResp.statusCode == 404 || httpResp.statusCode == 410 {
                        state = .gone
                        return
                    }
                    if !(200..<300).contains(httpResp.statusCode) {
                        state = .failed(RokBotError.defaultMessage(for: httpResp.statusCode))
                        return
                    }
                }
                guard !data.isEmpty else {
                    state = .gone
                    return
                }
                audioData = data
            }

            let transcript = try await http.transcribeAudio(
                wavBase64: audioData.base64EncodedString(),
                mimeType: resolvedMimeType
            )
            let clean = transcript.trimmingCharacters(in: .whitespacesAndNewlines)
            if clean.isEmpty {
                state = .failed(L10n.t("未识别到语音内容", "No speech recognized"))
            } else {
                onTranscriptResolved?(clean)
                state = .ready(clean)
            }
        } catch let err as RokBotError {
            if err.statusCode == 404 || err.statusCode == 410 {
                state = .gone
            } else {
                state = .failed(err.localizedDescription)
            }
        } catch {
            state = .failed(error.localizedDescription)
        }
    }
}

struct AudioWaveformBubble: View {
    let att: AttachmentRef
    let agentId: String
    let isUser: Bool
    let http: RokBotHTTPClient
    let palette: RokBotPalette
    var fallbackTranscript: String? = nil
    var onLongPress: (() -> Void)? = nil

    @Environment(\.botTint) private var botTint

    @State private var player: AVPlayer?
    @State private var isPlaying = false
    @State private var isLoading = false
    @State private var currentTime: Double = 0
    @State private var duration: Double = 0
    @State private var speed: Float = 1.0
    @State private var timeObserver: Any?
    @State private var isScrubbing = false
    @State private var scrubFraction: Double = 0
    @State private var showTranscriptSheet = false
    @State private var cachedTranscript: String? = nil

    private var accentColor: Color {
        botTint.enabled ? botTint.strong : palette.blueAccent
    }

    private var resolvedPresetTranscript: String? {
        if let cached = cachedTranscript?.trimmingCharacters(in: .whitespacesAndNewlines), !cached.isEmpty {
            return cached
        }
        if let t = att.transcript?.trimmingCharacters(in: .whitespacesAndNewlines), !t.isEmpty {
            return t
        }
        if let f = fallbackTranscript?.trimmingCharacters(in: .whitespacesAndNewlines), !f.isEmpty {
            return f
        }
        return nil
    }

    private func waveformAmplitude(index: Int, total: Int) -> CGFloat {
        if let peaks = att.peaks, !peaks.isEmpty {
            let pos = total > 1
                ? Double(index) / Double(total - 1) * Double(peaks.count - 1)
                : 0.0
            let sample = peaks[min(peaks.count - 1, max(0, Int(pos.rounded())))]
            return CGFloat(min(1.0, max(0.12, sample)))
        }
        let seed = att.name.unicodeScalars.reduce(0) { ($0 &* 31) &+ Int($1.value) }
        let phase = Double(index) * 0.58 + Double(abs(seed % 97)) * 0.13
        let harmonic = (sin(phase) * 0.5 + 0.5) * 0.55 + (cos(phase * 1.7 + 0.8) * 0.5 + 0.5) * 0.45
        return CGFloat(min(1.0, max(0.12, harmonic)))
    }

    private var speedLabel: String {
        if abs(speed - 1.5) < 0.05 { return "1.5×" }
        if abs(speed - 2.0) < 0.05 { return "2×" }
        return "1×"
    }

    var body: some View {
        let liveProgress = duration > 0 ? min(1.0, max(0.0, currentTime / duration)) : 0.0
        let displayProgress = isScrubbing ? scrubFraction : liveProgress
        let displayTime = isScrubbing && duration > 0 ? scrubFraction * duration : currentTime

        HStack(spacing: 10) {
            Button {
                RokBotHaptics.tick()
                Task { await togglePlayback() }
            } label: {
                ZStack {
                    Circle()
                        .fill(accentColor)
                        .frame(width: 36, height: 36)
                    if isLoading {
                        ProgressView()
                            .scaleEffect(0.7)
                            .tint(.white)
                    } else {
                        Image(systemName: isPlaying ? "pause.fill" : "play.fill")
                            .font(.system(size: 14, weight: .bold))
                            .foregroundStyle(.white)
                            .offset(x: isPlaying ? 0 : 1)
                    }
                }
            }
            .buttonStyle(.plain)
            .accessibilityLabel(isPlaying ? L10n.t("暂停语音", "Pause audio") : L10n.t("播放语音", "Play audio"))

            VStack(alignment: .leading, spacing: 4) {
                GeometryReader { geo in
                    let barWidth: CGFloat = 2.5
                    let barSpacing: CGFloat = 2.0
                    let step = barWidth + barSpacing
                    let barCount = max(16, min(40, Int((geo.size.width + barSpacing) / step)))

                    HStack(alignment: .center, spacing: barSpacing) {
                        ForEach(0..<barCount, id: \.self) { idx in
                            let amp = waveformAmplitude(index: idx, total: barCount)
                            let fraction = Double(idx + 1) / Double(barCount)
                            let lit = fraction <= displayProgress + 0.001
                            Capsule(style: .continuous)
                                .fill(lit ? accentColor : palette.textMuted.opacity(0.32))
                                .frame(width: barWidth, height: 4 + amp * (isScrubbing ? 19 : 17))
                        }
                    }
                    .frame(width: geo.size.width, height: 24, alignment: .leading)
                    .contentShape(Rectangle())
                    .onTapGesture {
                        RokBotHaptics.lightClick()
                        showTranscriptSheet = true
                    }
                    .gesture(
                        DragGesture(minimumDistance: 6)
                            .onChanged { value in
                                guard player != nil else { return }
                                guard abs(value.translation.width) >= 6 else { return }
                                let width = max(1, geo.size.width)
                                let frac = min(1.0, max(0.0, Double(value.location.x / width)))
                                if !isScrubbing {
                                    isScrubbing = true
                                    RokBotHaptics.tick()
                                }
                                scrubFraction = frac
                            }
                            .onEnded { value in
                                guard isScrubbing else { return }
                                let width = max(1, geo.size.width)
                                let frac = min(1.0, max(0.0, Double(value.location.x / width)))
                                isScrubbing = false
                                Task { await seek(fraction: frac) }
                            }
                    )
                }
                .frame(height: 24)
                .accessibilityHint(L10n.t("点按查看语音转文字", "Tap to view voice transcript"))

                HStack(spacing: 6) {
                    Text(duration > 0 ? "\(formatClock(displayTime)) / \(formatClock(duration))" : att.name)
                        .font(.system(size: 11, design: .monospaced))
                        .monospacedDigit()
                        .foregroundStyle(palette.textSecondary)
                        .lineLimit(1)
                    Spacer(minLength: 0)
                }
            }
            .frame(minWidth: 116, maxWidth: .infinity, alignment: .leading)

            Button {
                RokBotHaptics.tick()
                let next: Float = abs(speed - 1.0) < 0.05 ? 1.5 : (abs(speed - 1.5) < 0.05 ? 2.0 : 1.0)
                withAnimation(.spring(response: 0.24, dampingFraction: 0.8)) {
                    speed = next
                }
                if isPlaying, let player {
                    player.rate = next
                }
            } label: {
                Text(speedLabel)
                    .font(.system(size: 11, weight: .semibold, design: .monospaced))
                    .monospacedDigit()
                    .foregroundStyle(abs(speed - 1.0) > 0.05 ? accentColor : palette.textPrimary)
                    .padding(.horizontal, 8)
                    .padding(.vertical, 4)
                    .background(abs(speed - 1.0) > 0.05 ? accentColor.opacity(0.14) : palette.bgSurface2)
                    .clipShape(Capsule())
            }
            .buttonStyle(.plain)
            .accessibilityLabel(L10n.t("播放倍速 \(speedLabel)", "Playback speed \(speedLabel)"))
        }
        .padding(.horizontal, 10)
        .padding(.vertical, 9)
        .frame(maxWidth: 286)
        .background(palette.bgCard)
        .clipShape(RoundedRectangle(cornerRadius: 24, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: 24, style: .continuous)
                .stroke(palette.glassStroke, lineWidth: 0.75)
        )
        .shadow(color: palette.isDark ? .clear : palette.shadowAmbient, radius: 6, y: 2)
        .onLongPressGesture(minimumDuration: 0.32, maximumDistance: 12) {
            if let onLongPress {
                RokBotHaptics.longPressTrigger()
                onLongPress()
            }
        }
        .sheet(isPresented: $showTranscriptSheet) {
            VoiceMemoTranscriptSheet(
                att: att,
                agentId: agentId,
                http: http,
                initialTranscript: resolvedPresetTranscript,
                onTranscriptResolved: { text in
                    cachedTranscript = text
                }
            )
            .presentationDetents([.medium, .large])
            .presentationCornerRadius(RokBotRadius.sheet)
        }
        .task(id: att.path ?? att.id) {
            if duration <= 0, let ms = att.durationMs, ms > 0 {
                duration = ms / 1000.0
            }
            await preloadDurationIfNeeded()
        }
        .onDisappear { cleanupPlayer() }
    }

    private func preloadDurationIfNeeded() async {
        guard duration <= 0 else { return }
        guard let spec = await resolveAttachmentStreamRequest(att: att, agentId: agentId, http: http) else { return }
        let options: [String: Any] = spec.headers.isEmpty ? [:] : ["AVURLAssetHTTPHeaderFieldsKey": spec.headers]
        let asset = AVURLAsset(url: spec.url, options: options)
        if let loaded = try? await asset.load(.duration), loaded.seconds.isFinite, loaded.seconds > 0 {
            duration = loaded.seconds
        }
    }

    private func ensurePlayerLoaded() async -> AVPlayer? {
        if let player { return player }
        isLoading = true
        defer { isLoading = false }
        guard let spec = await resolveAttachmentStreamRequest(att: att, agentId: agentId, http: http) else { return nil }
        let p = makeStreamingAVPlayer(url: spec.url, headers: spec.headers)
        if let item = p.currentItem {
            if let loaded = try? await item.asset.load(.duration), loaded.seconds.isFinite, loaded.seconds > 0 {
                duration = loaded.seconds
            }
        }
        let obs = p.addPeriodicTimeObserver(forInterval: CMTime(seconds: 0.08, preferredTimescale: 600), queue: .main) { time in
            Task { @MainActor in
                if !isScrubbing {
                    currentTime = time.seconds.isFinite ? max(0, time.seconds) : 0
                }
                if let itemDur = p.currentItem?.duration.seconds, itemDur.isFinite, itemDur > 0 {
                    duration = itemDur
                    if currentTime >= itemDur - 0.06 {
                        isPlaying = false
                        p.seek(to: .zero)
                        p.pause()
                        currentTime = 0
                    }
                }
            }
        }
        timeObserver = obs
        player = p
        return p
    }

    private func togglePlayback() async {
        if let player {
            if isPlaying {
                player.pause()
                isPlaying = false
            } else {
                player.playImmediately(atRate: speed)
                isPlaying = true
            }
            return
        }
        guard let p = await ensurePlayerLoaded() else { return }
        p.playImmediately(atRate: speed)
        isPlaying = true
    }

    private func seek(fraction: Double) async {
        guard let p = await ensurePlayerLoaded() else { return }
        let effectiveDuration: Double
        if duration > 0 {
            effectiveDuration = duration
        } else if let itemDur = p.currentItem?.duration.seconds, itemDur.isFinite, itemDur > 0 {
            duration = itemDur
            effectiveDuration = itemDur
        } else {
            return
        }
        let targetSeconds = max(0, min(effectiveDuration, fraction * effectiveDuration))
        let target = CMTime(seconds: targetSeconds, preferredTimescale: 600)
        await p.seek(to: target, toleranceBefore: .zero, toleranceAfter: .zero)
        currentTime = targetSeconds
    }

    private func cleanupPlayer() {
        if let obs = timeObserver, let player {
            player.removeTimeObserver(obs)
        }
        timeObserver = nil
        player?.pause()
        player = nil
        isPlaying = false
    }

    private func formatClock(_ sec: Double) -> String {
        let total = max(0, Int(sec.rounded(.down)))
        return String(format: "%d:%02d", total / 60, total % 60)
    }
}

// MARK: - Interactive Pop Gesture Enabler (Restores Swipe-Back with Hidden Back Button)

/// Re-enables UIKit's `interactivePopGestureRecognizer` when `.navigationBarBackButtonHidden(true)`
/// is active, while safely blocking edge-pop on the root view controller so the stack never freezes.
struct InteractivePopGestureEnabler: UIViewControllerRepresentable {
    func makeCoordinator() -> Coordinator {
        Coordinator()
    }

    func makeUIViewController(context: Context) -> PopEnablerController {
        let vc = PopEnablerController()
        vc.coordinator = context.coordinator
        return vc
    }

    func updateUIViewController(_ uiViewController: PopEnablerController, context: Context) {
        uiViewController.ensurePopGestureEnabled()
    }

    final class Coordinator: NSObject, UIGestureRecognizerDelegate {
        weak var navigationController: UINavigationController?

        func gestureRecognizerShouldBegin(_ gestureRecognizer: UIGestureRecognizer) -> Bool {
            guard let nav = navigationController else { return false }
            return nav.viewControllers.count > 1 && nav.presentedViewController == nil
        }

        func gestureRecognizer(
            _ gestureRecognizer: UIGestureRecognizer,
            shouldRecognizeSimultaneouslyWith otherGestureRecognizer: UIGestureRecognizer
        ) -> Bool {
            false
        }
    }

    final class PopEnablerController: UIViewController {
        weak var coordinator: Coordinator?

        override func didMove(toParent parent: UIViewController?) {
            super.didMove(toParent: parent)
            ensurePopGestureEnabled()
        }

        override func viewWillAppear(_ animated: Bool) {
            super.viewWillAppear(animated)
            ensurePopGestureEnabled()
        }

        override func viewDidAppear(_ animated: Bool) {
            super.viewDidAppear(animated)
            ensurePopGestureEnabled()
        }

        func ensurePopGestureEnabled() {
            guard let nav = navigationController,
                  let pop = nav.interactivePopGestureRecognizer else { return }
            coordinator?.navigationController = nav
            pop.isEnabled = true
            pop.delegate = coordinator
        }
    }
}

extension View {
    func enableInteractivePopGesture() -> some View {
        background(InteractivePopGestureEnabler())
    }
}
