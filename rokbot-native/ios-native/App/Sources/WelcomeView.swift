import RokBotCore
import SwiftUI

private struct FloatingMascotSpec: Identifiable {
    let id: Int
    let xFrac: CGFloat
    let yFrac: CGFloat
    let size: CGFloat
    let baseRotateDeg: Double
    let driftX: CGFloat
    let driftY: CGFloat
    let swayDeg: Double
    let period: Double
    let phase: Double
}

private let welcomeMascotSpecs: [FloatingMascotSpec] = [
    FloatingMascotSpec(id: 0, xFrac: 0.39, yFrac: 0.135, size: 104, baseRotateDeg: -3, driftX: 5, driftY: 7, swayDeg: 2.2, period: 6.8, phase: 0.2),
    FloatingMascotSpec(id: 1, xFrac: 0.74, yFrac: 0.235, size: 148, baseRotateDeg: 3, driftX: -6, driftY: 8, swayDeg: -2.0, period: 7.6, phase: 1.4),
    FloatingMascotSpec(id: 2, xFrac: 0.06, yFrac: 0.275, size: 156, baseRotateDeg: -4, driftX: 7, driftY: -6, swayDeg: 1.8, period: 8.2, phase: 2.5),
    FloatingMascotSpec(id: 3, xFrac: -0.02, yFrac: 0.455, size: 92, baseRotateDeg: 5, driftX: 5, driftY: 6, swayDeg: -2.4, period: 6.4, phase: 3.1),
    FloatingMascotSpec(id: 4, xFrac: 1.00, yFrac: 0.405, size: 100, baseRotateDeg: -5, driftX: -6, driftY: 5, swayDeg: 2.1, period: 7.2, phase: 4.0),
    FloatingMascotSpec(id: 5, xFrac: 0.03, yFrac: 0.645, size: 150, baseRotateDeg: -3, driftX: 6, driftY: -6, swayDeg: 1.9, period: 8.0, phase: 0.9),
    FloatingMascotSpec(id: 6, xFrac: 0.36, yFrac: 0.755, size: 102, baseRotateDeg: 4, driftX: -5, driftY: 7, swayDeg: -2.2, period: 6.9, phase: 2.1),
    FloatingMascotSpec(id: 7, xFrac: 0.76, yFrac: 0.705, size: 160, baseRotateDeg: -2, driftX: -7, driftY: -5, swayDeg: 1.7, period: 8.6, phase: 5.0),
]

struct WelcomeView: View {
    @Bindable var session: AppSessionViewModel
    var onGetStarted: () -> Void

    @Environment(\.colorScheme) private var scheme
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var appeared: Bool = false

    var body: some View {
        let p = RokBotPalette.forScheme(scheme)
        let isDark = scheme == .dark
        let canvasBg = isDark ? Color(rokHex: "#070709") : Color(rokHex: "#FCFCFC")
        let titleColor = isDark ? Color(rokHex: "#F8FAFC") : Color(rokHex: "#0F172A")
        let subtitleColor = isDark ? Color(rokHex: "#94A3B8") : Color(rokHex: "#64748B")
        let footerColor = isDark ? Color(rokHex: "#64748B") : Color(rokHex: "#94A3B8")
        let ctaBg = isDark ? Color(rokHex: "#F5F5F5") : Color(rokHex: "#0A0A0A")
        let ctaText = isDark ? Color(rokHex: "#0A0A0A") : Color.white

        ZStack {
            canvasBg.ignoresSafeArea()

            // Layer 1: Multi-scale drifting RokBot mascot tiles framing outer edges
            GeometryReader { geo in
                TimelineView(.animation(minimumInterval: 1.0 / 60.0, paused: reduceMotion)) { timeline in
                    let t = reduceMotion ? 0.0 : timeline.date.timeIntervalSinceReferenceDate
                    let haloScale = reduceMotion ? 1.0 : (1.0 + 0.06 * sin(t * 1.5))

                    ZStack {
                        // Subtle ambient center breathing halo (strictly behind all floating mascot tiles)
                        Circle()
                            .fill(
                                RadialGradient(
                                    colors: [
                                        Color(rokHex: "#38BDF8").opacity(isDark ? 0.16 : 0.12),
                                        Color(rokHex: "#38BDF8").opacity(isDark ? 0.04 : 0.03),
                                        Color.clear,
                                    ],
                                    center: .center,
                                    startRadius: 10,
                                    endRadius: 165
                                )
                            )
                            .frame(width: 330, height: 330)
                            .scaleEffect(haloScale)
                            .position(x: geo.size.width / 2, y: geo.size.height / 2)
                            .zIndex(-1)

                        ForEach(welcomeMascotSpecs) { spec in
                            let angle = (t / spec.period) * 2.0 * .pi + spec.phase
                            let wave = reduceMotion ? 0.0 : sin(angle)
                            let dx = spec.driftX * CGFloat(wave)
                            let dy = spec.driftY * CGFloat(spec.id % 2 == 0 ? wave : -wave)

                            RokBotMascotTile(size: spec.size)
                                .rotationEffect(.degrees(spec.baseRotateDeg + spec.swayDeg * wave))
                                .position(
                                    x: geo.size.width * spec.xFrac + dx,
                                    y: geo.size.height * spec.yFrac + dy
                                )
                                .opacity(appeared ? 1.0 : 0.35)
                                .zIndex(1)
                        }
                    }
                }
            }
            .ignoresSafeArea()
            .allowsHitTesting(false)

            // Layer 2: Foreground controls, dead-center typography, bottom CTA + footer
            VStack(spacing: 0) {
                HStack(spacing: 8) {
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
                            .background(p.bgCard.opacity(0.92))
                            .clipShape(Capsule())
                            .overlay(Capsule().stroke(p.border, lineWidth: RokBotSize.border))
                    }
                    .buttonStyle(.plain)

                    CircleIconButton(
                        systemName: isDark ? "moon.fill" : "sun.max",
                        accessibilityLabel: L10n.t("切换主题", "Toggle theme")
                    ) {
                        session.setAppearance(isDark ? .light : .dark)
                    }
                }
                .padding(.horizontal, 20)
                .padding(.top, 12)

                Spacer()

                VStack(spacing: 10) {
                    Text("RokBot")
                        .font(.system(size: 36, weight: .bold))
                        .tracking(-0.8)
                        .foregroundStyle(titleColor)
                        .multilineTextAlignment(.center)

                    Text(L10n.t(
                        "你的全天候私有 AI 团队\n真正替你把事情做完",
                        "Your team of always-on Bots\nthat finish the work"
                    ))
                    .font(.system(size: 16))
                    .foregroundStyle(subtitleColor)
                    .multilineTextAlignment(.center)
                    .lineSpacing(4)
                    .padding(.horizontal, 16)
                }
                .offset(y: appeared ? 0 : 12)
                .opacity(appeared ? 1.0 : 0.0)

                Spacer()

                Button {
                    RokBotHaptics.confirm()
                    onGetStarted()
                } label: {
                    HStack(spacing: 8) {
                        Text(L10n.t("开始使用", "Connect to Host"))
                            .font(.system(size: 16, weight: .semibold))
                        Image(systemName: "arrow.right")
                            .font(.system(size: 15, weight: .semibold))
                    }
                    .foregroundStyle(ctaText)
                    .frame(maxWidth: 460)
                    .frame(height: 52)
                    .background(ctaBg)
                    .clipShape(Capsule())
                }
                .buttonStyle(.plain)
                .padding(.horizontal, 24)
                .padding(.top, 8)

                Text(L10n.t(
                    "私有部署 · 数据与记忆完全掌握在自己手中",
                    "Self-hosted · Your data & memory stay in your control"
                ))
                .font(.system(size: 12))
                .foregroundStyle(footerColor)
                .multilineTextAlignment(.center)
                .padding(.horizontal, 24)
                .padding(.top, 12)
                .padding(.bottom, 16)
            }
        }
        .onAppear {
            if reduceMotion {
                appeared = true
            } else {
                withAnimation(.spring(response: 0.48, dampingFraction: 0.86)) {
                    appeared = true
                }
            }
        }
    }
}
