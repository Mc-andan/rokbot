import RokBotCore
import SwiftUI
import UIKit

// MARK: - Unified RokBot Capsule Toggle Style

struct RokBotToggleStyle: ToggleStyle {
    @Environment(\.colorScheme) private var scheme
    @Environment(\.isEnabled) private var isEnabled

    func makeBody(configuration: Configuration) -> some View {
        let p = RokBotPalette.forScheme(scheme)
        let isOn = configuration.isOn
        let trackColor = isOn ? p.switchTrackOn : p.switchTrackOff
        let thumbColor = isOn ? p.switchThumbOn : p.switchThumbOff

        HStack {
            configuration.label
            Button {
                UIImpactFeedbackGenerator(style: .light).impactOccurred()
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
            UIImpactFeedbackGenerator(style: .light).impactOccurred()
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

    var body: some View {
        let p = RokBotPalette.forScheme(scheme)
        ZStack(alignment: .bottomTrailing) {
            Group {
                if agent.isGroup && !members.isEmpty {
                    GroupLivingMosaicView(
                        members: members,
                        globalStyle: globalStyle,
                        size: size
                    )
                } else if let img = loadedImage {
                    Image(uiImage: img)
                        .resizable()
                        .scaledToFill()
                        .frame(width: size, height: size)
                        .clipShape(Circle())
                } else {
                    RokBotLivingAvatar(
                        style: effectiveStyle,
                        seed: agent.id,
                        name: agent.name,
                        shape: agent.avatarShape ?? "circle",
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
        .task(id: "\(agent.id)-\(agent.avatarVersion ?? 0)-\(agent.avatarUrl ?? "")") {
            guard !agent.isGroup, let urlPath = agent.avatarUrl, let http else { return }
            let key = "\(urlPath)#\(agent.avatarVersion ?? 0)"
            if let cached = await AvatarImageCache.shared.image(for: key) {
                loadedImage = cached
                return
            }
            if let data = try? await http.fetchAuthenticatedBytes(pathOrUrl: urlPath),
               let img = UIImage(data: data) {
                await AvatarImageCache.shared.store(img, for: key)
                loadedImage = img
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
