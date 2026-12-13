import RokBotCore
import SwiftUI

struct WelcomeView: View {
    @Bindable var session: AppSessionViewModel
    var onGetStarted: () -> Void

    @Environment(\.colorScheme) private var scheme
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var appeared: Bool = false

    private struct FeatureItem: Identifiable {
        let id: String
        let icon: String
        let titleZh: String
        let titleEn: String
        let descZh: String
        let descEn: String
    }

    private let features: [FeatureItem] = [
        FeatureItem(
            id: "host",
            icon: "shield.lefthalf.filled",
            titleZh: "私有 Host 掌控",
            titleEn: "Private Host Control",
            descZh: "数据本地留存，支持 Tailcat 安全直连",
            descEn: "Self-hosted data with encrypted Tailcat direct link"
        ),
        FeatureItem(
            id: "collab",
            icon: "bubble.left.and.bubble.right.fill",
            titleZh: "多 Bot 实时协同",
            titleEn: "Multi-Bot Collaboration",
            descZh: "群组协作与全端会话毫秒级同步",
            descEn: "Group workflows synced seamlessly across devices"
        ),
        FeatureItem(
            id: "cloud",
            icon: "desktopcomputer",
            titleZh: "云电脑与实时语音",
            titleEn: "Cloud Computer & Voice",
            descZh: "远程桌面接管与自然低延迟语音通话",
            descEn: "Remote desktop control and live voice calls"
        ),
    ]

    var body: some View {
        let p = RokBotPalette.forScheme(scheme)
        VStack(spacing: 0) {
            // Top bar: minimal RokBot pill + Language + Theme
            HStack(spacing: 8) {
                HStack(spacing: 7) {
                    Circle()
                        .fill(Color(rokHex: "#38BDF8"))
                        .frame(width: 7, height: 7)
                    Text("RokBot")
                        .font(.system(size: 13, weight: .semibold))
                        .foregroundStyle(p.textPrimary)
                }
                .padding(.horizontal, 12)
                .frame(height: 32)
                .background(p.bgCard.opacity(0.85))
                .clipShape(Capsule())
                .overlay(Capsule().stroke(p.borderSubtle, lineWidth: RokBotSize.border))

                Spacer()

                Button {
                    RokBotHaptics.tick()
                    session.setLanguage(L10n.isChinese ? .en : .zh)
                } label: {
                    Text(L10n.isChinese ? "中 / EN" : "EN / 中")
                        .font(.system(size: 13, weight: .semibold))
                        .foregroundStyle(p.textPrimary)
                        .padding(.horizontal, 12)
                        .frame(height: 36)
                        .background(p.bgCard)
                        .clipShape(Capsule())
                        .overlay(Capsule().stroke(p.border, lineWidth: RokBotSize.border))
                }
                .buttonStyle(.plain)

                CircleIconButton(
                    systemName: scheme == .dark ? "moon.fill" : "sun.max",
                    accessibilityLabel: L10n.t("切换主题", "Toggle theme")
                ) {
                    session.setAppearance(scheme == .dark ? .light : .dark)
                }
            }
            .padding(.horizontal, 20)
            .padding(.top, 12)

            ScrollView(showsIndicators: false) {
                VStack(spacing: 24) {
                    // Centerpiece Living Brand Logo + subtle radial ambient glow
                    ZStack {
                        Circle()
                            .fill(
                                RadialGradient(
                                    colors: [
                                        Color(rokHex: "#38BDF8").opacity(scheme == .dark ? 0.22 : 0.20),
                                        Color.clear,
                                    ],
                                    center: .center,
                                    startRadius: 12,
                                    endRadius: 96
                                )
                            )
                            .frame(width: 192, height: 192)

                        RokBotLivingLogo(state: .idle, size: 120)
                    }
                    .scaleEffect(appeared ? 1.0 : 0.92)
                    .opacity(appeared ? 1.0 : 0.0)
                    .padding(.top, 20)

                    // Editorial Headline & Subtitle
                    VStack(spacing: 10) {
                        Text(L10n.t("欢迎使用 RokBot", "Welcome to RokBot"))
                            .font(.system(size: 30, weight: .bold, design: .rounded))
                            .foregroundStyle(p.textPrimary)
                            .multilineTextAlignment(.center)

                        Text(L10n.t(
                            "你的私有 AI 助手团队 · 全端实时协同，数据尽在掌握",
                            "Your private AI team — synced across every device."
                        ))
                        .font(.system(size: 15))
                        .foregroundStyle(p.textSecondary)
                        .multilineTextAlignment(.center)
                        .lineSpacing(3)
                        .padding(.horizontal, 12)
                    }
                    .offset(y: appeared ? 0 : 12)
                    .opacity(appeared ? 1.0 : 0.0)

                    // 3 Minimal Architectural Feature Rows
                    VStack(spacing: 10) {
                        ForEach(features) { item in
                            HStack(spacing: 13) {
                                ZStack {
                                    Circle()
                                        .fill(Color(rokHex: "#38BDF8").opacity(scheme == .dark ? 0.16 : 0.14))
                                        .frame(width: 36, height: 36)
                                    Image(systemName: item.icon)
                                        .font(.system(size: 15, weight: .semibold))
                                        .foregroundStyle(scheme == .dark ? Color(rokHex: "#38BDF8") : Color(rokHex: "#0284C7"))
                                }
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(L10n.t(item.titleZh, item.titleEn))
                                        .font(.system(size: 14.5, weight: .semibold))
                                        .foregroundStyle(p.textPrimary)
                                    Text(L10n.t(item.descZh, item.descEn))
                                        .font(.system(size: 12.5))
                                        .foregroundStyle(p.textSecondary)
                                        .lineLimit(2)
                                }
                                Spacer(minLength: 0)
                            }
                            .padding(.horizontal, 15)
                            .padding(.vertical, 13)
                            .background(p.bgCard.opacity(scheme == .dark ? 0.85 : 0.92))
                            .clipShape(RoundedRectangle(cornerRadius: 18, style: .continuous))
                            .overlay(
                                RoundedRectangle(cornerRadius: 18, style: .continuous)
                                    .stroke(p.borderSubtle, lineWidth: RokBotSize.border)
                            )
                        }
                    }
                    .frame(maxWidth: 460)
                    .offset(y: appeared ? 0 : 18)
                    .opacity(appeared ? 1.0 : 0.0)
                }
                .padding(.horizontal, 22)
                .padding(.bottom, 24)
            }

            // Prominent bottom full-width pill CTA
            Button {
                RokBotHaptics.confirm()
                onGetStarted()
            } label: {
                HStack(spacing: 8) {
                    Text(L10n.t("开始使用", "Get Started"))
                        .font(.system(size: 16, weight: .bold))
                    Image(systemName: "arrow.right")
                        .font(.system(size: 15, weight: .bold))
                }
                .foregroundStyle(p.accentText)
                .frame(maxWidth: 460)
                .frame(height: 54)
                .background(p.accent)
                .clipShape(Capsule())
            }
            .buttonStyle(.plain)
            .padding(.horizontal, 22)
            .padding(.bottom, 20)
            .padding(.top, 8)
        }
        .onAppear {
            if reduceMotion {
                appeared = true
            } else {
                withAnimation(.spring(response: 0.50, dampingFraction: 0.86)) {
                    appeared = true
                }
            }
        }
    }
}
