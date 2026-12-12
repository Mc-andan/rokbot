import RokBotCore
import SwiftUI
import UIKit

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
        Button(action: action) {
            Image(systemName: systemName)
                .font(.system(size: 17, weight: .medium))
                .foregroundStyle(tint ?? p.textPrimary)
                .frame(width: RokBotSize.circleButton, height: RokBotSize.circleButton)
                .background(p.bgCard)
                .clipShape(Circle())
                .overlay(Circle().stroke(p.border, lineWidth: RokBotSize.border))
                .shadow(color: Color.black.opacity(scheme == .dark ? 0.25 : 0.06), radius: 4, y: 2)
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

// MARK: - Agent & Group Avatar (UX_SPEC §1.1, §3.3)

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
    var http: RokBotHTTPClient? = nil

    @State private var loadedImage: UIImage?
    @Environment(\.colorScheme) private var scheme

    var body: some View {
        let p = RokBotPalette.forScheme(scheme)
        ZStack(alignment: .bottomTrailing) {
            Group {
                if agent.isGroup && !members.isEmpty {
                    groupMosaic
                } else if let img = loadedImage {
                    Image(uiImage: img)
                        .resizable()
                        .scaledToFill()
                } else {
                    fallbackGlyph
                }
            }
            .frame(width: size, height: size)
            .clipShape(Circle())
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

    private var fallbackGlyph: some View {
        let color = Hashing.avatarColor(for: agent.id)
        let initials = Hashing.avatarInitials(for: agent.name)
        return ZStack {
            LinearGradient(
                colors: [color.opacity(0.92), color],
                startPoint: .topLeading,
                endPoint: .bottomTrailing
            )
            Text(initials)
                .font(.system(size: size * 0.4, weight: .bold, design: .rounded))
                .foregroundStyle(.white)
        }
    }

    private var groupMosaic: some View {
        let slice = Array(members.prefix(4))
        let cellSize = size / 2 - 1
        return VStack(spacing: 2) {
            HStack(spacing: 2) {
                if slice.indices.contains(0) { miniCell(slice[0], size: cellSize) }
                if slice.indices.contains(1) { miniCell(slice[1], size: cellSize) }
            }
            if slice.count > 2 {
                HStack(spacing: 2) {
                    if slice.indices.contains(2) { miniCell(slice[2], size: cellSize) }
                    if slice.indices.contains(3) { miniCell(slice[3], size: cellSize) }
                }
            }
        }
        .frame(width: size, height: size)
        .background(RokBotPalette.forScheme(scheme).bgSurface2)
    }

    private func miniCell(_ member: AgentSummary, size: CGFloat) -> some View {
        ZStack {
            Hashing.avatarColor(for: member.id)
            Text(Hashing.avatarInitials(for: member.name))
                .font(.system(size: max(9, size * 0.42), weight: .bold))
                .foregroundStyle(.white)
        }
        .frame(width: size, height: size)
        .clipShape(Circle())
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
                    Color(rokHex: "#4F46E5")
                    Text(Hashing.avatarInitials(for: name))
                        .font(.system(size: size * 0.42, weight: .bold))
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
